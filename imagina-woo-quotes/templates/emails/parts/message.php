<?php
/**
 * Mensaje de la conversación, con su autor y su fecha.
 *
 * @package ImaginaWooQuotes
 *
 * @var WC_Order   $order Pedido.
 * @var array|null $entry Entrada de la conversación.
 */

defined( 'ABSPATH' ) || exit;

if ( empty( $entry['message'] ) ) {
	return;
}

$iwq_author = 'customer' === $entry['author'] ? $order->get_formatted_billing_full_name() : get_bloginfo( 'name' );
?>
<div class="iwq-quote-box">
	<?php echo nl2br( esc_html( $entry['message'] ) ); ?>
	<div class="iwq-who"><?php echo esc_html( $iwq_author ); ?> · <?php echo esc_html( wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), $entry['date'] ) ); ?></div>
</div>
