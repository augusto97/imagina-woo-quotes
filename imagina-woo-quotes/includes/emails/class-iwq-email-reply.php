<?php
/**
 * Email: respuesta de la tienda en la conversación del presupuesto.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

/**
 * Class IWQ_Email_Reply
 */
class IWQ_Email_Reply extends IWQ_Email_Base {

	/**
	 * Constructor.
	 */
	public function __construct() {
		$this->id             = 'iwq_reply';
		$this->title          = __( 'Respuesta de la tienda', 'imagina-woo-quotes' );
		$this->description    = __( 'Lleva al cliente el mensaje que escribes en la conversación de su presupuesto.', 'imagina-woo-quotes' );
		$this->template_html  = 'emails/iwq-reply.php';
		$this->template_plain = 'emails/plain/iwq-reply.php';
		$this->placeholders   = array(
			'{order_date}'    => '',
			'{order_number}'  => '',
			'{customer_name}' => '',
			'{expiry_date}'   => '',
		);

		parent::__construct();
	}

	/**
	 * Asunto por defecto.
	 *
	 * @return string
	 */
	public function get_default_subject() {
		return __( 'Tienes un mensaje sobre tu presupuesto {order_number}', 'imagina-woo-quotes' );
	}

	/**
	 * Encabezado por defecto.
	 *
	 * @return string
	 */
	public function get_default_heading() {
		return __( 'Te hemos respondido', 'imagina-woo-quotes' );
	}
}
