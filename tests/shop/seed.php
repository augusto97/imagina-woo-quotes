<?php
/**
 * Datos de la tienda de pruebas. Uso: wp eval-file seed.php hpos|cpt
 */

$hpos = 'hpos' === ( $args[0] ?? 'hpos' );

WC_Install::install();
WC_Install::create_pages();

// Sin esto WooCommerce pasa solo las instalaciones nuevas al almacén HPOS.
update_option( 'woocommerce_newly_installed', 'no' );
update_option( 'woocommerce_custom_orders_table_enabled', $hpos ? 'yes' : 'no' );
update_option( 'woocommerce_custom_orders_table_data_sync_enabled', 'no' );

if ( $hpos ) {
	wc_get_container()->get( \Automattic\WooCommerce\Internal\DataStores\Orders\DataSynchronizer::class )->create_database_tables();
}

update_option( 'woocommerce_currency', 'EUR' );
update_option( 'woocommerce_default_country', 'ES:M' );
update_option( 'woocommerce_coming_soon', 'no' );
update_option( 'woocommerce_onboarding_profile', array( 'skipped' => true ) );
update_option( 'woocommerce_task_list_hidden', 'yes' );
update_option( 'woocommerce_cod_settings', array( 'enabled' => 'yes', 'title' => 'Contra reembolso' ) );
update_option( 'woocommerce_bacs_settings', array( 'enabled' => 'yes', 'title' => 'Transferencia', 'instructions' => 'Haz el ingreso en la cuenta.' ) );
update_option( 'woocommerce_bacs_accounts', array( array( 'account_name' => 'Tienda', 'account_number' => '', 'bank_name' => 'Banco', 'sort_code' => '', 'iban' => 'ES9121000418450200051332', 'bic' => '' ) ) );

$chair = new WC_Product_Simple();
$chair->set_name( 'Silla de roble' );
$chair->set_slug( 'silla-de-roble' );
$chair->set_sku( 'SILLA-1' );
$chair->set_regular_price( '120' );
$chair->save();

$attribute = new WC_Product_Attribute();
$attribute->set_name( 'Ancho' );
$attribute->set_options( array( '120 cm', '180 cm' ) );
$attribute->set_visible( true );
$attribute->set_variation( true );

$table = new WC_Product_Variable();
$table->set_name( 'Mesa extensible' );
$table->set_slug( 'mesa-extensible' );
$table->set_attributes( array( $attribute ) );
$table->save();

$ids = array( 'chair' => $chair->get_id(), 'table' => $table->get_id() );

foreach ( array( '120 cm' => '450', '180 cm' => '650' ) as $width => $price ) {
	$variation = new WC_Product_Variation();
	$variation->set_parent_id( $table->get_id() );
	$variation->set_attributes( array( 'ancho' => $width ) );
	$variation->set_regular_price( $price );
	$variation->save();
	$ids[ $width ] = $variation->get_id();
}

WC_Product_Variable::sync( $table->get_id() );

// Solo a presupuesto, con el precio oculto. Los importes son fáciles de buscar.
$lamp = new WC_Product_Simple();
$lamp->set_name( 'Lámpara a medida' );
$lamp->set_slug( 'lampara-a-medida' );
$lamp->set_regular_price( '9876' );
$lamp->update_meta_data( '_iwq_mode', 'only' );
$lamp->save();
$ids['lamp'] = $lamp->get_id();

$wardrobe = new WC_Product_Variable();
$wardrobe->set_name( 'Armario a medida' );
$wardrobe->set_slug( 'armario-a-medida' );
$wardrobe->set_attributes( array( $attribute ) );
$wardrobe->update_meta_data( '_iwq_mode', 'only' );
$wardrobe->save();
$ids['wardrobe'] = $wardrobe->get_id();

$variation = new WC_Product_Variation();
$variation->set_parent_id( $wardrobe->get_id() );
$variation->set_attributes( array( 'ancho' => '120 cm' ) );
$variation->set_regular_price( '8765' );
$variation->save();
WC_Product_Variable::sync( $wardrobe->get_id() );

$stool = new WC_Product_Simple();
$stool->set_name( 'Taburete agotado' );
$stool->set_slug( 'taburete-agotado' );
$stool->set_regular_price( '35' );
$stool->set_stock_status( 'outofstock' );
$stool->save();
$ids['stool'] = $stool->get_id();

$ids['customer'] = wc_create_new_customer( 'cliente@example.com', 'cliente', 'cliente' );

foreach ( array( 'first_name' => 'Ana', 'last_name' => 'Pérez', 'email' => 'cliente@example.com' ) as $key => $value ) {
	update_user_meta( $ids['customer'], 'billing_' . $key, $value );
}

update_option( 'iwq_test_ids', $ids );
