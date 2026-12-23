<?php
/**
 * Tareas programadas: vencimiento, recordatorios y limpieza.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Cron
 */
class IWQ_Cron {

	/**
	 * Presupuestos que se tramitan como mucho en cada ejecución.
	 */
	const BATCH = 50;

	/**
	 * Constructor.
	 */
	public function __construct() {
		add_action( 'init', array( $this, 'schedule' ) );
		add_action( 'iwq_check_expiration', array( $this, 'expire_quotes' ) );
		add_action( 'iwq_send_reminders', array( $this, 'send_reminders' ) );
		add_action( 'iwq_clean_files', array( $this, 'clean_orphan_files' ) );
	}

	/**
	 * Programa las tareas si aún no lo están.
	 *
	 * @return void
	 */
	public function schedule() {
		foreach ( self::get_tasks() as $hook => $task ) {
			if ( ! wp_next_scheduled( $hook ) ) {
				$start = new DateTimeImmutable( 'tomorrow ' . $task['time'], wp_timezone() );
				wp_schedule_event( $start->getTimestamp(), $task['every'], $hook );
			}
		}
	}

	/**
	 * Tareas del plugin, con su hora en la zona horaria de la tienda.
	 *
	 * Los vencimientos, al empezar el día. Los recordatorios, por la mañana,
	 * que es cuando un correo se lee. La limpieza, de madrugada.
	 *
	 * @return array<string,array{every:string,time:string}>
	 */
	public static function get_tasks() {
		return array(
			'iwq_check_expiration' => array( 'every' => 'daily', 'time' => '00:15' ),
			'iwq_send_reminders'   => array( 'every' => 'daily', 'time' => '09:00' ),
			'iwq_clean_files'      => array( 'every' => 'weekly', 'time' => '03:00' ),
		);
	}

	/**
	 * Quita del calendario todas las tareas del plugin.
	 *
	 * @return void
	 */
	public static function unschedule() {
		foreach ( array_keys( self::get_tasks() ) as $hook ) {
			wp_clear_scheduled_hook( $hook );
		}
	}

	/**
	 * Marca como vencidos los presupuestos que pasaron su fecha.
	 *
	 * @return void
	 */
	public function expire_quotes() {
		if ( ! iwq_option_enabled( 'auto_expire', true ) ) {
			return;
		}

		$this->process(
			'iwq_check_expiration',
			1,
			time() - 1,
			static function ( $quote ) {
				return $quote->expire();
			}
		);
	}

	/**
	 * Avisa a los clientes cuyo presupuesto está a punto de vencer.
	 *
	 * @return void
	 */
	public function send_reminders() {
		if ( ! iwq_option_enabled( 'reminders_enabled', true ) ) {
			return;
		}

		$days   = max( 1, (int) iwq_get_option( 'reminder_days_before', 2 ) );
		$ahead  = ( $days + 1 ) * DAY_IN_SECONDS;
		$mailer = WC()->mailer()->get_emails();

		if ( ! isset( $mailer['IWQ_Email_Reminder'] ) ) {
			return;
		}

		$this->process(
			'iwq_send_reminders',
			time(),
			IWQ_Quote::end_of_day( "+{$days} days" ),
			static function ( $quote ) use ( $mailer, $ahead ) {
				// Solo cuenta el recordatorio de este vencimiento: si la tienda
				// amplió la fecha después, toca avisar de la nueva.
				if ( $quote->get_reminder_time( 'expiry' ) >= $quote->get_expiry_date() - $ahead ) {
					return false;
				}

				$mailer['IWQ_Email_Reminder']->trigger( $quote->get_id() );
				$quote->mark_reminder_sent( 'expiry' );

				return true;
			}
		);
	}

	/**
	 * Recorre los presupuestos enviados que vencen entre dos fechas.
	 *
	 * El filtro va en `meta_key` y `meta_value` porque el almacén clásico de
	 * pedidos descarta `meta_query` sin avisar. Aun así la fecha se comprueba
	 * otra vez en cada pedido: mandar un aviso equivocado a un cliente es peor
	 * que consultar de más. Si quedan muchos, sigue un minuto después para no
	 * agotar el tiempo del servidor.
	 *
	 * @param string   $hook     Tarea que continúa el trabajo pendiente.
	 * @param int      $from     Vencimiento mínimo, incluido.
	 * @param int      $to       Vencimiento máximo, incluido.
	 * @param callable $callback Recibe el presupuesto; devuelve true si actuó.
	 * @return void
	 */
	private function process( $hook, $from, $to, $callback ) {
		$ids = wc_get_orders(
			array(
				'status'       => array( 'iwq-pending' ),
				'limit'        => -1,
				'return'       => 'ids',
				'meta_key'     => IWQ_Quote::META_EXPIRY, // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
				'meta_value'   => array( $from, $to ), // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_value
				'meta_compare' => 'BETWEEN',
				'meta_type'    => 'NUMERIC',
			)
		);

		$done = 0;

		foreach ( $ids as $id ) {
			$quote  = iwq_get_quote( $id );
			$expiry = $quote ? $quote->get_expiry_date() : 0;

			if ( ! $quote || 'iwq-pending' !== $quote->get_order()->get_status() || $expiry < $from || $expiry > $to ) {
				continue;
			}

			if ( $done >= self::BATCH ) {
				wp_schedule_single_event( time() + MINUTE_IN_SECONDS, $hook );
				return;
			}

			if ( $callback( $quote ) ) {
				++$done;
			}
		}
	}

	/**
	 * Borra los PDF de presupuestos que ya no existen.
	 *
	 * Sin esta limpieza el directorio crece indefinidamente con documentos
	 * de pedidos borrados.
	 *
	 * @return void
	 */
	public function clean_orphan_files() {
		$dir = IWQ_PDF::get_dir();

		if ( ! is_dir( $dir ) ) {
			return;
		}

		$files = glob( trailingslashit( $dir ) . '*.pdf' );

		if ( ! $files ) {
			return;
		}

		$max_age = (int) apply_filters( 'iwq_pdf_max_age', 90 * DAY_IN_SECONDS );

		foreach ( $files as $file ) {
			if ( filemtime( $file ) < time() - $max_age ) {
				// phpcs:ignore WordPress.WP.AlternativeFunctions.unlink_unlink
				@unlink( $file );
			}
		}
	}
}
