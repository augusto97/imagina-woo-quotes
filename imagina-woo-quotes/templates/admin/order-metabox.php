<?php
/**
 * Panel del presupuesto en la pantalla del pedido.
 *
 * Los botones son `type="button"` a propósito: estamos dentro del formulario
 * del pedido, y un botón de envío aquí sería el que se activa al pulsar Intro
 * en cualquier casilla. Los maneja `assets/js/admin-order.js`.
 *
 * @package ImaginaWooQuotes
 *
 * @var WC_Order  $order Pedido.
 * @var IWQ_Quote $quote Presupuesto.
 */

defined( 'ABSPATH' ) || exit;

$iwq_expiry  = $quote->get_expiry_date();
$iwq_thread  = $quote->get_negotiation_thread();
$iwq_offer   = $quote->get_latest_counter_offer();
$iwq_status  = $order->get_status();
$iwq_open    = iwq_is_quote( $order );
$iwq_pending = 'iwq-pending' === $iwq_status;
$iwq_money   = array( 'currency' => $order->get_currency() );
$iwq_sendable = $quote->can_transition_to( 'iwq-pending' );
?>
<div class="iwq-order-panel">
	<input type="hidden" name="iwq_action" value="">

	<?php if ( $iwq_offer && $iwq_open ) : ?>
		<div class="iwq-order-panel__alert">
			<strong><?php esc_html_e( 'Contraoferta pendiente', 'imagina-woo-quotes' ); ?></strong>

			<p>
				<?php
				printf(
					/* translators: 1: importe propuesto, 2: importe del presupuesto. */
					esc_html__( 'El cliente propone %1$s frente a los %2$s del presupuesto.', 'imagina-woo-quotes' ),
					wp_kses_post( wc_price( $iwq_offer['offer'], $iwq_money ) ),
					wp_kses_post( wc_price( $order->get_total(), $iwq_money ) )
				);

				$iwq_equivalent = $quote->get_equivalent_discount( (float) $iwq_offer['offer'] );

				if ( $iwq_equivalent > 0 ) {
					echo ' ' . esc_html(
						sprintf(
							/* translators: %s: porcentaje. */
							__( 'Equivale a un descuento del %s %% en total.', 'imagina-woo-quotes' ),
							wc_format_localized_decimal( (string) $iwq_equivalent )
						)
					);
				}
				?>
			</p>

			<?php if ( ! empty( $iwq_offer['message'] ) ) : ?>
				<blockquote><?php echo esc_html( $iwq_offer['message'] ); ?></blockquote>
			<?php endif; ?>
		</div>
	<?php endif; ?>

	<?php if ( $iwq_thread ) : ?>
		<h3><?php esc_html_e( 'Conversación', 'imagina-woo-quotes' ); ?></h3>

		<ul class="iwq-order-panel__thread">
			<?php foreach ( $iwq_thread as $iwq_entry ) : ?>
				<li class="iwq-order-panel__entry iwq-order-panel__entry--<?php echo esc_attr( $iwq_entry['author'] ); ?>">
					<?php if ( ! empty( $iwq_entry['offer'] ) ) : ?>
						<strong><?php echo wp_kses_post( wc_price( $iwq_entry['offer'], $iwq_money ) ); ?></strong>
					<?php endif; ?>

					<?php if ( ! empty( $iwq_entry['message'] ) ) : ?>
						<p><?php echo nl2br( esc_html( $iwq_entry['message'] ) ); ?></p>
					<?php endif; ?>

					<span class="iwq-muted">
						<?php
						echo esc_html(
							sprintf(
								/* translators: 1: autor, 2: fecha. */
								__( '%1$s · %2$s', 'imagina-woo-quotes' ),
								'customer' === $iwq_entry['author']
									? __( 'Cliente', 'imagina-woo-quotes' )
									: __( 'Tienda', 'imagina-woo-quotes' ),
								wp_date( get_option( 'date_format' ) . ' ' . get_option( 'time_format' ), $iwq_entry['date'] )
							)
						);
						?>
					</span>
				</li>
			<?php endforeach; ?>
		</ul>
	<?php endif; ?>

	<?php if ( $iwq_sendable ) : ?>
		<p class="form-field">
			<label for="iwq_discount"><?php esc_html_e( 'Descuento para todo el presupuesto (%)', 'imagina-woo-quotes' ); ?></label>

			<input
				type="number"
				id="iwq_discount"
				name="iwq_discount"
				min="0"
				max="100"
				step="any"
				value="<?php echo esc_attr( $quote->get_discount() ? $quote->get_discount() : '' ); ?>"
				placeholder="0"
				class="widefat"
			>

			<span class="description"><?php esc_html_e( 'Sale como una línea aparte y se recalcula al guardar o enviar.', 'imagina-woo-quotes' ); ?></span>
		</p>
	<?php endif; ?>

	<?php if ( $iwq_open && 'iwq-accepted' !== $iwq_status ) : ?>
		<p class="form-field">
			<label for="iwq_expiry_date"><?php esc_html_e( 'Vence el', 'imagina-woo-quotes' ); ?></label>

			<input
				type="date"
				id="iwq_expiry_date"
				name="iwq_expiry_date"
				value="<?php echo esc_attr( $iwq_expiry ? wp_date( 'Y-m-d', $iwq_expiry ) : '' ); ?>"
				class="widefat"
			>

			<span class="description">
				<?php
				echo $iwq_expiry || ! iwq_option_enabled( 'auto_expire', true )
					? esc_html__( 'Déjalo vacío para que no venza.', 'imagina-woo-quotes' )
					: esc_html(
						sprintf(
							/* translators: %s: número de días. */
							__( 'Si lo dejas vacío, vencerá %s días después de enviarlo.', 'imagina-woo-quotes' ),
							number_format_i18n( max( 1, (int) iwq_get_option( 'expiry_days', 7 ) ) )
						)
					);
				?>
			</span>
		</p>
	<?php endif; ?>

	<?php if ( $iwq_sendable ) : ?>
		<p class="form-field">
			<label for="iwq_admin_message"><?php esc_html_e( 'Mensaje para el cliente (opcional)', 'imagina-woo-quotes' ); ?></label>

			<textarea id="iwq_admin_message" name="iwq_admin_message" rows="3" class="widefat"></textarea>
		</p>

		<div class="iwq-order-panel__buttons">
			<button type="button" class="button button-primary" data-iwq-action="send">
				<?php echo $iwq_pending ? esc_html__( 'Reenviar el presupuesto', 'imagina-woo-quotes' ) : esc_html__( 'Enviar el presupuesto', 'imagina-woo-quotes' ); ?>
			</button>

			<?php if ( $quote->is_open() ) : ?>
				<button type="button" class="button" data-iwq-action="message"><?php esc_html_e( 'Enviar solo el mensaje', 'imagina-woo-quotes' ); ?></button>
			<?php endif; ?>
		</div>

		<p class="iwq-order-panel__hint">
			<?php
			echo $iwq_pending
				? esc_html__( '¿Has cambiado precios o productos? Reenvíalo para que el cliente reciba la versión nueva.', 'imagina-woo-quotes' )
				: esc_html__( 'Revisa los precios en las líneas del pedido. Al enviarlo se guardan los cambios y el cliente lo recibe por correo.', 'imagina-woo-quotes' );
			?>
		</p>
	<?php endif; ?>

	<?php if ( $iwq_pending ) : ?>
		<h3><?php esc_html_e( '¿Te respondió por teléfono o por chat?', 'imagina-woo-quotes' ); ?></h3>

		<div class="iwq-order-panel__buttons">
			<button type="button" class="button" data-iwq-action="accept" data-iwq-confirm="<?php esc_attr_e( '¿Marcar el presupuesto como aceptado por el cliente?', 'imagina-woo-quotes' ); ?>"><?php esc_html_e( 'Lo acepta', 'imagina-woo-quotes' ); ?></button>
			<button type="button" class="button" data-iwq-action="reject" data-iwq-confirm="<?php esc_attr_e( '¿Marcar el presupuesto como rechazado por el cliente?', 'imagina-woo-quotes' ); ?>"><?php esc_html_e( 'Lo rechaza', 'imagina-woo-quotes' ); ?></button>
		</div>
	<?php endif; ?>

	<?php if ( $iwq_pending || 'iwq-accepted' === $iwq_status ) : ?>
		<p class="form-field">
			<label for="iwq_public_url"><?php $iwq_pending ? esc_html_e( 'Enlace para el cliente', 'imagina-woo-quotes' ) : esc_html_e( 'Enlace para que el cliente pague', 'imagina-woo-quotes' ); ?></label>

			<span class="iwq-order-panel__copy">
				<input type="text" id="iwq_public_url" value="<?php echo esc_url( $quote->get_public_url() ); ?>" readonly>
				<button type="button" class="button" data-iwq-copy="#iwq_public_url" data-iwq-copied="<?php esc_attr_e( 'Copiado', 'imagina-woo-quotes' ); ?>"><?php esc_html_e( 'Copiar', 'imagina-woo-quotes' ); ?></button>
			</span>

			<span class="description"><?php esc_html_e( 'Quien lo tenga puede ver el presupuesto y responderlo sin cuenta. Sirve para mandarlo por WhatsApp.', 'imagina-woo-quotes' ); ?></span>
		</p>
	<?php endif; ?>

	<?php if ( IWQ_PDF::is_enabled() ) : ?>
		<p class="form-field">
			<label for="iwq_pdf_template_id"><?php esc_html_e( 'Plantilla de PDF', 'imagina-woo-quotes' ); ?></label>

			<select id="iwq_pdf_template_id" name="iwq_pdf_template_id" class="widefat">
				<option value="0"><?php esc_html_e( '— La configurada por defecto —', 'imagina-woo-quotes' ); ?></option>

				<?php foreach ( IWQ_PDF_Template_CPT::get_choices() as $iwq_id => $iwq_title ) : ?>
					<option value="<?php echo esc_attr( $iwq_id ); ?>" <?php selected( (int) $order->get_meta( '_iwq_pdf_template_id' ), $iwq_id ); ?>>
						<?php echo esc_html( $iwq_title ); ?>
					</option>
				<?php endforeach; ?>
			</select>
		</p>

		<p>
			<a class="button" href="<?php echo esc_url( IWQ_PDF::get_download_url( $order ) ); ?>" target="_blank" rel="noopener">
				<?php esc_html_e( 'Ver el PDF', 'imagina-woo-quotes' ); ?>
			</a>
		</p>
	<?php endif; ?>

</div>
