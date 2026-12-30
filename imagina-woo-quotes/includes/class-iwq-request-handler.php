<?php
/**
 * Convierte una solicitud del cliente en un pedido de WooCommerce, y procesa
 * las respuestas del cliente (aceptar, rechazar, contraofertar).
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Request_Handler
 */
class IWQ_Request_Handler {

	/**
	 * Presupuesto que se está viendo desde un enlace firmado, y para qué:
	 * verlo (`view`) o confirmar una respuesta (`accept`, `reject`).
	 *
	 * @var array{quote:IWQ_Quote,action:string}|null
	 */
	private static $public_view = null;

	/**
	 * Constructor.
	 */
	public function __construct() {
		if ( ! IWQ_Safe_Mode::is_on() ) {
			add_action( 'wc_ajax_iwq_submit_request', array( $this, 'ajax_submit' ) );
		}

		add_action( 'wc_ajax_iwq_counter_offer', array( $this, 'ajax_counter_offer' ) );

		// Repesca del aviso de una solicitud, por si el envío se cortó.
		add_action( 'iwq_notify_request', array( $this, 'notify_request' ) );

		// Las respuestas por enlace del email llegan como GET.
		add_action( 'template_redirect', array( $this, 'handle_quote_action' ) );
	}

	/* ---------------------------------------------------------------------
	 * Envío de la solicitud
	 * ------------------------------------------------------------------ */

	/**
	 * AJAX: procesa el envío del formulario.
	 *
	 * @return void
	 */
	public function ajax_submit() {
		IWQ_Session::verify_nonce_or_die();

		if ( IWQ_Session::is_empty() ) {
			wp_send_json_error( array( 'message' => __( 'Tu lista de presupuesto está vacía.', 'imagina-woo-quotes' ) ), 400 );
		}

		if ( $this->is_rate_limited() ) {
			wp_send_json_error( array( 'message' => __( 'Has enviado varias solicitudes seguidas. Espera unos minutos antes de volver a intentarlo.', 'imagina-woo-quotes' ) ), 429 );
		}

		$captcha = IWQ_Recaptcha::verify();

		if ( is_wp_error( $captcha ) ) {
			wp_send_json_error( array( 'message' => $captcha->get_error_message() ), 400 );
		}

		// phpcs:ignore WordPress.Security.NonceVerification.Missing -- comprobado arriba.
		$input     = isset( $_POST['iwq_field'] ) && is_array( $_POST['iwq_field'] ) ? $_POST['iwq_field'] : array();
		$validator = new IWQ_Form_Validator();

		if ( ! $validator->validate( $input, $_FILES ) ) {
			wp_send_json_error(
				array(
					'message' => __( 'Revisa los campos marcados.', 'imagina-woo-quotes' ),
					'errors'  => $validator->get_errors(),
				),
				422
			);
		}

		$order = $this->create_quote_order( $validator->get_values() );

		if ( is_wp_error( $order ) ) {
			IWQ_Uploads::delete_files( $validator->get_values() );
			wp_send_json_error( array( 'message' => $order->get_error_message() ), 500 );
		}

		$this->count_request();
		IWQ_Session::clear();

		$this->respond_and_notify(
			$order->get_id(),
			array(
				'order_id' => $order->get_id(),
				'message'  => iwq_get_option( 'success_message', __( '¡Gracias! Hemos recibido tu solicitud y te responderemos en breve.', 'imagina-woo-quotes' ) ),
				'redirect' => $this->get_redirect_url( $order ),
				'view_url' => ( new IWQ_Quote( $order ) )->get_public_url(),
			)
		);
	}

	/**
	 * Contesta al cliente y después prepara el PDF y los correos.
	 *
	 * Generar el documento y hablar con el servidor de correo puede llevar
	 * varios segundos. Donde el servidor lo permite (PHP-FPM y LiteSpeed), el
	 * cliente recibe su «gracias» antes de empezar con eso. No se usa la cola
	 * de tareas de WooCommerce porque depende del cron, y en una tienda con
	 * pocas visitas el aviso podría tardar horas.
	 *
	 * @param int   $order_id ID del pedido.
	 * @param array $payload  Datos de la respuesta.
	 * @return void
	 */
	private function respond_and_notify( $order_id, $payload ) {
		$finish = '';

		foreach ( array( 'fastcgi_finish_request', 'litespeed_finish_request' ) as $function ) {
			if ( function_exists( $function ) ) {
				$finish = $function;
			}
		}

		// Si el proceso muere a medias, esto lo recupera.
		wp_schedule_single_event( time() + 5 * MINUTE_IN_SECONDS, 'iwq_notify_request', array( $order_id ) );

		if ( ! $finish ) {
			$this->notify_request( $order_id );
			wp_send_json_success( $payload );
		}

		ignore_user_abort( true );
		nocache_headers();
		status_header( 200 );
		header( 'Content-Type: application/json; charset=' . get_option( 'blog_charset' ) );

		// La lista vacía debe quedar guardada antes de soltar al cliente: su
		// siguiente página la lee.
		if ( WC()->session instanceof WC_Session_Handler ) {
			WC()->session->save_data();
		}

		echo wp_json_encode( array( 'success' => true, 'data' => $payload ) );
		$finish();

		$this->notify_request( $order_id );
		exit;
	}

	/**
	 * Anuncia una solicitud nueva: correos, PDF e integraciones.
	 *
	 * @param int $order_id ID del pedido.
	 * @return void
	 */
	public function notify_request( $order_id ) {
		$order = wc_get_order( $order_id );

		if ( ! $order || ! iwq_has_quote( $order ) || $order->get_meta( '_iwq_notified' ) ) {
			return;
		}

		try {
			/**
			 * Se dispara cuando se registra una nueva solicitud de presupuesto.
			 *
			 * @param int      $order_id  ID del pedido creado.
			 * @param array    $form_data Datos del formulario.
			 * @param WC_Order $order     Pedido.
			 */
			do_action( 'iwq_request_created', $order->get_id(), ( new IWQ_Quote( $order ) )->get_form_data(), $order );
		} catch ( \Throwable $e ) {
			// La solicitud ya está guardada: un fallo en un correo o en una
			// integración no debe perderla ni repetirla.
			wc_get_logger()->error( 'Error al avisar de la solicitud ' . $order_id . ': ' . $e->getMessage(), array( 'source' => 'imagina-woo-quotes' ) );
		}

		$order = wc_get_order( $order_id );
		$order->update_meta_data( '_iwq_notified', time() );
		$order->save_meta_data();
		wp_clear_scheduled_hook( 'iwq_notify_request', array( $order_id ) );
	}

	/**
	 * Limita cuántas solicitudes puede enviar una misma IP.
	 *
	 * Sin esto el formulario es un vector cómodo para inundar la tienda de
	 * pedidos basura. Solo cuentan las solicitudes creadas: equivocarse al
	 * rellenar el formulario no debe dejar a nadie fuera.
	 *
	 * @return bool
	 */
	private function is_rate_limited() {
		$limit = (int) iwq_get_option( 'rate_limit', 5 );

		if ( $limit < 1 || current_user_can( 'manage_woocommerce' ) ) {
			return false;
		}

		return count( $this->get_recent_requests() ) >= $limit;
	}

	/**
	 * Apunta una solicitud creada en la cuenta de la IP.
	 *
	 * @return void
	 */
	private function count_request() {
		$recent   = $this->get_recent_requests();
		$recent[] = time();

		set_transient( $this->get_rate_key(), $recent, HOUR_IN_SECONDS );
	}

	/**
	 * Momentos de las solicitudes de la última hora desde esta IP.
	 *
	 * @return int[]
	 */
	private function get_recent_requests() {
		$recent = get_transient( $this->get_rate_key() );
		$recent = is_array( $recent ) ? $recent : array();

		return array_values(
			array_filter(
				$recent,
				static function ( $time ) {
					return $time > time() - HOUR_IN_SECONDS;
				}
			)
		);
	}

	/**
	 * Clave de la cuenta de solicitudes de la IP actual.
	 *
	 * @return string
	 */
	private function get_rate_key() {
		return 'iwq_rl_' . md5( WC_Geolocation::get_ip_address() );
	}

	/**
	 * Crea el pedido que representa el presupuesto solicitado.
	 *
	 * @param array $form_data Datos ya validados del formulario.
	 * @return WC_Order|WP_Error
	 */
	public function create_quote_order( $form_data ) {
		$order = null;

		try {
			$order = wc_create_order(
				array(
					'customer_id' => get_current_user_id(),
					'created_via' => 'imagina-quotes',
				)
			);

			if ( is_wp_error( $order ) ) {
				return $order;
			}

			$this->add_items_to_order( $order );
			$this->apply_form_data_to_order( $order, $form_data );

			$order->update_meta_data( IWQ_Quote::META_IS_QUOTE, 'yes' );
			$order->update_meta_data( IWQ_Quote::META_FORM_DATA, $form_data );
			$order->update_meta_data( IWQ_Quote::META_PRICES_VISIBLE, $this->prices_were_visible() ? 'yes' : 'no' );
			$order->set_currency( get_woocommerce_currency() );

			// La solicitud nace con los precios de catálogo, impuestos
			// incluidos según la configuración de la tienda. El administrador
			// los ajusta desde el pedido si quiere hacer un descuento.
			$order->calculate_totals( true );
			$order->set_status( 'iwq-new', __( 'Solicitud de presupuesto recibida.', 'imagina-woo-quotes' ) );
			$order->save();

			$quote = new IWQ_Quote( $order );
			$quote->snapshot_list_prices();
			$order->save();

			$this->bump_request_counters( $order );

			return $order;
		} catch ( \Throwable $e ) {
			// El pedido se guarda antes de completarlo: si algo falla a medias
			// quedaría uno «pendiente de pago» que nadie hizo.
			if ( $order instanceof WC_Order && $order->get_id() ) {
				$order->delete( true );
			}

			wc_get_logger()->error(
				'No se pudo crear el presupuesto: ' . $e->getMessage(),
				array( 'source' => 'imagina-woo-quotes' )
			);

			return new WP_Error( 'iwq_order_failed', __( 'No pudimos registrar tu solicitud. Inténtalo de nuevo en unos minutos.', 'imagina-woo-quotes' ) );
		}
	}

	/**
	 * Indica si el cliente veía los precios de todo lo que pidió.
	 *
	 * Si alguno estaba oculto por las reglas, la solicitud entera se trata
	 * como «sin precios»: el cliente no debe verlos por la puerta de atrás en
	 * el email o el PDF.
	 *
	 * @return bool
	 */
	private function prices_were_visible() {
		foreach ( IWQ_Session::get_items() as $item ) {
			$product = wc_get_product( $item['variation_id'] ? $item['variation_id'] : $item['product_id'] );

			if ( $product && IWQ_Exclusions::should_hide_price( $product ) ) {
				return false;
			}
		}

		return true;
	}

	/**
	 * Vuelca la lista de presupuesto en las líneas del pedido.
	 *
	 * @param WC_Order $order Pedido.
	 * @return void
	 */
	private function add_items_to_order( $order ) {
		foreach ( IWQ_Session::get_items() as $item ) {
			$product_id = $item['variation_id'] ? $item['variation_id'] : $item['product_id'];
			$product    = wc_get_product( $product_id );

			if ( ! $product ) {
				continue;
			}

			// Sin subtotal ni total explícitos, WooCommerce usa el precio de
			// catálogo del producto.
			$args = array(
				'variation' => isset( $item['variation'] ) ? $item['variation'] : array(),
			);

			/**
			 * Filtra los argumentos de una línea antes de añadirla al pedido.
			 *
			 * @param array      $args    Argumentos para `add_product()`.
			 * @param array      $item    Línea de la lista de presupuesto.
			 * @param WC_Product $product Producto.
			 */
			$args = apply_filters( 'iwq_order_item_args', $args, $item, $product );

			$order->add_product( $product, (int) $item['quantity'], $args );
		}
	}

	/**
	 * Copia los datos del formulario a las propiedades del pedido.
	 *
	 * Los campos con `connect_to` acaban en los campos nativos de WooCommerce;
	 * el resto se guarda como metadato del formulario.
	 *
	 * @param WC_Order $order     Pedido.
	 * @param array    $form_data Datos validados.
	 * @return void
	 */
	private function apply_form_data_to_order( $order, $form_data ) {
		foreach ( iwq_get_form_fields() as $field ) {
			if ( empty( $field['connect_to'] ) || ! isset( $form_data[ $field['id'] ] ) ) {
				continue;
			}

			$value  = $form_data[ $field['id'] ];
			$setter = 'set_' . $field['connect_to'];

			if ( is_array( $value ) ) {
				$value = implode( ', ', $value );
			}

			if ( is_callable( array( $order, $setter ) ) ) {
				$order->$setter( $value );
			}
		}

		// Si no hay campo enlazado al email pero el usuario está registrado,
		// usamos el suyo: sin email no podemos responderle.
		if ( ! $order->get_billing_email() && is_user_logged_in() ) {
			$order->set_billing_email( wp_get_current_user()->user_email );
		}

		$order->set_customer_ip_address( WC_Geolocation::get_ip_address() );
		$order->set_customer_user_agent( wc_get_user_agent() );
	}

	/**
	 * Incrementa el contador de solicitudes de cada producto del pedido.
	 *
	 * Da una señal de demanda que no ofrece ningún otro plugin del sector:
	 * qué productos se piden mucho y se venden poco.
	 *
	 * @param WC_Order $order Pedido.
	 * @return void
	 */
	private function bump_request_counters( $order ) {
		foreach ( $order->get_items() as $item ) {
			$product_id = $item->get_product_id();

			if ( ! $product_id ) {
				continue;
			}

			$count = (int) get_post_meta( $product_id, '_iwq_request_count', true );
			update_post_meta( $product_id, '_iwq_request_count', $count + 1 );
		}
	}

	/**
	 * URL a la que redirigir tras enviar la solicitud.
	 *
	 * @param WC_Order $order Pedido creado.
	 * @return string
	 */
	private function get_redirect_url( $order ) {
		$page_id = (int) iwq_get_option( 'thankyou_page_id' );
		$url     = $page_id ? get_permalink( $page_id ) : '';

		if ( ! $url && is_user_logged_in() ) {
			$url = $order->get_view_order_url();
		}

		/**
		 * Filtra la URL de redirección tras enviar una solicitud.
		 *
		 * @param string   $url   URL de destino, vacía para no redirigir.
		 * @param WC_Order $order Pedido creado.
		 */
		return apply_filters( 'iwq_after_submit_redirect', $url, $order );
	}

	/* ---------------------------------------------------------------------
	 * Respuestas del cliente
	 * ------------------------------------------------------------------ */

	/**
	 * Procesa los enlaces firmados que van en los correos y el PDF: ver el
	 * presupuesto, aceptarlo o rechazarlo.
	 *
	 * Abrir el enlace de una respuesta solo muestra una confirmación. Los filtros de correo y
	 * los antivirus visitan los enlaces para analizarlos: si con eso bastara,
	 * responderían ellos en lugar del cliente.
	 *
	 * @return void
	 */
	public function handle_quote_action() {
		// phpcs:disable WordPress.Security.NonceVerification -- se valida con un HMAC propio.
		if ( empty( $_GET['iwq_quote'] ) || empty( $_GET['iwq_action'] ) ) {
			return;
		}

		$order_id = absint( $_GET['iwq_quote'] );
		$action   = sanitize_key( $_GET['iwq_action'] );
		$key      = isset( $_GET['iwq_key'] ) ? sanitize_text_field( wp_unslash( $_GET['iwq_key'] ) ) : '';
		$token    = isset( $_GET['iwq_token'] ) ? sanitize_text_field( wp_unslash( $_GET['iwq_token'] ) ) : '';
		$confirm  = isset( $_POST['iwq_confirm'] );
		$reason   = isset( $_POST['iwq_reason'] ) ? sanitize_textarea_field( wp_unslash( $_POST['iwq_reason'] ) ) : '';
		// phpcs:enable

		$order = wc_get_order( $order_id );

		// La clave del pedido y el HMAC se comprueban juntos: el enlace solo
		// sirve para este pedido y esta acción concreta.
		if ( ! $order || ! hash_equals( $order->get_order_key(), $key ) || ! iwq_verify_quote_action_token( $order, $action, $token ) ) {
			wc_add_notice( __( 'Ese enlace no es válido o ha caducado.', 'imagina-woo-quotes' ), 'error' );
			return;
		}

		$quote = new IWQ_Quote( $order );

		if ( 'view' === $action ) {
			$this->show_quote( $quote );
			return;
		}

		if ( ! $quote->is_actionable() ) {
			wc_add_notice(
				$quote->is_expired()
					? __( 'Este presupuesto ha vencido. Escríbenos si quieres que lo actualicemos.', 'imagina-woo-quotes' )
					: __( 'Este presupuesto ya no admite cambios.', 'imagina-woo-quotes' ),
				'notice'
			);
			$this->show_quote( $quote );
			return;
		}

		if ( ! $confirm ) {
			$this->show_quote( $quote, $action );
			return;
		}

		$this->identify_guest( $order );

		if ( 'accept' === $action ) {
			$quote->accept();
			$this->redirect_after_accept( $quote );
		}

		if ( 'reject' === $action ) {
			$quote->reject( mb_substr( $reason, 0, 1000 ) );
			wc_add_notice( __( 'Hemos registrado tu respuesta. Gracias por avisarnos.', 'imagina-woo-quotes' ), 'success' );
		}

		$this->show_quote( $quote );
	}

	/**
	 * Reconoce a quien llega sin cuenta desde un enlace firmado.
	 *
	 * WooCommerce pide a los invitados que confirmen su correo antes de pagar
	 * si no los reconoce. Quien trae este enlace lo recibió precisamente en
	 * ese correo. La sesión también conserva los avisos al cambiar de página.
	 *
	 * @param WC_Order $order Pedido.
	 * @return void
	 */
	private function identify_guest( $order ) {
		if ( is_user_logged_in() || $order->get_customer_id() || ! WC()->session || ! WC()->customer ) {
			return;
		}

		if ( ! WC()->session->has_session() ) {
			WC()->session->set_customer_session_cookie( true );
		}

		WC()->customer->set_billing_email( $order->get_billing_email() );
		WC()->customer->save();
	}

	/**
	 * Prepara la página del presupuesto.
	 *
	 * La pinta el shortcode o el bloque de la lista. Si la página de la
	 * solicitud no lo lleva, se añade a su contenido, y si la tienda no tiene
	 * esa página, se muestra suelta: el enlace nunca puede quedarse sin salida.
	 *
	 * @param IWQ_Quote $quote  Presupuesto.
	 * @param string    $action `view`, `accept` o `reject`.
	 * @return void
	 */
	private function show_quote( $quote, $action = 'view' ) {
		// Desde aquí se puede ir a pagar.
		if ( $quote->get_order()->needs_payment() ) {
			$this->identify_guest( $quote->get_order() );
		}

		self::$public_view = array(
			'quote'  => $quote,
			'action' => $action,
		);

		// La dirección lleva la clave del pedido: que no acabe en un buscador.
		add_filter( 'wp_robots', 'wp_robots_no_robots' );

		if ( IWQ_Frontend::is_quote_page() ) {
			add_filter( 'the_content', array( $this, 'ensure_public_view' ), 99 );
			return;
		}

		wp_die( self::get_public_view_html(), esc_html( get_bloginfo( 'name' ) ), array( 'response' => 200 ) ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- la plantilla escapa su salida.
	}

	/**
	 * Añade el presupuesto a la página si su contenido no lo trae.
	 *
	 * @param string $content Contenido de la página.
	 * @return string
	 */
	public function ensure_public_view( $content ) {
		if ( (int) iwq_get_option( 'quote_page_id' ) !== get_the_ID() || false !== strpos( $content, 'iwq-respond' ) ) {
			return $content;
		}

		return self::get_public_view_html() . $content;
	}

	/**
	 * HTML del presupuesto, o cadena vacía si no se ha llegado por un enlace.
	 *
	 * @return string
	 */
	public static function get_public_view_html() {
		if ( ! self::$public_view ) {
			return '';
		}

		$quote = self::$public_view['quote'];

		return iwq_get_template(
			'quote/respond.php',
			array(
				'quote'  => $quote,
				'order'  => $quote->get_order(),
				'action' => self::$public_view['action'],
			),
			true
		);
	}

	/**
	 * Lleva al cliente al pago tras aceptar, si así está configurado.
	 *
	 * @param IWQ_Quote $quote Presupuesto aceptado.
	 * @return void
	 */
	private function redirect_after_accept( $quote ) {
		wc_add_notice( __( 'Has aceptado el presupuesto. ¡Gracias!', 'imagina-woo-quotes' ), 'success' );

		if ( ! iwq_option_enabled( 'redirect_to_payment', true ) ) {
			return;
		}

		$url = $quote->get_order()->get_checkout_payment_url();

		/**
		 * Filtra la URL a la que se envía al cliente tras aceptar.
		 *
		 * @param string    $url   URL de pago.
		 * @param IWQ_Quote $quote Presupuesto.
		 */
		$url = apply_filters( 'iwq_after_accept_redirect', $url, $quote );

		if ( $url ) {
			wp_safe_redirect( $url );
			exit;
		}
	}

	/**
	 * AJAX: registra una contraoferta del cliente.
	 *
	 * @return void
	 */
	public function ajax_counter_offer() {
		IWQ_Session::verify_nonce_or_die();

		// phpcs:disable WordPress.Security.NonceVerification.Missing -- comprobado arriba.
		$order_id = isset( $_POST['order_id'] ) ? absint( $_POST['order_id'] ) : 0;
		$offer    = isset( $_POST['offer'] ) ? (float) wc_clean( wp_unslash( $_POST['offer'] ) ) : 0;
		$message  = isset( $_POST['message'] ) ? sanitize_textarea_field( wp_unslash( $_POST['message'] ) ) : '';
		$token    = isset( $_POST['token'] ) ? sanitize_text_field( wp_unslash( $_POST['token'] ) ) : '';
		// phpcs:enable

		$order = wc_get_order( $order_id );

		// Vale ser el titular o venir de la página pública del presupuesto.
		if ( ! $order || ! ( $this->user_owns_order( $order ) || iwq_verify_quote_action_token( $order, 'view', $token ) ) ) {
			wp_send_json_error( array( 'message' => __( 'No tienes permiso sobre este presupuesto.', 'imagina-woo-quotes' ) ), 403 );
		}

		$quote = new IWQ_Quote( $order );

		if ( $offer <= 0 && '' === trim( $message ) ) {
			wp_send_json_error( array( 'message' => __( 'Escribe un mensaje o propón un importe.', 'imagina-woo-quotes' ) ), 400 );
		}

		$sent = $offer > 0
			? $quote->customer_can_offer() && $quote->add_counter_offer( $offer, $message )
			: $quote->add_customer_message( $message );

		if ( ! $sent ) {
			wp_send_json_error( array( 'message' => __( 'Este presupuesto ya no admite cambios.', 'imagina-woo-quotes' ) ), 400 );
		}

		wp_send_json_success(
			array(
				'message' => __( 'Mensaje enviado. Te responderemos en breve.', 'imagina-woo-quotes' ),
			)
		);
	}

	/**
	 * Comprueba que el usuario actual es el titular del pedido.
	 *
	 * @param WC_Order $order Pedido.
	 * @return bool
	 */
	private function user_owns_order( $order ) {
		if ( current_user_can( 'manage_woocommerce' ) ) {
			return true;
		}

		return is_user_logged_in() && get_current_user_id() === $order->get_customer_id();
	}
}
