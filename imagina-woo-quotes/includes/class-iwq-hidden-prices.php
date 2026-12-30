<?php
/**
 * Cierra las salidas por las que un precio oculto seguía siendo público.
 *
 * Sustituir el precio en pantalla no basta: WooCommerce lo publica también en
 * los datos estructurados que leen los buscadores, en las etiquetas que leen
 * las redes sociales, en el código de las variaciones y en su API pública de
 * la tienda.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Hidden_Prices
 */
class IWQ_Hidden_Prices {

	/**
	 * Constructor.
	 */
	public function __construct() {
		add_filter( 'woocommerce_structured_data_product', array( $this, 'clean_structured_data' ), 100, 2 );
		add_filter( 'woocommerce_open_graph_tags', array( $this, 'clean_social_tags' ), 100, 2 );

		// Rank Math escribe sus propias etiquetas y datos en la ficha.
		add_filter( 'rank_math/json_ld', array( $this, 'clean_rank_math_data' ), 1000 );
		add_filter( 'rank_math/opengraph/facebook/product_price_amount', array( $this, 'clean_rank_math_tag' ), 100 );
		add_filter( 'rank_math/opengraph/facebook/product_price_currency', array( $this, 'clean_rank_math_tag' ), 100 );
		add_filter( 'rank_math/opengraph/slack_enhanced_data', array( $this, 'clean_rank_math_preview' ), 100 );

		add_filter( 'woocommerce_available_variation', array( $this, 'clean_variation' ), 100, 3 );
		add_filter( 'rest_request_after_callbacks', array( $this, 'clean_store_api' ), 100, 3 );
		add_filter( 'woocommerce_hydration_request_after_callbacks', array( $this, 'clean_store_api' ), 100, 3 );
	}

	/**
	 * Quita la oferta, y con ella el precio, de los datos para buscadores.
	 *
	 * @param array      $markup  Datos estructurados.
	 * @param WC_Product $product Producto.
	 * @return array
	 */
	public function clean_structured_data( $markup, $product ) {
		if ( IWQ_Exclusions::should_hide_price( $product ) ) {
			unset( $markup['offers'] );
		}

		return $markup;
	}

	/**
	 * Quita el precio de las etiquetas para redes sociales (Open Graph), que
	 * WooCommerce escribe en la ficha del producto desde la versión 11.4.
	 *
	 * @param array[] $tags    Grupos de etiquetas, con su nombre como clave.
	 * @param mixed   $product Producto, o el objeto de la página si no es una ficha.
	 * @return array[]
	 */
	public function clean_social_tags( $tags, $product ) {
		if ( ! is_array( $tags ) || ! $product instanceof WC_Product || ! IWQ_Exclusions::should_hide_price( $product ) ) {
			return $tags;
		}

		// product:price:amount, og:price:standard_amount, product:sale_price_dates:start…
		return array_filter(
			$tags,
			static function ( $group ) {
				return ! preg_grep( '/:(sale_)?price/', array_keys( (array) $group ) );
			}
		);
	}

	/**
	 * Indica si la página es la ficha de un producto con el precio oculto.
	 *
	 * @return bool
	 */
	private function is_hidden_product_page() {
		return is_singular( 'product' ) && IWQ_Exclusions::should_hide_price( wc_get_product( get_queried_object_id() ) );
	}

	/**
	 * Rank Math: quita la oferta de los datos para buscadores, también la de
	 * cada variación.
	 *
	 * @param mixed $data Datos estructurados de la página.
	 * @return mixed
	 */
	public function clean_rank_math_data( $data ) {
		if ( ! is_array( $data ) || ! $this->is_hidden_product_page() ) {
			return $data;
		}

		$clean = static function ( $node ) use ( &$clean ) {
			unset( $node['offers'] );

			foreach ( $node as $key => $value ) {
				$node[ $key ] = is_array( $value ) ? $clean( $value ) : $value;
			}

			return $node;
		};

		return $clean( $data );
	}

	/**
	 * Rank Math: vacía las etiquetas de precio para redes sociales; vacías, no
	 * se escriben.
	 *
	 * @param mixed $content Valor de la etiqueta.
	 * @return mixed
	 */
	public function clean_rank_math_tag( $content ) {
		return $this->is_hidden_product_page() ? '' : $content;
	}

	/**
	 * Rank Math: quita el precio de la vista previa del enlace en Slack y otras
	 * aplicaciones de mensajes.
	 *
	 * @param mixed $data Datos, con su nombre ya traducido como clave.
	 * @return mixed
	 */
	public function clean_rank_math_preview( $data ) {
		if ( is_array( $data ) && $this->is_hidden_product_page() ) {
			unset( $data[ __( 'Price', 'seo-by-rank-math' ) ] ); // phpcs:ignore WordPress.WP.I18n.TextDomainMismatch -- la clave la traduce Rank Math.
		}

		return $data;
	}

	/**
	 * Quita los importes de los datos de una variación.
	 *
	 * @param array                $data      Datos para el front.
	 * @param WC_Product_Variable  $parent    Producto.
	 * @param WC_Product_Variation $variation Variación.
	 * @return array
	 */
	public function clean_variation( $data, $parent, $variation ) {
		if ( is_array( $data ) && IWQ_Exclusions::should_hide_price( $variation ) ) {
			$data['display_price']         = '';
			$data['display_regular_price'] = '';
		}

		return $data;
	}

	/**
	 * Quita los importes de los productos en la API pública de la tienda.
	 *
	 * @param WP_REST_Response|mixed $response Respuesta.
	 * @param array                  $handler  Controlador.
	 * @param WP_REST_Request        $request  Petición.
	 * @return WP_REST_Response|mixed
	 */
	public function clean_store_api( $response, $handler, $request ) {
		if ( ! $response instanceof WP_REST_Response || 1 !== preg_match( '#^/wc/store(/v\\d+)?/products(/[\\w-]+)?/?$#', $request->get_route() ) ) {
			return $response;
		}

		$data = $response->get_data();

		if ( ! is_array( $data ) ) {
			return $response;
		}

		$response->set_data( isset( $data['prices'] ) ? $this->clean_product( $data ) : array_map( array( $this, 'clean_product' ), $data ) );

		return $response;
	}

	/**
	 * Vacía los importes de un producto de la API si su precio está oculto.
	 *
	 * @param mixed $item Producto tal como lo devuelve la API.
	 * @return mixed
	 */
	private function clean_product( $item ) {
		if ( ! is_array( $item ) || empty( $item['id'] ) || empty( $item['prices'] ) ) {
			return $item;
		}

		$product = wc_get_product( $item['id'] );

		if ( ! $product || ! IWQ_Exclusions::should_hide_price( $product ) ) {
			return $item;
		}

		$prices = (array) $item['prices'];

		foreach ( array( 'price', 'regular_price', 'sale_price' ) as $key ) {
			$prices[ $key ] = '';
		}

		$prices['price_range'] = null;
		$item['prices']        = is_object( $item['prices'] ) ? (object) $prices : $prices;

		return $item;
	}
}
