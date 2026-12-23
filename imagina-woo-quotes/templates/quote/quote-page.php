<?php
/**
 * Página de la lista de presupuesto con el formulario de solicitud.
 *
 * @package ImaginaWooQuotes
 *
 * @var array  $items Líneas de la lista.
 * @var string $align Ancho pedido por el bloque o el shortcode, si lo hay.
 */

defined( 'ABSPATH' ) || exit;

$iwq_is_empty     = empty( $items );
$iwq_page_classes = array_merge( array( 'iwq', 'iwq-quote-page' ), IWQ_Design::get_page_classes( isset( $align ) ? $align : '' ) );
$iwq_list_title   = IWQ_Design::get( 'page_list_title' );
$iwq_show_form    = ! $iwq_is_empty || iwq_option_enabled( 'show_form_when_empty' );
$iwq_woo_style    = 'plugin' !== IWQ_Design::get( 'page_list_style' );
$iwq_button_class = $iwq_woo_style ? IWQ_Design::get_theme_button_class() : 'iwq-add-button';
?>
<div class="<?php echo esc_attr( implode( ' ', $iwq_page_classes ) ); ?>" data-iwq-state="<?php echo esc_attr( wp_json_encode( IWQ_Session::get_state() ) ); ?>">

	<?php
	// Los avisos de aceptar, rechazar o enlace caducado llegan aquí por la
	// URL del email. En un tema de bloques nadie los imprime en una página
	// normal, así que lo hacemos nosotros, igual que hace el carrito.
	if ( function_exists( 'wc_print_notices' ) ) {
		wc_print_notices();
	}
	?>

	<?php // Se imprime siempre: el front lo muestra al quitar el último producto. ?>
	<div class="iwq-empty"<?php echo $iwq_is_empty ? '' : ' hidden'; ?>>
		<p><?php esc_html_e( 'Todavía no has añadido ningún producto a tu presupuesto.', 'imagina-woo-quotes' ); ?></p>

		<a class="<?php echo esc_attr( $iwq_woo_style ? $iwq_button_class . ' wc-backward' : 'iwq-add-button' ); ?>" href="<?php echo esc_url( wc_get_page_permalink( 'shop' ) ); ?>">
			<?php esc_html_e( 'Ver el catálogo', 'imagina-woo-quotes' ); ?>
		</a>
	</div>

	<div class="iwq-quote-page__layout">

	<?php if ( ! $iwq_is_empty ) : ?>

		<div class="iwq-quote-page__list iwq-has-items">
			<h2 class="iwq-quote-page__title"><?php echo esc_html( $iwq_list_title ? $iwq_list_title : __( 'Productos en tu solicitud', 'imagina-woo-quotes' ) ); ?></h2>

			<?php if ( $iwq_woo_style ) : ?>

				<?php iwq_get_template( 'quote/quote-table.php', array( 'items' => $items ) ); ?>

			<?php else : ?>

				<?php iwq_get_template( 'quote/drawer-content.php', array( 'items' => $items ) ); ?>

				<?php $iwq_total = IWQ_Session::get_total_html(); ?>
				<p class="iwq-list__total iwq-cart-total"<?php echo '' === $iwq_total ? ' hidden' : ''; ?>>
					<span><?php esc_html_e( 'Total', 'imagina-woo-quotes' ); ?></span>
					<strong class="iwq-cart-total__value"><?php echo wp_kses_post( $iwq_total ); ?></strong>
				</p>

				<p class="iwq-quote-page__tools">
					<button type="button" class="iwq-clear-list iwq-link-button">
						<?php esc_html_e( 'Vaciar la lista', 'imagina-woo-quotes' ); ?>
					</button>
				</p>

			<?php endif; ?>
		</div>

	<?php endif; ?>

	<?php if ( $iwq_show_form ) : ?>

		<div class="iwq-quote-page__form<?php echo iwq_option_enabled( 'show_form_when_empty' ) ? '' : ' iwq-has-items'; ?>">
			<h2><?php echo esc_html( iwq_get_option( 'form_title', __( 'Cuéntanos qué necesitas', 'imagina-woo-quotes' ) ) ); ?></h2>

			<form class="iwq-request-form" method="post" enctype="multipart/form-data" novalidate>
				<?php
				echo IWQ_Form::render(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- IWQ_Form escapa su salida.
				echo IWQ_Recaptcha::render(); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- salida escapada en la clase.
				?>

				<?php
				// Las instalaciones anteriores guardaron «%s» como marcador del
				// enlace; equivale a [privacy_policy].
				$iwq_privacy = str_replace( '%s', '[privacy_policy]', (string) iwq_get_option( 'form_privacy_text' ) );

				if ( $iwq_privacy && function_exists( 'wc_replace_policy_page_link_placeholders' ) ) :
					?>
					<p class="iwq-field__description iwq-privacy">
						<?php echo wp_kses_post( wc_replace_policy_page_link_placeholders( $iwq_privacy ) ); ?>
					</p>
				<?php endif; ?>

				<button type="submit" class="<?php echo esc_attr( $iwq_woo_style ? IWQ_Design::get_theme_button_class( true ) . ' wc-forward iwq-submit' : 'iwq-add-button iwq-submit' ); ?>">
					<span class="iwq-add-button__spinner" aria-hidden="true"></span>
					<span class="iwq-add-button__label">
						<?php echo esc_html( iwq_get_option( 'submit_label', __( 'Enviar solicitud', 'imagina-woo-quotes' ) ) ); ?>
					</span>
				</button>
			</form>
		</div>

	<?php endif; ?>

	</div>

</div>
