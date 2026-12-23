<?php
/**
 * El presupuesto tal como lo ve el cliente desde los enlaces de los correos y
 * del PDF, tenga cuenta o no: consultarlo, o confirmar que lo acepta o lo
 * rechaza. Hasta que no envía la confirmación, el presupuesto no cambia.
 *
 * Se puede sobreescribir copiándolo a
 * `tu-tema/imagina-woo-quotes/quote/respond.php`.
 *
 * @package ImaginaWooQuotes
 *
 * @var IWQ_Quote $quote  Presupuesto.
 * @var WC_Order  $order  Pedido.
 * @var string    $action `view`, `accept` o `reject`.
 */

defined( 'ABSPATH' ) || exit;

$iwq_button = IWQ_Design::get_theme_button_class( true );
$iwq_priced = $quote->prices_visible();
$iwq_titles = array(
	/* translators: %s: número de presupuesto. */
	'view'   => sprintf( __( 'Presupuesto %s', 'imagina-woo-quotes' ), $order->get_order_number() ),
	'accept' => __( '¿Aceptas este presupuesto?', 'imagina-woo-quotes' ),
	'reject' => __( '¿Quieres rechazar este presupuesto?', 'imagina-woo-quotes' ),
);

if ( function_exists( 'wc_print_notices' ) ) {
	wc_print_notices();
}
?>
<section class="iwq iwq-respond woocommerce">
	<h2><?php echo esc_html( $iwq_titles[ $action ] ); ?></h2>

	<p>
		<?php
		if ( 'view' === $action ) {
			echo esc_html(
				sprintf(
					/* translators: 1: fecha de la solicitud, 2: estado. */
					__( 'Solicitado el %1$s. Estado: %2$s.', 'imagina-woo-quotes' ),
					wc_format_datetime( $quote->get_request_date() ),
					iwq_get_status_label( $order->get_status() )
				)
			);
		} else {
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
						$quote->get_formatted_expiry_date()
					)
				);
			}
		}
		?>
	</p>

	<table class="shop_table iwq-respond__items">
		<thead>
			<tr>
				<th scope="col"><?php esc_html_e( 'Producto', 'imagina-woo-quotes' ); ?></th>
				<?php if ( $iwq_priced ) : ?>
					<th scope="col"><?php esc_html_e( 'Total', 'imagina-woo-quotes' ); ?></th>
				<?php endif; ?>
			</tr>
		</thead>
		<tbody>
			<?php foreach ( $order->get_items() as $iwq_item ) : ?>
				<tr>
					<td><?php echo esc_html( $iwq_item->get_name() ); ?> <strong>&times;&nbsp;<?php echo esc_html( $iwq_item->get_quantity() ); ?></strong></td>
					<?php if ( $iwq_priced ) : ?>
						<td><?php echo wp_kses_post( wc_price( $quote->get_item_line_total( $iwq_item ), array( 'currency' => $order->get_currency() ) ) ); ?></td>
					<?php endif; ?>
				</tr>
			<?php endforeach; ?>
		</tbody>
		<?php if ( $iwq_priced ) : ?>
			<tfoot>
				<?php
				foreach ( $order->get_order_item_totals() as $iwq_key => $iwq_total ) :
					if ( 'payment_method' === $iwq_key ) {
						continue;
					}
					?>
					<tr>
						<th scope="row"><?php echo esc_html( rtrim( $iwq_total['label'], ':' ) ); ?></th>
						<td><?php echo wp_kses_post( $iwq_total['value'] ); ?></td>
					</tr>
				<?php endforeach; ?>
			</tfoot>
		<?php endif; ?>
	</table>

	<?php if ( 'view' === $action ) : ?>

		<?php if ( ! $iwq_priced ) : ?>
			<p><?php esc_html_e( 'Estamos preparando los precios. Te avisaremos por correo cuando esté listo.', 'imagina-woo-quotes' ); ?></p>
		<?php elseif ( $quote->is_estimate() ) : ?>
			<p><?php esc_html_e( 'Precios de catálogo, orientativos. Te confirmaremos el presupuesto definitivo por correo.', 'imagina-woo-quotes' ); ?></p>
		<?php elseif ( iwq_is_quote( $order ) && $order->needs_payment() ) : ?>
			<p><a class="<?php echo esc_attr( $iwq_button ); ?>" href="<?php echo esc_url( $order->get_checkout_payment_url() ); ?>"><?php esc_html_e( 'Pagar', 'imagina-woo-quotes' ); ?></a></p>
		<?php endif; ?>

		<?php
		iwq_get_template(
			'myaccount/quote-actions.php',
			array(
				'order'     => $order,
				'quote'     => $quote,
				'is_public' => true,
			)
		);
		?>

	<?php else : ?>

		<form method="post" action="<?php echo esc_url( 'accept' === $action ? $quote->get_accept_url() : $quote->get_reject_url() ); ?>">
			<input type="hidden" name="iwq_confirm" value="1">

			<?php if ( 'reject' === $action ) : ?>
				<div class="iwq-field">
					<label class="iwq-field__label" for="iwq-reason"><?php esc_html_e( '¿Por qué lo rechazas? (opcional)', 'imagina-woo-quotes' ); ?></label>
					<textarea class="iwq-field__control" id="iwq-reason" name="iwq_reason" rows="3" maxlength="1000"></textarea>
				</div>
			<?php elseif ( iwq_option_enabled( 'redirect_to_payment', true ) ) : ?>
				<p><?php esc_html_e( 'Al aceptarlo pasarás a la página de pago.', 'imagina-woo-quotes' ); ?></p>
			<?php endif; ?>

			<div class="iwq-respond__actions">
				<button type="submit" class="<?php echo esc_attr( $iwq_button ); ?>">
					<?php echo 'accept' === $action ? esc_html__( 'Aceptar el presupuesto', 'imagina-woo-quotes' ) : esc_html__( 'Rechazar el presupuesto', 'imagina-woo-quotes' ); ?>
				</button>

				<a href="<?php echo esc_url( $quote->get_public_url() ); ?>"><?php esc_html_e( 'Ver el presupuesto completo', 'imagina-woo-quotes' ); ?></a>
			</div>
		</form>

	<?php endif; ?>
</section>
