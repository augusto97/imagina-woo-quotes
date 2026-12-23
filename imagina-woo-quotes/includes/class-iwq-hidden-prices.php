<?php
/**
 * Cierra las salidas por las que un precio oculto seguía siendo público.
 *
 * Sustituir el precio en pantalla no basta: WooCommerce lo publica también en
 * los datos estructurados que leen los buscadores, en el código de las
 * variaciones y en su API pública de la tienda.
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
