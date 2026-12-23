<?php
/**
 * Email: Contraoferta del cliente.
 *
 * @package ImaginaWooQuotes
 */

defined( 'ABSPATH' ) || exit;

if ( ! class_exists( 'IWQ_Email_Base' ) ) {
	return;
}

/**
 * Class IWQ_Email_Counter_Offer
 */
class IWQ_Email_Counter_Offer extends IWQ_Email_Base {

	/**
	 * Constructor.
	 */
	public function __construct() {
		$this->id             = 'iwq_counter_offer';
		$this->title          = __( 'Contraoferta o mensaje del cliente', 'imagina-woo-quotes' );
		$this->description    = __( 'Avisa al administrador cuando un cliente propone otro precio o escribe sobre su presupuesto.', 'imagina-woo-quotes' );
		$this->template_html  = 'emails/iwq-counter-offer.php';
		$this->template_plain = 'emails/plain/iwq-counter-offer.php';
		$this->placeholders   = array(
			'{order_date}'    => '',
			'{order_number}'  => '',
			'{customer_name}' => '',
			'{expiry_date}'   => '',
		);

		parent::__construct();
	}

	/**
	 * Indica si el email va dirigido al administrador.
	 *
	 * @return bool
	 */
	protected function is_for_admin() {
		return true;
	}

	/**
	 * Indica si lo último que mandó el cliente es un mensaje sin importe.
	 *
	 * @return bool
	 */
	private function is_message() {
		$entry = $this->quote ? $this->quote->get_latest_entry( 'customer' ) : null;

		return $entry && empty( $entry['offer'] );
	}

	/**
	 * Asunto por defecto.
	 *
	 * @return string
	 */
	public function get_default_subject() {
		if ( $this->is_message() ) {
			return __( '[{site_title}] Mensaje sobre el presupuesto {order_number}', 'imagina-woo-quotes' );
		}

		return __( '[{site_title}] Contraoferta en el presupuesto {order_number}', 'imagina-woo-quotes' );
	}

	/**
	 * Encabezado por defecto.
	 *
	 * @return string
	 */
	public function get_default_heading() {
		return $this->is_message() ? __( 'Mensaje de un cliente', 'imagina-woo-quotes' ) : __( 'Nueva contraoferta', 'imagina-woo-quotes' );
	}
}
