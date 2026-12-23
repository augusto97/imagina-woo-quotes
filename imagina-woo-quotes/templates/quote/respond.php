<?php
/**
 * Confirmación de la respuesta del cliente: aceptar o rechazar.
 *
 * Es lo que se abre desde los botones del email y del PDF. Hasta que el
 * cliente no envía este formulario, el presupuesto no cambia.
 *
 * Se puede sobreescribir copiándolo a
 * `tu-tema/imagina-woo-quotes/quote/respond.php`.
 *
 * @package ImaginaWooQuotes
 *
 * @var IWQ_Quote $quote  Presupuesto.
 * @var WC_Order  $order  Pedido.
 * @var string    $action `accept` o `reject`.
 */

defined( 'ABSPATH' ) || exit;

$iwq_accept = 'accept' === $action;
$iwq_button = IWQ_Design::get_theme_button_class( true );
?>
<section class="iwq iwq-respond woocommerce">
	<h2><?php echo $iwq_accept ? esc_html__( '¿Aceptas este presupuesto?', 'imagina-woo-quotes' ) : esc_html__( '¿Quieres rechazar este presupuesto?', 'imagina-woo-quotes' ); ?></h2>

	<p>
		<?php
		echo esc_html(
			sprintf(
				/* translators: 1: número de presupuesto, 2: nombre de la tienda. */
				__( 'Presupuesto %1$s de %2$s.', 'imagina-woo-quotes' ),
				$order->get_order_number(),
				get_bloginfo( 'name' )
			)
		);

		if ( $quote->get_expiry_date() ) {
			echo ' ' . esc_html(
				sprintf(
					/* translators: %s: fecha de vencimiento. */
					__( 'Válido hasta el %s.', 'imagina-woo-quotes' ),
					date_i18n( get_option( 'date_format' ), $quote->get_expiry_date() )
				)
			);
		}
		?>
	</p>

	<table class="shop_table iwq-respond__items">
		<thead>
			<tr>
				<th scope="col"><?php esc_html_e( 'Producto', 'imagina-woo-quotes' ); ?></th>
				<th scope="col"><?php esc_html_e( 'Total', 'imagina-woo-quotes' ); ?></th>
			</tr>
		</thead>
		<tbody>
			<?php foreach ( $order->get_items() as $iwq_item ) : ?>
				<tr>
					<td><?php echo esc_html( $iwq_item->get_name() ); ?> <strong>&times;&nbsp;<?php echo esc_html( $iwq_item->get_quantity() ); ?></strong></td>
					<td><?php echo wp_kses_post( wc_price( $quote->get_item_line_total( $iwq_item ), array( 'currency' => $order->get_currency() ) ) ); ?></td>
				</tr>
			<?php endforeach; ?>
		</tbody>
		<tfoot>
			<tr>
				<th scope="row"><?php esc_html_e( 'Total', 'imagina-woo-quotes' ); ?></th>
				<td><strong><?php echo wp_kses_post( $order->get_formatted_order_total() ); ?></strong></td>
			</tr>
		</tfoot>
	</table>

	<form method="post" action="<?php echo esc_url( $iwq_accept ? $quote->get_accept_url() : $quote->get_reject_url() ); ?>">
		<input type="hidden" name="iwq_confirm" value="1">

		<?php if ( ! $iwq_accept ) : ?>
			<div class="iwq-field">
				<label class="iwq-field__label" for="iwq-reason"><?php esc_html_e( '¿Por qué lo rechazas? (opcional)', 'imagina-woo-quotes' ); ?></label>
				<textarea class="iwq-field__control" id="iwq-reason" name="iwq_reason" rows="3" maxlength="1000"></textarea>
			</div>
		<?php elseif ( iwq_option_enabled( 'redirect_to_payment', true ) ) : ?>
			<p><?php esc_html_e( 'Al aceptarlo pasarás a la página de pago.', 'imagina-woo-quotes' ); ?></p>
		<?php endif; ?>

		<div class="iwq-respond__actions">
			<button type="submit" class="<?php echo esc_attr( $iwq_button ); ?>">
				<?php echo $iwq_accept ? esc_html__( 'Aceptar el presupuesto', 'imagina-woo-quotes' ) : esc_html__( 'Rechazar el presupuesto', 'imagina-woo-quotes' ); ?>
			</button>

			<a href="<?php echo esc_url( $iwq_accept ? $quote->get_reject_url() : $quote->get_accept_url() ); ?>">
				<?php echo $iwq_accept ? esc_html__( 'Prefiero rechazarlo', 'imagina-woo-quotes' ) : esc_html__( 'Prefiero aceptarlo', 'imagina-woo-quotes' ); ?>
			</a>
		</div>
	</form>
</section>
