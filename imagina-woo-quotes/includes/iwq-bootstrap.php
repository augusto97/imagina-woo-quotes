<?php
/**
 * Lo que el plugin necesita siempre, también en modo seguro.
 *
 * El archivo principal lo carga en la misma instrucción que comprueba ABSPATH.
 * Lo demás del archivo principal puede no llegar a ejecutarse (por ejemplo, si
 * la licencia de la copia instalada no está activa); lo de aquí, sí.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

define( 'IWQ_VERSION', '1.14.0' );
define( 'IWQ_FILE', dirname( __DIR__ ) . '/imagina-woo-quotes.php' );
define( 'IWQ_DIR', plugin_dir_path( IWQ_FILE ) );
define( 'IWQ_URL', plugin_dir_url( IWQ_FILE ) );
define( 'IWQ_BASENAME', plugin_basename( IWQ_FILE ) );
define( 'IWQ_SLUG', 'imagina-woo-quotes' );
define( 'IWQ_TEMPLATE_PATH', IWQ_DIR . 'templates/' );
define( 'IWQ_DOCS_URL', 'https://imaginawp.com/docs/woo-quotes/' );

require_once IWQ_DIR . 'includes/class-iwq-autoloader.php';
require_once IWQ_DIR . 'includes/iwq-core-functions.php';
require_once IWQ_DIR . 'includes/iwq-form-functions.php';
require_once IWQ_DIR . 'includes/iwq-template-functions.php';

/**
 * Declara compatibilidad con las características de WooCommerce que tratan a
 * los plugins sin declaración como incompatibles: HPOS (pedidos en tablas
 * propias), bloques de carrito y finalizar compra, y el editor de productos
 * nuevo (experimental, retirado en WooCommerce 11): el plugin funciona con él;
 * el ajuste por producto vive en el editor clásico.
 */
add_action(
	'before_woocommerce_init',
	static function () {
		if ( ! class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			return;
		}

		foreach ( array( 'custom_order_tables', 'cart_checkout_blocks', 'product_block_editor' ) as $iwq_feature ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( $iwq_feature, IWQ_FILE, true );
		}
	}
);

// Justo después del arranque completo: si no ha ocurrido, toca el modo seguro.
add_action( 'plugins_loaded', array( 'IWQ_Safe_Mode', 'maybe_start' ), 21 );

register_deactivation_hook( IWQ_FILE, array( 'IWQ_Install', 'deactivate' ) );
