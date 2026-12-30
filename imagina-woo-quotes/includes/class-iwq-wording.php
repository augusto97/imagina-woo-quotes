<?php
/**
 * La palabra con la que la tienda nombra sus ofertas: «presupuesto» o
 * «cotización».
 *
 * No es una traducción por país porque muchas tiendas de América usan
 * WordPress en español de España. Es un ajuste, y se aplica sobre los textos
 * del plugin al pintarlos: vale para la tienda, los correos, el PDF, los
 * estados del pedido y el panel, y cambiarlo no toca ningún dato guardado.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Wording
 */
class IWQ_Wording {

	const OPTION = 'quote_word';

	/**
	 * Países donde se dice «cotización». En Argentina, Uruguay, Paraguay,
	 * Venezuela y España lo habitual es «presupuesto».
	 *
	 * @var string[]
	 */
	private static $countries = array( 'BO', 'CL', 'CO', 'CR', 'DO', 'EC', 'GT', 'HN', 'MX', 'NI', 'PA', 'PE', 'PR', 'SV' );

	/**
	 * Textos del plugin y cómo quedan con «cotización».
	 *
	 * @var array<string,string>|null
	 */
	private static $map = null;

	/**
	 * Engancha los filtros. Se puede llamar más de una vez.
	 *
	 * @return void
	 */
	public static function register() {
		add_filter( 'gettext_imagina-woo-quotes', array( __CLASS__, 'filter_text' ), 10, 2 );
		add_filter( 'gettext_with_context_imagina-woo-quotes', array( __CLASS__, 'filter_text_with_context' ), 10, 3 );
		add_filter( 'ngettext_imagina-woo-quotes', array( __CLASS__, 'filter_plural' ), 10, 4 );
		add_filter( 'pre_load_script_translations', array( __CLASS__, 'filter_script' ), 10, 4 );
		add_filter( 'woocommerce_get_endpoint_url', array( __CLASS__, 'filter_endpoint_url' ), 10, 2 );
		add_action( 'update_option_iwq_' . self::OPTION, array( __CLASS__, 'on_change' ), 10, 0 );
		add_action( 'add_option_iwq_' . self::OPTION, array( __CLASS__, 'on_change' ), 10, 0 );
	}

	/**
	 * Palabra elegida.
	 *
	 * @return string `presupuesto` o `cotizacion`.
	 */
	public static function get() {
		return 'cotizacion' === get_option( 'iwq_' . self::OPTION ) ? 'cotizacion' : 'presupuesto';
	}

	/**
	 * Palabra que conviene a una instalación nueva, por el país de la tienda
	 * o el idioma del sitio.
	 *
	 * @return string
	 */
	public static function guess() {
		$locale  = get_locale();
		$country = 0 === strpos( $locale, 'es_' ) ? substr( $locale, 3, 2 ) : '';
		$store   = substr( (string) get_option( 'woocommerce_default_country', '' ), 0, 2 );

		return in_array( $store, self::$countries, true ) || in_array( $country, self::$countries, true ) ? 'cotizacion' : 'presupuesto';
	}

	/**
	 * Textos que cambian con la palabra.
	 *
	 * @return array<string,string>
	 */
	public static function get_map() {
		if ( null === self::$map ) {
			self::$map = (array) require IWQ_DIR . 'languages/cotizacion.php';
		}

		return self::$map;
	}

	/**
	 * Adapta un texto guardado en la base de datos.
	 *
	 * Al instalar o al guardar los ajustes se almacenan los textos por
	 * defecto. Si el texto guardado es uno de ellos, se devuelve con la
	 * palabra elegida; si la tienda lo escribió a su manera, no se toca.
	 *
	 * @param mixed $value Valor guardado.
	 * @return mixed
	 */
	public static function adapt( $value ) {
		$target = self::get();

		// Se lee en cada opción de cada página: descartar primero lo barato.
		if ( ! is_string( $value ) || false === stripos( $value, 'cotizacion' === $target ? 'presupuesto' : 'cotizaci' ) ) {
			return $value;
		}

		$map = self::get_map();

		if ( 'cotizacion' === $target ) {
			return isset( $map[ $value ] ) ? $map[ $value ] : $value;
		}

		$original = array_search( $value, $map, true );

		return false === $original || false !== strpos( $original, "\4" ) ? $value : $original;
	}

	/**
	 * Cambia un texto del plugin.
	 *
	 * Solo si nadie lo ha traducido: con el plugin en otro idioma, manda la
	 * traducción.
	 *
	 * @param string $translation Texto traducido.
	 * @param string $text        Texto original.
	 * @return string
	 */
	public static function filter_text( $translation, $text ) {
		return $translation === $text ? self::swap( $text, $translation ) : $translation;
	}

	/**
	 * Cambia un texto con contexto.
	 *
	 * @param string $translation Texto traducido.
	 * @param string $text        Texto original.
	 * @param string $context     Contexto.
	 * @return string
	 */
	public static function filter_text_with_context( $translation, $text, $context ) {
		return $translation === $text ? self::swap( $context . "\4" . $text, $translation ) : $translation;
	}

	/**
	 * Cambia un texto con singular y plural.
	 *
	 * @param string $translation Texto traducido.
	 * @param string $single      Singular original.
	 * @param string $plural      Plural original.
	 * @param int    $number      Cantidad.
	 * @return string
	 */
	public static function filter_plural( $translation, $single, $plural, $number ) {
		unset( $number );

		return $translation === $single || $translation === $plural ? self::swap( $translation, $translation ) : $translation;
	}

	/**
	 * Da a los scripts del editor y del checkout los mismos textos.
	 *
	 * @param string|false|null $translations JSON de traducciones.
	 * @param string|false      $file         Archivo que se iba a cargar, o false si no hay ninguno.
	 * @param string            $handle       Script.
	 * @param string            $domain       Dominio de texto.
	 * @return string|false|null
	 */
	public static function filter_script( $translations, $file, $handle, $domain ) {
		if ( null !== $translations || $file || 'imagina-woo-quotes' !== $domain || 'cotizacion' !== self::get() ) {
			return $translations;
		}

		$messages = array( '' => array( 'domain' => $domain ) );

		foreach ( self::get_map() as $text => $word ) {
			$messages[ $text ] = array( $word );
		}

		return wp_json_encode( array( 'locale_data' => array( 'messages' => $messages ) ) );
	}

	/**
	 * Dirección de «Mis cotizaciones» en Mi cuenta.
	 *
	 * Las dos rutas funcionan siempre, así que los enlaces ya enviados siguen
	 * sirviendo aunque se cambie la palabra.
	 *
	 * @param string $url      Dirección.
	 * @param string $endpoint Sección.
	 * @return string
	 */
	public static function filter_endpoint_url( $url, $endpoint ) {
		if ( IWQ_My_Account::ENDPOINT !== $endpoint || 'cotizacion' !== self::get() ) {
			return $url;
		}

		return preg_replace( '#/' . IWQ_My_Account::ENDPOINT . '(?=/|\?|$)#', '/' . IWQ_My_Account::ENDPOINT_ALT, $url );
	}

	/**
	 * Al cambiar la palabra, actualiza lo que WordPress guarda aparte: el
	 * título de la página de solicitud y los textos de las plantillas de PDF.
	 * La dirección de la página se conserva para no romper enlaces.
	 *
	 * @return void
	 */
	public static function on_change() {
		$page = get_post( (int) get_option( 'iwq_quote_page_id' ) );

		if ( $page && 'page' === $page->post_type && self::adapt( $page->post_title ) !== $page->post_title ) {
			wp_update_post( array( 'ID' => $page->ID, 'post_title' => self::adapt( $page->post_title ) ) );
		}

		$templates = get_posts( array( 'post_type' => IWQ_PDF_Template_CPT::POST_TYPE, 'post_status' => 'any', 'posts_per_page' => 100 ) );

		foreach ( $templates as $template ) {
			$title   = self::adapt( $template->post_title );
			$content = preg_replace_callback(
				'/>([^<>]+)</',
				static function ( $found ) {
					return '>' . self::adapt( $found[1] ) . '<';
				},
				$template->post_content
			);

			if ( $title !== $template->post_title || $content !== $template->post_content ) {
				wp_update_post( wp_slash( array( 'ID' => $template->ID, 'post_title' => $title, 'post_content' => $content ) ) );
			}
		}
	}

	/**
	 * Busca un texto en el mapa.
	 *
	 * @param string $key     Clave: el texto, o contexto y texto.
	 * @param string $default Valor si no cambia.
	 * @return string
	 */
	private static function swap( $key, $default ) {
		if ( 'cotizacion' !== self::get() ) {
			return $default;
		}

		$map = self::get_map();

		return isset( $map[ $key ] ) ? $map[ $key ] : $default;
	}
}
