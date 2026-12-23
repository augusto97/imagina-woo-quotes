<?php
/**
 * Panel del presupuesto dentro de la pantalla del pedido.
 *
 * Los precios se editan con el editor de líneas nativo de WooCommerce: aquí
 * solo añadimos lo que es propio del presupuesto (vencimiento, plantilla de
 * PDF, negociación y el botón de enviar).
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Order_Metabox
 */
class IWQ_Order_Metabox {

	/**
	 * Constructor.
	 */
	public function __construct() {
		add_action( 'add_meta_boxes', array( $this, 'register' ), 20, 2 );
		add_action( 'woocommerce_process_shop_order_meta', array( $this, 'save' ), 20 );

		// Después de que WooCommerce guarde el estado elegido en el pedido
		// (40): si no, desharía el cambio que hace el botón.
		add_action( 'woocommerce_process_shop_order_meta', array( $this, 'run_action' ), 60 );
	}

	/**
	 * Registra el panel, compatible con HPOS y con el editor clásico.
	 *
	 * @param string          $screen_id Pantalla actual.
	 * @param WC_Order|WP_Post $object   Objeto de la pantalla.
	 * @return void
	 */
	public function register( $screen_id, $object = null ) {
		$order = $object instanceof WC_Order ? $object : wc_get_order( is_object( $object ) ? $object->ID : 0 );

		if ( ! $order || ! iwq_has_quote( $order ) ) {
			return;
		}

		add_meta_box(
			'iwq-quote',
			__( 'Presupuesto', 'imagina-woo-quotes' ),
			array( $this, 'render' ),
			$screen_id,
			'side',
			'high'
		);

		add_meta_box(
			'iwq-request-data',
			__( 'Datos de la solicitud', 'imagina-woo-quotes' ),
			array( $this, 'render_request_data' ),
			$screen_id,
			'normal',
			'high'
		);
	}

	/**
	 * Pinta las respuestas del formulario y los adjuntos.
	 *
	 * @param WC_Order|WP_Post $object Objeto de la pantalla.
	 * @return void
	 */
	public function render_request_data( $object ) {
		$order = $object instanceof WC_Order ? $object : wc_get_order( $object->ID );
		$quote = iwq_get_quote( $order );

		if ( ! $quote ) {
			return;
		}

		iwq_get_template(
			'admin/order-request-data.php',
			array(
				'order'     => $order,
				'form_data' => $quote->get_form_data(),
				'fields'    => iwq_get_all_form_fields(),
			)
		);
	}

	/**
	 * Pinta el panel.
	 *
	 * @param WC_Order|WP_Post $object Objeto de la pantalla.
	 * @return void
	 */
	public function render( $object ) {
		$order = $object instanceof WC_Order ? $object : wc_get_order( $object->ID );
		$quote = iwq_get_quote( $order );

		if ( ! $quote ) {
			return;
		}

		wp_nonce_field( 'iwq_save_quote', 'iwq_quote_nonce' );

		iwq_get_template(
			'admin/order-metabox.php',
			array(
				'order' => $order,
				'quote' => $quote,
			)
		);
	}

	/**
	 * Guarda los datos propios del presupuesto.
	 *
	 * @param int $order_id ID del pedido.
	 * @return void
	 */
	public function save( $order_id ) {
		// Se lee de nuevo: WooCommerce acaba de guardar los precios de las
		// líneas, y el objeto que pasa la pantalla es anterior.
		$order = $this->is_valid_request() ? wc_get_order( $order_id ) : false;

		if ( ! $order || ! iwq_has_quote( $order ) ) {
			return;
		}

		$quote = new IWQ_Quote( $order );

		// phpcs:disable WordPress.Security.NonceVerification.Missing -- comprobado arriba.
		if ( isset( $_POST['iwq_expiry_date'] ) ) {
			$raw = sanitize_text_field( wp_unslash( $_POST['iwq_expiry_date'] ) );

			// Una fecha vacía significa «sin vencimiento».
			$quote->set_expiry_date( $raw ? IWQ_Quote::end_of_day( $raw ) : 0 );
		}

		if ( isset( $_POST['iwq_pdf_template_id'] ) ) {
			$order->update_meta_data( '_iwq_pdf_template_id', absint( $_POST['iwq_pdf_template_id'] ) );
		}

		if ( isset( $_POST['iwq_discount'] ) && iwq_is_quote( $order ) ) {
			$quote->set_discount( (float) wc_format_decimal( sanitize_text_field( wp_unslash( $_POST['iwq_discount'] ) ) ) );
		}
		// phpcs:enable

		// Al enviar el presupuesto, el mensaje viaja en ese mismo correo.
		$message = $this->get_message();

		if ( '' !== $message && 'send' !== $this->get_action() && $quote->is_open() ) {
			$quote->add_admin_reply( $message );
		}

		$order->save();
	}

	/**
	 * Ejecuta el botón pulsado en el panel.
	 *
	 * @param int $order_id ID del pedido.
	 * @return void
	 */
	public function run_action( $order_id ) {
		$action = $this->is_valid_request() ? $this->get_action() : '';
		$order  = '' !== $action ? wc_get_order( $order_id ) : false;

		if ( ! $order || ! iwq_is_quote( $order ) ) {
			return;
		}

		$quote = new IWQ_Quote( $order );
		$done  = true;

		switch ( $action ) {
			case 'send':
				$done = $quote->send( true, $this->get_message() );
				break;

			case 'accept':
				$done = $quote->accept( 'admin' );
				break;

			case 'reject':
				$done = $quote->reject( '', 'admin' );
				break;
		}

		if ( ! $done ) {
			WC_Admin_Meta_Boxes::add_error( __( 'El presupuesto ha cambiado de estado y esa acción ya no se puede hacer.', 'imagina-woo-quotes' ) );
		}
	}

	/**
	 * Comprueba que el guardado viene de nuestro panel y de alguien con permiso.
	 *
	 * @return bool
	 */
	private function is_valid_request() {
		$nonce = isset( $_POST['iwq_quote_nonce'] ) ? sanitize_text_field( wp_unslash( $_POST['iwq_quote_nonce'] ) ) : '';

		return wp_verify_nonce( $nonce, 'iwq_save_quote' ) && current_user_can( 'edit_shop_orders' );
	}

	/**
	 * Botón del panel que envió el formulario.
	 *
	 * @return string `send`, `accept`, `reject` o vacío.
	 */
	private function get_action() {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- comprobado en is_valid_request().
		return isset( $_POST['iwq_action'] ) ? sanitize_key( wp_unslash( $_POST['iwq_action'] ) ) : '';
	}

	/**
	 * Mensaje escrito para el cliente.
	 *
	 * @return string
	 */
	private function get_message() {
		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- comprobado en is_valid_request().
		return isset( $_POST['iwq_admin_message'] ) ? trim( sanitize_textarea_field( wp_unslash( $_POST['iwq_admin_message'] ) ) ) : '';
	}
}
