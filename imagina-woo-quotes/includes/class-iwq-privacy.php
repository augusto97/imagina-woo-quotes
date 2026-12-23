<?php
/**
 * Datos personales de los presupuestos en las herramientas de privacidad de
 * WordPress (Herramientas → Exportar y Borrar datos personales).
 *
 * WooCommerce ya exporta y anonimiza el pedido. Aquí se añade lo que guarda
 * este plugin: las respuestas del formulario, los adjuntos, la conversación y
 * el PDF.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Privacy
 */
class IWQ_Privacy {

	/**
	 * Constructor.
	 */
	public function __construct() {
		add_filter( 'woocommerce_privacy_export_order_personal_data', array( $this, 'export' ), 10, 2 );
		add_action( 'woocommerce_privacy_remove_order_personal_data', array( $this, 'erase' ) );
	}

	/**
	 * Añade los datos del presupuesto a la exportación del pedido.
	 *
	 * @param array    $data  Datos del pedido.
	 * @param WC_Order $order Pedido.
	 * @return array
	 */
	public function export( $data, $order ) {
		if ( ! iwq_has_quote( $order ) ) {
			return $data;
		}

		$quote  = new IWQ_Quote( $order );
		$fields = iwq_get_all_form_fields();

		foreach ( $quote->get_form_data() as $id => $value ) {
			if ( ! isset( $fields[ $id ] ) || ( is_array( $value ) ? ! $value : '' === (string) $value ) ) {
				continue;
			}

			$data[] = array(
				'name'  => $fields[ $id ]['label'],
				'value' => iwq_format_form_value( $value, $fields[ $id ], 0, false ),
			);
		}

		foreach ( $quote->get_negotiation_thread() as $entry ) {
			if ( 'customer' === $entry['author'] && '' !== $entry['message'] ) {
				$data[] = array(
					'name'  => __( 'Mensaje en el presupuesto', 'imagina-woo-quotes' ),
					'value' => $entry['message'],
				);
			}
		}

		return $data;
	}

	/**
	 * Borra los datos personales del presupuesto cuando WooCommerce anonimiza
	 * el pedido. Se conservan los importes, que son parte de la venta.
	 *
	 * @param WC_Order $order Pedido.
	 * @return void
	 */
	public function erase( $order ) {
		if ( ! iwq_has_quote( $order ) ) {
			return;
		}

		$quote = new IWQ_Quote( $order );

		IWQ_Uploads::delete_files( $quote->get_form_data() );
		IWQ_PDF::delete( $order );

		$thread = array_map(
			static function ( $entry ) {
				$entry['message'] = '';
				$entry['user_id'] = 0;

				return $entry;
			},
			$quote->get_negotiation_thread()
		);

		$order->update_meta_data( IWQ_Quote::META_NEGOTIATION, $thread );
		$order->delete_meta_data( IWQ_Quote::META_FORM_DATA );
		$order->delete_meta_data( IWQ_Quote::META_REJECT_REASON );
		$order->delete_meta_data( IWQ_PDF::META_VERSION );
		$order->save_meta_data();
	}
}
