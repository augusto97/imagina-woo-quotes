<?php
/**
 * Comprueba que «cotización» cubre todos los textos del plugin.
 *
 * Uso: php tests/wording.php
 *
 * Compara `languages/cotizacion.php` con la plantilla de traducción: no puede
 * faltar ningún texto que diga «presupuesto», ni sobrar entradas de textos que
 * ya no existen, y cada uno conserva sus marcadores.
 */

define( 'ABSPATH', __DIR__ );

$root = dirname( __DIR__ ) . '/imagina-woo-quotes/languages/';
$map  = require $root . 'cotizacion.php';
$pot  = file_get_contents( $root . 'imagina-woo-quotes.pot' );
$text = array();

$read = static function ( $entry, $key ) {
	if ( ! preg_match( '/^' . $key . ' ((?:".*"\n?)+)/m', $entry . "\n", $found ) ) {
		return null;
	}

	preg_match_all( '/"((?:[^"\\\\]|\\\\.)*)"/', $found[1], $parts );

	return stripcslashes( implode( '', $parts[1] ) );
};

foreach ( array_slice( explode( "\n\n", $pot ), 1 ) as $entry ) {
	$context = $read( $entry, 'msgctxt' );

	foreach ( array( 'msgid', 'msgid_plural' ) as $key ) {
		$value = $read( $entry, $key );

		if ( null !== $value ) {
			$text[] = ( null === $context ? '' : $context . "\4" ) . $value;
		}
	}
}

$errors = array();
$marks  = static function ( $value ) {
	preg_match_all( '/%(?:\d\$)?[sd%]|\{\w+\}|\[\w+\]|<[^>]+>/', $value, $found );
	sort( $found[0] );

	return $found[0];
};

foreach ( $text as $value ) {
	if ( false !== stripos( $value, 'presupuest' ) && ! isset( $map[ $value ] ) && 0 !== strpos( $value, "palabra del plugin\4" ) ) {
		$errors[] = "Falta: $value";
	}
}

foreach ( $map as $original => $word ) {
	$plain = false === strpos( $original, "\4" ) ? $original : substr( strstr( $original, "\4" ), 1 );

	if ( ! in_array( $original, $text, true ) && 'presupuesto-{order_number}' !== $original ) {
		$errors[] = "Sobra: $original";
	}

	if ( $marks( $plain ) !== $marks( $word ) ) {
		$errors[] = "Marcadores distintos: $original";
	}

	if ( false !== stripos( $word, 'presupuest' ) ) {
		$errors[] = "Sigue diciendo «presupuesto»: $word";
	}
}

echo $errors ? implode( "\n", $errors ) . "\n" : count( $map ) . " textos, todos cubiertos.\n";
exit( $errors ? 1 : 0 );
