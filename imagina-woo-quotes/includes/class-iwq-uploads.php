<?php
/**
 * Gestión de los archivos que los clientes adjuntan al formulario.
 *
 * Los archivos se guardan fuera del alcance directo del navegador y solo se
 * sirven a través de un endpoint que comprueba permisos: un adjunto de un
 * presupuesto puede contener planos, presupuestos de la competencia o datos
 * personales, y no debe quedar accesible por URL adivinable.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Uploads
 */
class IWQ_Uploads {

	/**
	 * Extensiones admitidas por defecto.
	 *
	 * Deliberadamente conservador: documentos e imágenes, nada ejecutable.
	 *
	 * @var string[]
	 */
	private static $default_extensions = array(
		'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg',
		'pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv',
		'txt', 'zip', 'dwg', 'dxf',
	);

	/**
	 * Tipos que WordPress no reconoce y aquí hacen falta: planos y vectores.
	 *
	 * @var array<string,string>
	 */
	private static $extra_types = array(
		'dwg' => 'image/vnd.dwg',
		'dxf' => 'image/vnd.dxf',
		'svg' => 'image/svg+xml',
	);

	/**
	 * Constructor.
	 */
	public function __construct() {
		add_action( 'template_redirect', array( __CLASS__, 'maybe_serve_file' ) );
		add_action( 'woocommerce_before_delete_order', array( __CLASS__, 'delete_order_files' ), 10, 2 );
	}

	/**
	 * Directorio base donde se guardan los adjuntos.
	 *
	 * @return string
	 */
	public static function get_base_dir() {
		$uploads = wp_upload_dir();

		/**
		 * Filtra el directorio donde se guardan los adjuntos del formulario.
		 *
		 * @param string $dir Ruta absoluta.
		 */
		return apply_filters( 'iwq_uploads_dir', trailingslashit( $uploads['basedir'] ) . 'imagina-quotes' );
	}

	/**
	 * Tamaño máximo admitido para un campo, en bytes.
	 *
	 * @param array $field Definición del campo.
	 * @return int
	 */
	public static function get_max_size( $field = array() ) {
		$max = ! empty( $field['max_size'] ) ? (int) $field['max_size'] * MB_IN_BYTES : 0;

		if ( ! $max ) {
			$max = (int) iwq_get_option( 'upload_max_size', 5 ) * MB_IN_BYTES;
		}

		// Nunca prometemos más de lo que el servidor acepta.
		return min( $max, wp_max_upload_size() );
	}

	/**
	 * Extensiones admitidas para un campo.
	 *
	 * @param array $field Definición del campo.
	 * @return string[]
	 */
	public static function get_allowed_extensions( $field = array() ) {
		$extensions = ! empty( $field['extensions'] )
			? array_map( 'trim', explode( ',', $field['extensions'] ) )
			: self::$default_extensions;

		$extensions = array_filter( array_map( 'strtolower', $extensions ) );

		/**
		 * Filtra las extensiones admitidas en los adjuntos.
		 *
		 * @param string[] $extensions Extensiones sin punto.
		 * @param array    $field      Definición del campo.
		 */
		return apply_filters( 'iwq_allowed_extensions', $extensions, $field );
	}

	/**
	 * Valor del atributo `accept` del input.
	 *
	 * @param array $field Definición del campo.
	 * @return string
	 */
	public static function get_accept_attribute( $field = array() ) {
		$extensions = self::get_allowed_extensions( $field );

		return implode(
			',',
			array_map(
				static function ( $ext ) {
					return '.' . $ext;
				},
				$extensions
			)
		);
	}

	/**
	 * Comprueba un archivo subido, sin guardarlo todavía.
	 *
	 * @param array $file  Entrada de `$_FILES`.
	 * @param array $field Definición del campo.
	 * @return array{name:string,extension:string,type:string}|WP_Error
	 */
	public static function check( $file, $field ) {
		if ( in_array( $file['error'], array( UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE ), true ) ) {
			$file['size'] = PHP_INT_MAX;
		} elseif ( UPLOAD_ERR_OK !== $file['error'] ) {
			return new WP_Error( 'iwq_upload_error', __( 'No se pudo subir el archivo. Inténtalo de nuevo.', 'imagina-woo-quotes' ) );
		}

		$max_size = self::get_max_size( $field );

		if ( $file['size'] > $max_size ) {
			return new WP_Error(
				'iwq_upload_too_big',
				sprintf(
					/* translators: %s: tamaño máximo legible. */
					__( 'El archivo supera el tamaño máximo de %s.', 'imagina-woo-quotes' ),
					size_format( $max_size )
				)
			);
		}

		$name      = sanitize_file_name( $file['name'] );
		$extension = strtolower( pathinfo( $name, PATHINFO_EXTENSION ) );
		$allowed   = self::get_allowed_extensions( $field );

		if ( ! in_array( $extension, $allowed, true ) ) {
			return new WP_Error(
				'iwq_upload_bad_type',
				sprintf(
					/* translators: %s: lista de extensiones admitidas. */
					__( 'Tipo de archivo no admitido. Se aceptan: %s.', 'imagina-woo-quotes' ),
					implode( ', ', $allowed )
				)
			);
		}

		// Comprobamos el tipo real del contenido, no solo la extensión: un
		// `.jpg` puede contener cualquier cosa.
		if ( isset( self::$extra_types[ $extension ] ) ) {
			$type = self::matches_signature( $file['tmp_name'], $extension ) ? self::$extra_types[ $extension ] : '';
		} else {
			$check = wp_check_filetype_and_ext( $file['tmp_name'], $name );
			$type  = empty( $check['ext'] ) ? '' : (string) $check['type'];
		}

		if ( '' === $type ) {
			return new WP_Error( 'iwq_upload_bad_content', __( 'El contenido del archivo no coincide con su extensión.', 'imagina-woo-quotes' ) );
		}

		return array(
			'name'      => $name,
			'extension' => $extension,
			'type'      => $type,
		);
	}

	/**
	 * Reconoce por su contenido los tipos que WordPress no conoce.
	 *
	 * @param string $path      Archivo temporal.
	 * @param string $extension Extensión declarada.
	 * @return bool
	 */
	private static function matches_signature( $path, $extension ) {
		$head = (string) file_get_contents( $path, false, null, 0, 4096 ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents

		switch ( $extension ) {
			case 'dwg':
				// Todas las versiones empiezan por AC y su número: AC1015, AC1032…
				return 1 === preg_match( '/^AC\d\.?\d+/', $head );

			case 'dxf':
				return 0 === strpos( $head, 'AutoCAD Binary DXF' ) || 1 === preg_match( '/^\s*(999\s.*?)?0\s+SECTION\s/s', $head );

			case 'svg':
				return false !== stripos( $head, '<svg' );
		}

		return false;
	}

	/**
	 * Guarda un archivo ya comprobado.
	 *
	 * Va aparte de la comprobación para no dejar en el servidor adjuntos de
	 * formularios que al final no se enviaron por un error en otro campo.
	 *
	 * @param array $file    Entrada de `$_FILES`.
	 * @param array $checked Resultado de `check()`.
	 * @return array|WP_Error Datos del archivo guardado, o error.
	 */
	public static function store( $file, $checked ) {
		$dir = trailingslashit( self::get_base_dir() ) . gmdate( 'Y/m' );

		if ( ! wp_mkdir_p( $dir ) ) {
			return new WP_Error( 'iwq_upload_dir', __( 'No se pudo preparar el destino del archivo.', 'imagina-woo-quotes' ) );
		}

		// Nombre impredecible: aunque alguien adivine el directorio, no puede
		// enumerar los archivos de otros clientes.
		$stored_name = wp_generate_password( 24, false, false ) . '.' . $checked['extension'];
		$destination = trailingslashit( $dir ) . $stored_name;

		if ( ! move_uploaded_file( $file['tmp_name'], $destination ) ) {
			return new WP_Error( 'iwq_upload_move', __( 'No se pudo guardar el archivo.', 'imagina-woo-quotes' ) );
		}

		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_chmod
		@chmod( $destination, 0644 );

		return array(
			'name'     => $checked['name'],
			'file'     => gmdate( 'Y/m' ) . '/' . $stored_name,
			'size'     => (int) $file['size'],
			'type'     => $checked['type'],
			'uploaded' => time(),
		);
	}

	/**
	 * Borra del servidor los adjuntos de unos datos de formulario.
	 *
	 * @param array $form_data Datos del formulario.
	 * @return void
	 */
	public static function delete_files( $form_data ) {
		foreach ( (array) $form_data as $value ) {
			$path = is_array( $value ) && ! empty( $value['file'] ) ? self::resolve_path( $value['file'] ) : '';

			if ( $path ) {
				wp_delete_file( $path );
			}
		}
	}

	/**
	 * Al borrar un pedido para siempre, se van con él sus adjuntos y su PDF.
	 *
	 * @param int      $order_id ID del pedido.
	 * @param WC_Order $order    Pedido.
	 * @return void
	 */
	public static function delete_order_files( $order_id, $order ) {
		if ( ! iwq_has_quote( $order ) ) {
			return;
		}

		self::delete_files( $order->get_meta( IWQ_Quote::META_FORM_DATA ) );
		IWQ_PDF::delete( $order );
	}

	/**
	 * Ruta real de un adjunto, o cadena vacía si no existe.
	 *
	 * `realpath` más la comprobación de prefijo cierran cualquier intento de
	 * salir del directorio con `../`.
	 *
	 * @param string $file Ruta relativa guardada en el pedido.
	 * @return string
	 */
	private static function resolve_path( $file ) {
		$base = realpath( self::get_base_dir() );
		$real = realpath( trailingslashit( self::get_base_dir() ) . $file );

		return $base && $real && 0 === strpos( $real, trailingslashit( $base ) ) && is_readable( $real ) ? $real : '';
	}

	/**
	 * URL de descarga de un adjunto.
	 *
	 * Va firmada con la clave del pedido y no con un nonce: el enlace del
	 * correo a la tienda lo genera la visita del cliente, y un nonce suyo no
	 * le sirve a quien lo abre después desde el administrador. La firma no da
	 * acceso por sí sola: hay que ser de la tienda o el titular.
	 *
	 * @param int   $order_id ID del pedido.
	 * @param string $field_id ID del campo.
	 * @return string
	 */
	public static function get_download_url( $order_id, $field_id ) {
		return add_query_arg(
			array(
				'iwq_download' => $order_id,
				'field'        => $field_id,
				'token'        => self::get_download_token( $order_id, $field_id ),
			),
			home_url( '/' )
		);
	}

	/**
	 * Firma del enlace de descarga.
	 *
	 * @param int    $order_id ID del pedido.
	 * @param string $field_id ID del campo.
	 * @return string
	 */
	private static function get_download_token( $order_id, $field_id ) {
		return hash_hmac( 'sha256', 'download|' . $order_id . '|' . $field_id, wp_salt( 'auth' ) );
	}

	/**
	 * Sirve un adjunto si la petición trae credenciales válidas.
	 *
	 * @return void
	 */
	public static function maybe_serve_file() {
		// phpcs:disable WordPress.Security.NonceVerification.Recommended -- se valida con una firma propia y permisos.
		if ( empty( $_GET['iwq_download'] ) || empty( $_GET['field'] ) ) {
			return;
		}

		$order_id = absint( $_GET['iwq_download'] );
		$field_id = sanitize_key( $_GET['field'] );
		$token    = isset( $_GET['token'] ) ? sanitize_text_field( wp_unslash( $_GET['token'] ) ) : '';
		// phpcs:enable

		if ( ! hash_equals( self::get_download_token( $order_id, $field_id ), $token ) ) {
			wp_die( esc_html__( 'Este enlace de descarga ya no es válido.', 'imagina-woo-quotes' ), 403 );
		}

		// Quien abre el enlace desde el correo puede no tener la sesión abierta.
		if ( ! is_user_logged_in() ) {
			auth_redirect();
		}

		$order = wc_get_order( $order_id );

		if ( ! $order || ! self::user_can_download( $order ) ) {
			wp_die( esc_html__( 'No tienes permiso para descargar este archivo.', 'imagina-woo-quotes' ), 403 );
		}

		$quote = iwq_get_quote( $order );
		$data  = $quote ? $quote->get_form_data() : array();

		if ( empty( $data[ $field_id ]['file'] ) ) {
			wp_die( esc_html__( 'El archivo solicitado no existe.', 'imagina-woo-quotes' ), 404 );
		}

		self::stream( $data[ $field_id ] );
	}

	/**
	 * Comprueba si el usuario actual puede descargar los adjuntos del pedido.
	 *
	 * @param WC_Order $order Pedido.
	 * @return bool
	 */
	private static function user_can_download( $order ) {
		if ( current_user_can( 'manage_woocommerce' ) ) {
			return true;
		}

		return is_user_logged_in() && get_current_user_id() === $order->get_customer_id();
	}

	/**
	 * Envía el archivo al navegador.
	 *
	 * @param array $data Datos del adjunto.
	 * @return void
	 */
	private static function stream( $data ) {
		$real = self::resolve_path( $data['file'] );

		if ( ! $real ) {
			wp_die( esc_html__( 'El archivo solicitado no existe.', 'imagina-woo-quotes' ), 404 );
		}

		nocache_headers();
		header( 'Content-Type: ' . $data['type'] );
		header( 'Content-Disposition: attachment; filename="' . rawurlencode( $data['name'] ) . '"' );
		header( 'Content-Length: ' . filesize( $real ) );
		header( 'X-Content-Type-Options: nosniff' );

		// phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_readfile
		readfile( $real );
		exit;
	}
}
