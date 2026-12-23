<?php
/**
 * Desinstalación.
 *
 * Los ajustes y archivos solo se borran si la tienda lo pidió en Presupuestos
 * → General: desinstalar y volver a instalar es una forma habitual de
 * arreglar un problema, y no debe costar nada. Los pedidos no se tocan nunca.
 *
 * @package ImaginaWooQuotes
 */

defined( 'WP_UNINSTALL_PLUGIN' ) || exit;

global $wpdb;

foreach ( array( 'iwq_check_expiration', 'iwq_send_reminders', 'iwq_clean_files', 'iwq_clean_sessions' ) as $iwq_hook ) {
	wp_clear_scheduled_hook( $iwq_hook );
}

if ( 'yes' !== get_option( 'iwq_delete_data' ) ) {
	return;
}

// phpcs:disable WordPress.DB.DirectDatabaseQuery -- limpieza puntual, sin API que borre por prefijo.
$iwq_templates = $wpdb->get_col( "SELECT ID FROM {$wpdb->posts} WHERE post_type = 'iwq_pdf_template'" );

foreach ( $iwq_templates as $iwq_id ) {
	wp_delete_post( (int) $iwq_id, true );
}

$iwq_options = $wpdb->get_col( $wpdb->prepare( "SELECT option_name FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s OR option_name LIKE %s OR option_name LIKE %s", $wpdb->esc_like( 'iwq_' ) . '%', $wpdb->esc_like( 'woocommerce_iwq_' ) . '%', $wpdb->esc_like( '_transient_iwq_' ) . '%', $wpdb->esc_like( '_transient_timeout_iwq_' ) . '%' ) );
// phpcs:enable

foreach ( $iwq_options as $iwq_option ) {
	delete_option( $iwq_option );
}

delete_metadata( 'user', 0, '_iwq_quote_list', '', true );
delete_metadata( 'post', 0, '_iwq_request_count', '', true );
delete_metadata( 'post', 0, '_iwq_mode', '', true );

foreach ( wp_roles()->role_objects as $iwq_role ) {
	foreach ( array_keys( $iwq_role->capabilities ) as $iwq_cap ) {
		if ( false !== strpos( $iwq_cap, 'iwq_' ) ) {
			$iwq_role->remove_cap( $iwq_cap );
		}
	}
}

// Los adjuntos de los clientes y los PDF.
$iwq_dir = trailingslashit( wp_upload_dir()['basedir'] ) . 'imagina-quotes';

if ( is_dir( $iwq_dir ) ) {
	require_once ABSPATH . 'wp-admin/includes/file.php';

	if ( WP_Filesystem() ) {
		$GLOBALS['wp_filesystem']->delete( $iwq_dir, true );
	}
}
