<?php
/**
 * Email: respuesta de la tienda al cliente.
 *
 * Devuelve solo el cuerpo; el envoltorio lo pone emails/layout.php según el
 * diseño elegido. Se puede sobreescribir copiándolo a
 * `tu-tema/imagina-woo-quotes/emails/iwq-reply.php`.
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

$iwq_part = static function ( $part, $args = array() ) use ( $order, $quote, $sent_to_admin ) {
	iwq_get_template( 'emails/parts/' . $part . '.php', array_merge( compact( 'order', 'quote', 'sent_to_admin' ), $args ) );
};
?>
<p><?php echo esc_html( iwq_get_greeting( $order ) ); ?></p>
<p><?php esc_html_e( 'Te hemos escrito sobre tu presupuesto:', 'imagina-woo-quotes' ); ?></p>

<?php
$iwq_part( 'message', array( 'entry' => $quote->get_latest_entry( 'admin' ) ) );
$iwq_part( 'summary' );
$iwq_part( 'cta', array( 'buttons' => array( array( 'url' => $quote->get_public_url(), 'label' => __( 'Ver y responder', 'imagina-woo-quotes' ), 'primary' => true ) ) ) );

if ( $additional_content ) {
	echo wp_kses_post( wpautop( wptexturize( $additional_content ) ) );
}
