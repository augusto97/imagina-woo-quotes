<?php
/**
 * Carga de estilos y scripts del front.
 *
 * La regla es simple: nada se encola en páginas que no lo necesitan. Un blog
 * o una página de contacto no deben pagar el peso de este plugin.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Assets
 */
class IWQ_Assets {

	/**
	 * Constructor.
	 */
	public function __construct() {
		add_action( 'wp_enqueue_scripts', array( $this, 'enqueue' ) );
	}

	/**
	 * Encola los assets si la página los va a necesitar.
	 *
	 * @return void
	 */
	public function enqueue() {
		if ( wp_script_is( 'iwq-frontend', 'enqueued' ) || ! $this->page_needs_assets() ) {
			return;
		}

		wp_enqueue_style(
			'iwq-frontend',
			self::get_url( 'assets/css/frontend.css' ),
			array(),
			IWQ_VERSION
		);

		// Los ajustes de la pestaña «Diseño» viajan como variables CSS en
		// línea: unas decenas de bytes, sin archivos generados.
		$design_css = IWQ_Design::get_css();

		if ( '' !== $design_css ) {
			wp_add_inline_style( 'iwq-frontend', $design_css );
		}

		wp_enqueue_script(
			'iwq-frontend',
			self::get_url( 'assets/js/frontend.js' ),
			array(),
			IWQ_VERSION,
			array(
				'strategy'  => 'defer',
				'in_footer' => true,
			)
		);

		wp_localize_script( 'iwq-frontend', 'iwqData', $this->get_script_data() );
	}

	/**
	 * URL de una hoja de estilos o un script, minificado si lo hay.
	 *
	 * El zip instalable trae la versión reducida de cada archivo; en el
	 * repositorio solo está el original.
	 *
	 * @param string $file Ruta dentro del plugin.
	 * @return string
	 */
	public static function get_url( $file ) {
		$min = preg_replace( '/\.(css|js)$/', '.min.$1', $file );

		return IWQ_URL . ( ( ! defined( 'SCRIPT_DEBUG' ) || ! SCRIPT_DEBUG ) && is_readable( IWQ_DIR . $min ) ? $min : $file );
	}

	/**
	 * Datos que el script necesita del servidor.
	 *
	 * @return array<string,mixed>
	 */
	private function get_script_data() {
		return array(
			'ajaxUrl'   => WC_AJAX::get_endpoint( '%%endpoint%%' ),
			'nonce'     => wp_create_nonce( 'iwq_frontend' ),
			'quoteUrl'  => $this->get_quote_page_url(),
			'openAfterAdd' => iwq_option_enabled( 'open_drawer_after_add', true ),
			'redirect'  => iwq_option_enabled( 'redirect_after_add' ),
			'i18n'      => array(
				'added'     => iwq_get_option( 'button_label_added', __( 'Ya está en tu presupuesto', 'imagina-woo-quotes' ) ),
				'add'       => iwq_get_option( 'button_label', __( 'Solicitar presupuesto', 'imagina-woo-quotes' ) ),
				'error'     => __( 'Algo ha fallado. Inténtalo de nuevo.', 'imagina-woo-quotes' ),
				'confirmClear' => __( '¿Seguro que quieres vaciar la lista?', 'imagina-woo-quotes' ),
				'itemAdded' => __( 'Producto añadido a tu lista de presupuesto.', 'imagina-woo-quotes' ),
				'itemRemoved' => __( 'Producto quitado de tu lista.', 'imagina-woo-quotes' ),
				/* translators: %d: cantidad que ha quedado tras aplicar los límites del producto. */
				'quantityLimited' => __( 'La cantidad ha quedado en %d por los límites de este producto.', 'imagina-woo-quotes' ),
				'viewRequest' => __( 'Ver mi solicitud', 'imagina-woo-quotes' ),
				'countOne'    => __( '(1 producto)', 'imagina-woo-quotes' ),
				/* translators: %d: número de productos. */
				'countMany'   => __( '(%d productos)', 'imagina-woo-quotes' ),
			),
		);
	}

	/**
	 * URL de la página de la lista de presupuesto.
	 *
	 * @return string
	 */
	private function get_quote_page_url() {
		$page_id = (int) iwq_get_option( 'quote_page_id' );

		return $page_id ? get_permalink( $page_id ) : '';
	}

	/**
	 * Encola los assets fuera de wp_enqueue_scripts, cuando la página resulta
	 * necesitarlos al renderizar. Es seguro llamarla varias veces.
	 *
	 * @return void
	 */
	public static function ensure() {
		$assets = IWQ::instance()->get( 'assets' );

		if ( $assets instanceof self ) {
			$assets->enqueue();
		}
	}

	/**
	 * Indica si el contenido de la página trae productos de WooCommerce:
	 * bloques de la tienda o sus shortcodes. Sirve para cargar los assets en
	 * la cabecera, sin parpadeo, en portadas y páginas que no son de tienda.
	 *
	 * @return bool
	 */
	private function content_has_products() {
		if ( ! is_singular() ) {
			return false;
		}

		$post = get_post();

		if ( ! $post || '' === $post->post_content ) {
			return false;
		}

		$content = $post->post_content;

		if ( false !== strpos( $content, '<!-- wp:woocommerce/' ) ) {
			return true;
		}

		$shortcodes = array( 'products', 'product', 'product_page', 'product_category', 'product_categories', 'recent_products', 'featured_products', 'sale_products', 'best_selling_products', 'top_rated_products', 'iwq_quote_button', 'iwq_quote_count', 'iwq_quote_list' );

		foreach ( $shortcodes as $shortcode ) {
			if ( has_shortcode( $content, $shortcode ) ) {
				return true;
			}
		}

		return false;
	}

	/**
	 * Decide si la página actual puede necesitar los assets.
	 *
	 * Se resuelve antes de renderizar, así que es una predicción: preferimos
	 * cubrir de más en las páginas de tienda a arriesgar un parpadeo de
	 * estilos sin aplicar.
	 *
	 * @return bool
	 */
	private function page_needs_assets() {
		if ( ! iwq_option_enabled( 'enabled', true ) ) {
			return false;
		}

		if ( IWQ_Frontend::needs_assets() || IWQ_Frontend::is_quote_page() ) {
			return true;
		}

		// Sin botones, la tienda no los necesita.
		if ( IWQ_Safe_Mode::is_on() ) {
			return false;
		}

		// El pago queda fuera: ahí no hay nada que presupuestar, y cada archivo
		// de menos cuenta. Si el menú lleva el contador, se carga al pintarlo.
		$is_woo_page = is_woocommerce() || is_cart() || is_account_page() || $this->content_has_products();

		/**
		 * Filtra si la página actual carga los assets del plugin.
		 *
		 * Útil para una portada que muestra productos con el botón.
		 *
		 * @param bool $is_woo_page Decisión calculada.
		 */
		return (bool) apply_filters( 'iwq_enqueue_assets', $is_woo_page );
	}
}
