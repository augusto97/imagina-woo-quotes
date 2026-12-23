<?php
/**
 * Ajustes del plugin para las pruebas: carrito a presupuesto activo y sin
 * límite de envíos, que repetir pruebas agotaría.
 */

IWQ_Install::maybe_update();
update_option( 'iwq_show_on_cart', 'yes' );
update_option( 'iwq_rate_limit', 0 );
