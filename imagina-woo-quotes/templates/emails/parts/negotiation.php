<?php
/**
 * Lo último que ha dicho el cliente: su propuesta, su mensaje o ambos.
 *
 * @package ImaginaWooQuotes
 *
 * @var WC_Order  $order Pedido.
 * @var IWQ_Quote $quote Presupuesto.
 */

defined( 'ABSPATH' ) || exit;

$iwq_entry = $quote->get_latest_entry( 'customer' );

if ( ! $iwq_entry ) {
	return;
}

$iwq_args = array( 'currency' => $order->get_currency() );

if ( ! empty( $iwq_entry['offer'] ) ) :
	?>
	<table class="iwq-summary" cellpadding="0" cellspacing="0" role="presentation">
		<tr>
			<td class="iwq-label"><?php esc_html_e( 'Nuestro presupuesto', 'imagina-woo-quotes' ); ?></td>
			<td class="iwq-value"><?php echo esc_html( html_entity_decode( wp_strip_all_tags( wc_price( $order->get_total(), $iwq_args ) ), ENT_QUOTES, 'UTF-8' ) ); ?></td>
		</tr>
		<tr>
			<td class="iwq-label"><?php esc_html_e( 'Propuesta del cliente', 'imagina-woo-quotes' ); ?></td>
			<td class="iwq-value"><?php echo esc_html( html_entity_decode( wp_strip_all_tags( wc_price( $iwq_entry['offer'], $iwq_args ) ), ENT_QUOTES, 'UTF-8' ) ); ?></td>
		</tr>
	</table>
	<?php
endif;

iwq_get_template( 'emails/parts/message.php', array( 'order' => $order, 'entry' => $iwq_entry ) );
