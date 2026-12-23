<?php
/**
 * Estados de pedido que representan las fases de un presupuesto.
 *
 * Un presupuesto es un WC_Order normal: así heredamos HPOS, informes,
 * reembolsos, notas y toda la infraestructura de WooCommerce sin
 * reimplementar nada.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Order_Statuses
 */
class IWQ_Order_Statuses {

	/**
	 * Colores de cada estado, usados en el listado de pedidos del admin.
	 *
	 * @var array<string,array{bg:string,fg:string}>
	 */
	private static $colors = array(
		'iwq-new'      => array( 'bg' => '#e0e7ff', 'fg' => '#3730a3' ),
		'iwq-pending'  => array( 'bg' => '#fef3c7', 'fg' => '#92400e' ),
		'iwq-accepted' => array( 'bg' => '#d1fae5', 'fg' => '#065f46' ),
		'iwq-rejected' => array( 'bg' => '#fee2e2', 'fg' => '#991b1b' ),
		'iwq-expired'  => array( 'bg' => '#e5e7eb', 'fg' => '#4b5563' ),
	);

	/**
	 * Constructor: engancha el registro de estados.
	 */
	public function __construct() {
		add_action( 'init', array( __CLASS__, 'register' ) );
		add_filter( 'wc_order_statuses', array( __CLASS__, 'add_to_order_statuses' ) );
		add_filter( 'woocommerce_reports_order_statuses', array( __CLASS__, 'exclude_from_reports' ) );
		add_filter( 'woocommerce_analytics_excluded_order_statuses', array( __CLASS__, 'exclude_from_analytics' ) );
		add_action( 'woocommerce_order_status_changed', array( __CLASS__, 'mark_as_quote' ), 5, 4 );
		add_action( 'woocommerce_order_status_changed', array( __CLASS__, 'date_sale_on_payment' ), 10, 4 );
		add_action( 'woocommerce_order_status_changed', array( 'IWQ_Statistics', 'flush' ), 10, 4 );
		add_filter( 'wc_order_is_editable', array( __CLASS__, 'make_editable' ), 10, 2 );
		add_filter( 'woocommerce_valid_order_statuses_for_payment', array( __CLASS__, 'valid_for_payment' ), 10, 2 );
		add_filter( 'woocommerce_valid_order_statuses_for_payment_complete', array( __CLASS__, 'valid_for_payment_complete' ), 10, 2 );
		add_filter( 'woocommerce_valid_order_statuses_for_cancel', array( __CLASS__, 'valid_for_cancel' ), 10, 2 );
		add_action( 'admin_head', array( __CLASS__, 'print_status_styles' ) );
	}

	/**
	 * Devuelve la definición de los estados.
	 *
	 * Se construye en tiempo de ejecución porque las etiquetas necesitan
	 * que el textdomain ya esté cargado.
	 *
	 * @return array<string,string> Mapa de `wc-slug` a etiqueta.
	 */
	public static function get_statuses() {
		return array(
			'wc-iwq-new'      => _x( 'Presupuesto solicitado', 'Estado de pedido', 'imagina-woo-quotes' ),
			'wc-iwq-pending'  => _x( 'Presupuesto enviado', 'Estado de pedido', 'imagina-woo-quotes' ),
			'wc-iwq-accepted' => _x( 'Presupuesto aceptado', 'Estado de pedido', 'imagina-woo-quotes' ),
			'wc-iwq-rejected' => _x( 'Presupuesto rechazado', 'Estado de pedido', 'imagina-woo-quotes' ),
			'wc-iwq-expired'  => _x( 'Presupuesto vencido', 'Estado de pedido', 'imagina-woo-quotes' ),
		);
	}

	/**
	 * Registra los estados como post status de WordPress.
	 *
	 * @return void
	 */
	public static function register() {
		$counts = array(
			'wc-iwq-new'      => _n_noop( 'Presupuesto solicitado <span class="count">(%s)</span>', 'Presupuestos solicitados <span class="count">(%s)</span>', 'imagina-woo-quotes' ),
			'wc-iwq-pending'  => _n_noop( 'Presupuesto enviado <span class="count">(%s)</span>', 'Presupuestos enviados <span class="count">(%s)</span>', 'imagina-woo-quotes' ),
			'wc-iwq-accepted' => _n_noop( 'Presupuesto aceptado <span class="count">(%s)</span>', 'Presupuestos aceptados <span class="count">(%s)</span>', 'imagina-woo-quotes' ),
			'wc-iwq-rejected' => _n_noop( 'Presupuesto rechazado <span class="count">(%s)</span>', 'Presupuestos rechazados <span class="count">(%s)</span>', 'imagina-woo-quotes' ),
			'wc-iwq-expired'  => _n_noop( 'Presupuesto vencido <span class="count">(%s)</span>', 'Presupuestos vencidos <span class="count">(%s)</span>', 'imagina-woo-quotes' ),
		);

		foreach ( self::get_statuses() as $status => $label ) {
			register_post_status(
				$status,
				array(
					'label'                     => $label,
					'public'                    => false,
					'exclude_from_search'       => false,
					'show_in_admin_all_list'    => ! iwq_option_enabled( 'hide_from_all_orders' ),
					'show_in_admin_status_list' => true,
					'label_count'               => $counts[ $status ],
				)
			);
		}
	}

	/**
	 * Añade los estados a la lista que WooCommerce muestra en el admin.
	 *
	 * @param array<string,string> $statuses Estados existentes.
	 * @return array<string,string>
	 */
	public static function add_to_order_statuses( $statuses ) {
		$new = array();

		// Los insertamos justo después de `pending` para que queden agrupados
		// al principio del desplegable, antes del flujo de venta normal.
		foreach ( $statuses as $key => $label ) {
			$new[ $key ] = $label;

			if ( 'wc-pending' === $key ) {
				$new = array_merge( $new, self::get_statuses() );
			}
		}

		// Si no existía `wc-pending`, los añadimos al final.
		if ( ! isset( $new['wc-iwq-new'] ) ) {
			$new = array_merge( $new, self::get_statuses() );
		}

		return $new;
	}

	/**
	 * Permite que el pago de un presupuesto aceptado se complete.
	 *
	 * Las pasarelas cierran el pago con payment_complete(), que solo cambia
	 * el estado si el pedido está en uno de los estados de WooCommerce. Sin
	 * esto, un presupuesto aceptado y pagado se quedaba en «Aceptado».
	 *
	 * @param string[] $statuses Estados válidos, sin prefijo.
	 * @param WC_Order $order    Pedido.
	 * @return string[]
	 */
	public static function valid_for_payment_complete( $statuses, $order ) {
		$statuses[] = 'iwq-accepted';

		return $statuses;
	}

	/**
	 * Excluye los presupuestos de los informes de ventas.
	 *
	 * Un presupuesto sin aceptar no es una venta y contarlo distorsionaría
	 * las métricas de la tienda.
	 *
	 * @param string[] $statuses Estados incluidos en los informes.
	 * @return string[]
	 */
	public static function exclude_from_reports( $statuses ) {
		return array_diff( $statuses, iwq_get_quote_statuses() );
	}

	/**
	 * Excluye los presupuestos de WooCommerce Analytics.
	 *
	 * Analytics cuenta todos los estados salvo los de su lista de exclusión
	 * (pendiente, fallido y cancelado por defecto); sin esto, un presupuesto
	 * sin pagar, rechazado o vencido sumaría en ingresos, pedidos, productos
	 * y clientes. El filtro actúa al consultar, así que corrige también el
	 * histórico. Un presupuesto solo cuenta cuando se paga y WooCommerce lo
	 * pasa a un estado de venta.
	 *
	 * @param string[] $statuses Estados excluidos (sin el prefijo wc-).
	 * @return string[]
	 */
	public static function exclude_from_analytics( $statuses ) {
		return array_values( array_unique( array_merge( (array) $statuses, iwq_get_quote_statuses() ) ) );
	}

	/**
	 * Marca el pedido como presupuesto en cuanto pasa por uno de sus estados.
	 *
	 * La marca sobrevive al pago. Cubre también los presupuestos que la tienda
	 * crea a mano desde Pedidos, que no pasan por el formulario.
	 *
	 * @param int      $order_id ID del pedido.
	 * @param string   $from     Estado anterior, sin prefijo.
	 * @param string   $to       Estado nuevo, sin prefijo.
	 * @param WC_Order $order    Pedido.
	 * @return void
	 */
	public static function mark_as_quote( $order_id, $from, $to, $order ) {
		if ( ! array_intersect( array( $from, $to ), iwq_get_quote_statuses() ) || 'yes' === $order->get_meta( IWQ_Quote::META_IS_QUOTE ) ) {
			return;
		}

		$order->update_meta_data( IWQ_Quote::META_IS_QUOTE, 'yes' );
		$order->save_meta_data();
	}

	/**
	 * Fecha la venta en el momento del pago.
	 *
	 * Un presupuesto aceptado y pagado se convierte en pedido, pero su fecha
	 * de creación es la de la solicitud, y Analytics lo contaría como venta
	 * de aquel día. Con el ajuste «Fecha de la venta» en «La del pago», la
	 * fecha de creación pasa a ser la del pago. Solo una vez, al entrar en un
	 * estado de venta, venga directamente de «aceptado» o haya esperado antes
	 * una transferencia.
	 *
	 * @param int      $order_id ID del pedido.
	 * @param string   $from     Estado anterior, sin prefijo.
	 * @param string   $to       Estado nuevo, sin prefijo.
	 * @param WC_Order $order    Pedido.
	 * @return void
	 */
	public static function date_sale_on_payment( $order_id, $from, $to, $order ) {
		if ( 'created' === iwq_get_option( 'sale_date', 'paid' ) ) {
			return;
		}

		$paid = wc_get_is_paid_statuses();

		if ( in_array( $from, $paid, true ) || ! in_array( $to, $paid, true ) ) {
			return;
		}

		if ( ! $order instanceof WC_Order || ! iwq_has_quote( $order ) || $order->get_meta( '_iwq_sale_dated' ) ) {
			return;
		}

		$requested = $order->get_date_created();

		$order->set_date_created( time() );
		$order->update_meta_data( '_iwq_sale_dated', 'yes' );
		$order->update_meta_data( IWQ_Quote::META_REQUESTED_AT, $requested ? $requested->getTimestamp() : 0 );
		$order->add_order_note(
			sprintf(
				/* translators: %s: fecha de la solicitud. */
				__( 'Presupuesto convertido en pedido. La fecha del pedido pasa a ser la del pago; la solicitud se hizo el %s.', 'imagina-woo-quotes' ),
				$requested ? wc_format_datetime( $requested ) : ''
			)
		);
		$order->save();
	}

	/**
	 * Permite editar líneas y precios mientras el presupuesto se negocia.
	 *
	 * @param bool     $is_editable Valor actual.
	 * @param WC_Order $order       Pedido.
	 * @return bool
	 */
	public static function make_editable( $is_editable, $order ) {
		if ( $order instanceof WC_Order && in_array( $order->get_status(), array( 'iwq-new', 'iwq-pending', 'iwq-expired', 'iwq-rejected' ), true ) ) {
			return true;
		}

		return $is_editable;
	}

	/**
	 * Un presupuesto aceptado se puede pagar.
	 *
	 * @param string[] $statuses Estados válidos para pago.
	 * @param WC_Order $order    Pedido.
	 * @return string[]
	 */
	public static function valid_for_payment( $statuses, $order ) {
		$statuses[] = 'iwq-accepted';

		return $statuses;
	}

	/**
	 * El cliente puede retirar una solicitud que aún no se ha valorado.
	 *
	 * Una vez enviado el presupuesto lo que corresponde es rechazarlo: la
	 * tienda recibe el aviso y el motivo, y cancelarlo se saltaría las dos cosas.
	 *
	 * @param string[] $statuses Estados válidos para cancelar.
	 * @param WC_Order $order    Pedido.
	 * @return string[]
	 */
	public static function valid_for_cancel( $statuses, $order ) {
		return array_merge( $statuses, array( 'iwq-new' ) );
	}

	/**
	 * Colorea las etiquetas de estado en el listado de pedidos.
	 *
	 * Son ~15 líneas de CSS; imprimirlas en línea evita una petición HTTP
	 * extra en el admin.
	 *
	 * @return void
	 */
	public static function print_status_styles() {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;

		if ( ! $screen || ! in_array( $screen->id, array( 'edit-shop_order', 'woocommerce_page_wc-orders' ), true ) ) {
			return;
		}

		// La columna de WooCommerce está pensada para nombres más cortos.
		echo '<style id="iwq-status-colors">.wp-list-table .column-order_status.column-order_status.column-order_status{width:21ch}';

		foreach ( self::$colors as $status => $color ) {
			printf(
				'.order-status.status-%1$s{background:%2$s;color:%3$s}',
				esc_attr( $status ),
				esc_attr( $color['bg'] ),
				esc_attr( $color['fg'] )
			);
		}

		echo '</style>';
	}
}
