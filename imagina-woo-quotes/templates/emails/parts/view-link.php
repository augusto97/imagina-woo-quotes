<?php
/**
 * Enlace a la página del presupuesto, donde el cliente lo ve y responde sin
 * necesidad de tener cuenta.
 *
 * @package ImaginaWooQuotes
 *
 * @var IWQ_Quote $quote Presupuesto.
 */

defined( 'ABSPATH' ) || exit;

$iwq_link = '<a href="' . esc_url( $quote->get_public_url() ) . '">' . esc_html__( 'la página de tu presupuesto', 'imagina-woo-quotes' ) . '</a>';
?>
<p class="iwq-muted">
	<?php
	printf(
		iwq_option_enabled( 'allow_counter_offers', true )
			/* translators: %s: enlace a la página del presupuesto. */
			? esc_html__( '¿Tienes dudas o quieres proponer otro precio? Escríbenos desde %s.', 'imagina-woo-quotes' )
			/* translators: %s: enlace a la página del presupuesto. */
			: esc_html__( 'También puedes verlo en %s.', 'imagina-woo-quotes' ),
		$iwq_link // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- escapado arriba.
	);
	?>
</p>
