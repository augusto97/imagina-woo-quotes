<?php
/**
 * Plugin Name: Imagina Quotes
 * Plugin URI:  https://github.com/augusto97/imagina-woo-quotes
 * Description: Permite a los clientes armar una lista de productos y solicitar un presupuesto. El presupuesto se gestiona como un pedido de WooCommerce, con PDF, emails y formulario configurable.
 * Version:     1.14.0
 * Author:      Imagina
 * Text Domain: imagina-woo-quotes
 * Domain Path: /languages
 * License:     GPL-3.0-or-later
 * License URI: https://www.gnu.org/licenses/gpl-3.0.html
 * Requires at least: 6.4
 * Requires PHP: 8.1
 * Requires Plugins: woocommerce
 * WC requires at least: 8.0
 * WC tested up to: 11.4
 *
 * @package ImaginaWooQuotes
 */

// Es una sola instrucción a propósito. Las copias con licencia llevan su
// comprobación justo detrás, y el arranque básico tiene que ir antes: sin él
// no habría modo seguro. No la partas en dos.
// phpcs:ignore Squiz.Operators.ValidLogicalOperators.NotAllowed -- «and» va después de «||».
defined( 'ABSPATH' ) || exit and require_once __DIR__ . '/includes/iwq-bootstrap.php';

// Con prioridad tardía para que WooCommerce ya haya definido sus clases base
// (WC_Email, WC_Payment_Gateway, etc.).
add_action( 'plugins_loaded', array( 'IWQ', 'start' ), 20 );

register_activation_hook( IWQ_FILE, array( 'IWQ_Install', 'activate' ) );
