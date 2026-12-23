<?php
/**
 * Estadísticas de presupuestos.
 *
 * Los gráficos se dibujan con SVG generado en PHP en lugar de cargar una
 * librería: son barras y porcentajes, y Chart.js pesa más de 200 KB para
 * esto.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Statistics
 */
class IWQ_Statistics {

	/**
	 * Periodos que se pueden consultar, en días.
	 */
	const PERIODS = array( 7, 30, 90, 365 );

	/**
	 * Filtro de los pedidos que nacieron como presupuesto.
	 */
	const QUOTES = array(
		'meta_key'   => IWQ_Quote::META_IS_QUOTE,
		'meta_value' => 'yes',
	);

	/**
	 * Filtro de los presupuestos de ejemplo.
	 */
	const SAMPLES = array(
		'meta_key'   => '_iwq_sample',
		'meta_value' => 'yes',
	);

	/**
	 * Estados de WooCommerce de un presupuesto aceptado que falta por cobrar.
	 */
	const UNPAID = array( 'pending', 'on-hold', 'failed' );

	/**
	 * Calcula las métricas del periodo indicado.
	 *
	 * @param int $days Número de días hacia atrás.
	 * @return array<string,mixed>
	 */
	public static function get_data( $days = 30 ) {
		$cache_key = 'iwq_stats_' . $days;
		$cached    = get_transient( $cache_key );

		if ( false !== $cached ) {
			return $cached;
		}

		$after  = wp_date( 'Y-m-d', time() - ( $days * DAY_IN_SECONDS ) );
		$counts = array();

		foreach ( iwq_get_quote_statuses() as $status ) {
			$counts[ $status ] = self::count( array( 'status' => $status ), $after );
		}

		// Los presupuestos de ejemplo de la vista previa no son solicitudes.
		foreach ( self::get_orders( self::SAMPLES + array( 'status' => iwq_get_quote_statuses() ), $after ) as $sample ) {
			--$counts[ $sample->get_status() ];
		}

		// Al pagarse, un presupuesto pasa a los estados de WooCommerce. Sigue
		// siendo un éxito: sin contarlo, cuanto más se vende, peor parece todo.
		$counts['iwq-accepted'] += self::count( self::QUOTES + array( 'status' => self::UNPAID ), $after );
		$counts['paid']          = self::count( self::QUOTES + array( 'status' => wc_get_is_paid_statuses() ), $after );

		$total     = array_sum( $counts );
		$accepted  = $counts['iwq-accepted'] + $counts['paid'];
		$responded = $accepted + $counts['iwq-rejected'];

		$data = array(
			'total'         => $total,
			'counts'        => $counts,
			'accepted'      => $accepted,
			// Tasa de aceptación sobre los que el cliente respondió: incluir
			// los que siguen pendientes falsearía el dato a la baja.
			'accept_rate'   => $responded ? round( $accepted / $responded * 100, 1 ) : 0,
			'pay_rate'      => $accepted ? round( $counts['paid'] / $accepted * 100, 1 ) : 0,
			'response_rate' => $total ? round( $responded / $total * 100, 1 ) : 0,
			'value'         => self::get_accepted_value( $after ),
			'top'           => self::get_top_products(),
		);

		set_transient( $cache_key, $data, HOUR_IN_SECONDS );

		return $data;
	}

	/**
	 * Descarta las cifras guardadas cuando un presupuesto cambia de estado.
	 *
	 * @param int      $order_id ID del pedido.
	 * @param string   $from     Estado anterior.
	 * @param string   $to       Estado nuevo.
	 * @param WC_Order $order    Pedido.
	 * @return void
	 */
	public static function flush( $order_id, $from, $to, $order ) {
		if ( ! iwq_has_quote( $order ) ) {
			return;
		}

		foreach ( self::PERIODS as $days ) {
			delete_transient( 'iwq_stats_' . $days );
		}
	}

	/**
	 * Cuenta pedidos sin cargarlos: con `paginate` WooCommerce devuelve solo
	 * el total.
	 *
	 * @param array  $args  Filtros de la consulta.
	 * @param string $after Fecha de inicio.
	 * @return int
	 */
	private static function count( $args, $after ) {
		$result = wc_get_orders(
			$args + array(
				'date_created' => '>=' . $after,
				'limit'        => 1,
				'paginate'     => true,
				'return'       => 'ids',
			)
		);

		return (int) $result->total;
	}

	/**
	 * Recorre pedidos por páginas, para que una tienda con miles de
	 * presupuestos no los cargue todos de golpe.
	 *
	 * @param array  $args  Filtros de la consulta.
	 * @param string $after Fecha de inicio.
	 * @return Generator<WC_Order>
	 */
	private static function get_orders( $args, $after ) {
		$page = 1;

		do {
			$result = wc_get_orders(
				$args + array(
					'date_created' => '>=' . $after,
					'limit'        => 100,
					'paged'        => $page,
					'paginate'     => true,
				)
			);

			yield from $result->orders;

			++$page;
		} while ( $page <= $result->max_num_pages );
	}

	/**
	 * Suma el importe de los presupuestos aceptados del periodo, pagados o no.
	 *
	 * @param string $after Fecha de inicio.
	 * @return float
	 */
	private static function get_accepted_value( $after ) {
		$statuses = array_merge( array( 'iwq-accepted' ), self::UNPAID, wc_get_is_paid_statuses() );
		$total    = 0;

		foreach ( self::get_orders( self::QUOTES + array( 'status' => $statuses ), $after ) as $order ) {
			$total += (float) $order->get_total();
		}

		return $total;
	}

	/**
	 * Productos más solicitados, según el contador acumulado.
	 *
	 * @param int $limit Número de productos.
	 * @return array<int,array{name:string,count:int,id:int}>
	 */
	public static function get_top_products( $limit = 10 ) {
		$products = get_posts(
			array(
				'post_type'      => 'product',
				'posts_per_page' => $limit,
				'meta_key'       => '_iwq_request_count', // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_key
				'orderby'        => 'meta_value_num',
				'order'          => 'DESC',
				'meta_query'     => array( // phpcs:ignore WordPress.DB.SlowDBQuery.slow_db_query_meta_query
					array(
						'key'     => '_iwq_request_count',
						'value'   => 0,
						'compare' => '>',
						'type'    => 'NUMERIC',
					),
				),
			)
		);

		$top = array();

		foreach ( $products as $product ) {
			$top[] = array(
				'id'    => $product->ID,
				'name'  => $product->post_title,
				'count' => (int) get_post_meta( $product->ID, '_iwq_request_count', true ),
			);
		}

		return $top;
	}

	/**
	 * Pinta la pestaña de estadísticas.
	 *
	 * @return void
	 */
	public static function render() {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- solo elige el periodo mostrado.
		$days = isset( $_GET['days'] ) ? absint( $_GET['days'] ) : 30;
		$days = in_array( $days, self::PERIODS, true ) ? $days : 30;

		iwq_get_template(
			'admin/statistics.php',
			array(
				'data' => self::get_data( $days ),
				'days' => $days,
			)
		);
	}
}
