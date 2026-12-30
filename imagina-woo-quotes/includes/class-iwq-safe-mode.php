<?php
/**
 * Modo seguro: lo que sigue en pie cuando el plugin no puede arrancar entero,
 * por ejemplo porque la licencia no está activa.
 *
 * Apagarse del todo perjudicaría a la tienda y a sus clientes: los precios que
 * ocultó volverían a verse, los enlaces de los presupuestos enviados dejarían
 * de abrir y los aceptados no se podrían pagar. En este modo eso se mantiene, y
 * se apaga lo nuevo: botones, lista, solicitudes, ajustes y tareas programadas.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Safe_Mode
 */
class IWQ_Safe_Mode {

	/**
	 * Si el plugin ha arrancado en este modo.
	 *
	 * @var bool
	 */
	private static $on = false;

	/**
	 * Constructor.
	 */
	public function __construct() {
		add_action( 'admin_notices', array( $this, 'render_notice' ) );
	}

	/**
	 * Arranca en modo seguro si el plugin completo no lo ha hecho.
	 *
	 * Sin una instalación previa no hay precios ni presupuestos que cuidar.
	 *
	 * @return void
	 */
	public static function maybe_start() {
		if ( did_action( 'iwq_loaded' ) || ! class_exists( 'WooCommerce' ) || ! get_option( 'iwq_version' ) ) {
			return;
		}

		self::$on = true;

		IWQ::instance();
	}

	/**
	 * Indica si el plugin está en modo seguro.
	 *
	 * @return bool
	 */
	public static function is_on() {
		return self::$on;
	}

	/**
	 * Lo que ve un visitante en la página de solicitud.
	 *
	 * @return string
	 */
	public static function get_page_html() {
		$html = '';

		// Un enlace caducado deja aquí su aviso.
		if ( function_exists( 'wc_print_notices' ) && WC()->session ) {
			$html = (string) wc_print_notices( true );
		}

		/**
		 * Filtra el texto de la página de solicitud en modo seguro.
		 *
		 * @param string $message Texto.
		 */
		$message = apply_filters( 'iwq_safe_mode_message', __( 'En este momento no recibimos solicitudes de presupuesto por esta página. Escríbenos y te ayudamos.', 'imagina-woo-quotes' ) );

		return sprintf(
			'<div class="iwq iwq-quote-page">%1$s<p>%2$s</p><p><a href="%3$s">%4$s</a></p></div>',
			$html,
			esc_html( $message ),
			esc_url( wc_get_page_permalink( 'shop' ) ),
			esc_html__( 'Ver el catálogo', 'imagina-woo-quotes' )
		);
	}

	/**
	 * Explica a la tienda qué sigue funcionando y qué no.
	 *
	 * @return void
	 */
	public function render_notice() {
		$screen  = get_current_screen();
		$screens = array( 'dashboard', 'plugins', 'edit-product', 'product', 'edit-shop_order', 'shop_order', 'woocommerce_page_wc-orders' );

		if ( ! $screen || ! in_array( $screen->id, $screens, true ) || ! current_user_can( 'manage_woocommerce' ) ) {
			return;
		}

		printf(
			'<div class="notice notice-warning"><p><strong>%1$s</strong> %2$s</p><p>%3$s</p></div>',
			esc_html__( 'Imagina Quotes está en modo seguro porque su licencia no está activa.', 'imagina-woo-quotes' ),
			esc_html__( 'No aparecen los botones para pedir presupuesto ni llegan solicitudes nuevas. Al activar la licencia vuelve todo, con tus ajustes como los dejaste.', 'imagina-woo-quotes' ),
			esc_html__( 'Mientras tanto, los precios que ocultaste siguen ocultos y tus clientes pueden abrir, aceptar y pagar los presupuestos que ya les enviaste.', 'imagina-woo-quotes' )
		);
	}
}
