<?php
/**
 * Email en texto plano: respuesta de la tienda al cliente.
 *
 * @package ImaginaWooQuotes
 *
 * @var WC_Order  $order              Pedido.
 * @var IWQ_Quote $quote              Presupuesto.
 * @var string    $email_heading      Encabezado.
 * @var string    $additional_content Contenido adicional configurado.
 * @var bool      $sent_to_admin      Si el email va al administrador.
 * @var WC_Email  $email              Email en curso.
 */

defined( 'ABSPATH' ) || exit;

echo "= " . esc_html( $email_heading ) . " =\n\n";

echo esc_html( iwq_get_greeting( $order ) ) . "\n\n";

echo esc_html__( 'Te hemos escrito sobre tu presupuesto:', 'imagina-woo-quotes' ) . "\n\n";

$iwq_entry = $quote ? $quote->get_latest_entry( 'admin' ) : null;

if ( $iwq_entry ) {
	echo esc_html( $iwq_entry['message'] ) . "\n\n";
}

if ( $quote ) {
	echo esc_html__( 'Ver y responder:', 'imagina-woo-quotes' ) . " " . esc_url( $quote->get_public_url() ) . "\n";
}

if ( $additional_content ) {
	echo "\n" . esc_html( wp_strip_all_tags( wptexturize( $additional_content ) ) ) . "\n";
}

echo "\n" . esc_html( apply_filters( 'woocommerce_email_footer_text', get_option( 'woocommerce_email_footer_text' ) ) ) . "\n";
