<?php
/**
 * Ayudas de la tienda de pruebas: guarda los correos en vez de enviarlos y
 * corta las llamadas a Internet para que las pruebas no dependan de la red.
 */

add_filter(
	'pre_wp_mail',
	static function ( $sent, $mail ) {
		$row = array(
			'to'          => implode( ',', (array) $mail['to'] ),
			'subject'     => html_entity_decode( wp_specialchars_decode( $mail['subject'], ENT_QUOTES ), ENT_QUOTES, 'UTF-8' ),
			'message'     => $mail['message'],
			'attachments' => array_map( 'basename', (array) $mail['attachments'] ),
		);
		file_put_contents( WP_CONTENT_DIR . '/mail.jsonl', wp_json_encode( $row ) . "\n", FILE_APPEND | LOCK_EX );

		return true;
	},
	10,
	2
);

add_filter(
	'pre_http_request',
	static function ( $response, $args, $url ) {
		$host = wp_parse_url( $url, PHP_URL_HOST );

		return in_array( $host, array( '127.0.0.1', 'localhost' ), true ) ? $response : new WP_Error( 'iwq_offline', 'Sin red en las pruebas.' );
	},
	10,
	3
);

// Modo seguro para una sola visita: con esta cookie no se engancha el arranque
// completo, igual que en una copia cuya licencia no está activa.
add_action(
	'plugins_loaded',
	static function () {
		if ( isset( $_COOKIE['iwq_sin_licencia'] ) ) {
			remove_action( 'plugins_loaded', array( 'IWQ', 'start' ), 20 );
		}
	},
	1
);
