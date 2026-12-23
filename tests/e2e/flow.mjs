/**
 * Recorrido completo de un presupuesto en una tienda real: ficha, lista,
 * solicitud, valoración, respuesta del cliente, pago y tareas programadas.
 *
 * Uso: node tests/e2e/flow.mjs URL DIRECTORIO_DE_LA_TIENDA
 * La tienda se monta con tests/shop/setup.sh.
 */
import { execFile, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const require = createRequire( import.meta.url );
let playwright;
try { playwright = require( 'playwright' ); } catch { playwright = require( path.join( execFileSync( 'npm', [ 'root', '-g' ] ).toString().trim(), 'playwright' ) ); }

const [ , , BASE, SHOP ] = process.argv;
const MAIL = path.join( SHOP, 'wp-content', 'mail.jsonl' );
const only = process.env.ONLY ? process.env.ONLY.split( ',' ) : null;

// PHP directo: arranca antes que WP-CLI y no bloquea a las pruebas que van en
// paralelo.
const run = promisify( execFile );
const wp = async ( code ) => {
	const script = `$_SERVER["HTTP_HOST"]="${ new URL( BASE ).host }"; require "${ SHOP }/wp-load.php"; $ids=get_option("iwq_test_ids"); $r=(function() use($ids){ ${ code } })(); echo "\n@@".wp_json_encode($r);`;
	const { stdout } = await run( 'php', [ '-d', 'memory_limit=512M', '-d', 'display_errors=0', '-r', script ], { cwd: SHOP, maxBuffer: 1e8 } );
	return JSON.parse( stdout.slice( stdout.lastIndexOf( '@@' ) + 2 ) );
};
const mails = () => fs.existsSync( MAIL ) ? fs.readFileSync( MAIL, 'utf8' ).trim().split( '\n' ).filter( Boolean ).map( ( l ) => JSON.parse( l ) ) : [];
const clearMail = () => fs.rmSync( MAIL, { force: true } );

// Crea un presupuesto directamente, para no repetir el formulario en cada caso.
const QUOTE = `
	$make = function( $sent = true, $guest = false, $expiry = null ) use ( $ids ) {
		$o = wc_create_order( array( 'customer_id' => $guest ? 0 : $ids['customer'] ) );
		$o->add_product( wc_get_product( $ids['chair'] ), 2 );
		$o->set_address( array( 'first_name' => 'Ana', 'last_name' => 'Pérez', 'email' => $guest ? 'invitada@example.com' : 'cliente@example.com', 'country' => 'ES', 'state' => 'M', 'city' => 'Madrid', 'postcode' => '28001', 'address_1' => 'Calle Mayor 1', 'phone' => '600000000' ), 'billing' );
		$o->update_meta_data( '_iwq_is_quote', 'yes' );
		$o->update_meta_data( '_iwq_prices_visible', 'yes' );
		$o->update_meta_data( '_iwq_form_data', array( 'message' => 'Mensaje del formulario' ) );
		$o->calculate_totals( true );
		$o->set_status( 'iwq-new' );
		$o->save();
		$q = new IWQ_Quote( $o );
		$q->snapshot_list_prices();
		$o->save();
		if ( $sent ) { $q->send( false ); }
		if ( null !== $expiry ) { $q->set_expiry_date( $expiry ); $o->save(); }
		return wc_get_order( $o->get_id() );
	};
`;

const results = [];
const check = ( name, ok, detail = '' ) => { results.push( ok ); console.log( `${ ok ? 'OK  ' : 'FALLA' } ${ name }${ ok || ! detail ? '' : ' → ' + detail }` ); };

const browser = await playwright.chromium.launch( process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {} );
const errors = [];
const session = async ( login = null ) => {
	const ctx = await browser.newContext( { viewport: { width: 1280, height: 1000 } } );
	const p = await ctx.newPage();
	p.setDefaultTimeout( 12000 );
	p.on( 'pageerror', ( e ) => { if ( /iwq|frontend\.js/.test( e.stack || '' ) ) { errors.push( e.message ); } } );
	if ( login ) {
		await p.goto( `${ BASE }/wp-login.php` );
		await p.fill( '#user_login', login ); await p.fill( '#user_pass', login );
		await Promise.all( [ p.waitForNavigation(), p.click( '#wp-submit' ) ] );
	}
	return p;
};
const lines = async ( p ) => {
	await p.goto( `${ BASE }/solicitar-presupuesto/` );
	await p.waitForTimeout( 200 );
	return p.evaluate( () => [ ...document.querySelectorAll( '.iwq-cart-row' ) ].map( ( r ) => ( { name: r.querySelector( 'td.product-name a' ).textContent.trim(), qty: r.querySelector( '.iwq-quantity' ).value, visible: r.offsetHeight > 0 } ) ) );
};
const added = ( p ) => p.waitForResponse( ( r ) => r.url().includes( 'iwq_add_item' ) );

const groups = {
	async ficha() {
		let p = await session();
		await p.goto( `${ BASE }/product/silla-de-roble/` );
		await p.fill( 'form.cart input.qty', '5' );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		let l = await lines( p );
		check( 'ficha simple: llega la cantidad elegida', l.length === 1 && l[ 0 ].qty === '5', JSON.stringify( l ) );

		p = await session();
		await p.goto( `${ BASE }/product/mesa-extensible/` );
		await p.click( '.iwq-add-button--single' );
		await p.waitForTimeout( 1200 );
		const notice = await p.evaluate( () => document.querySelector( '.iwq-toast' )?.textContent || '' );
		check( 'ficha variable: sin elegir medida avisa y no añade', ( await lines( p ) ).length === 0 && /opci/i.test( notice ), notice );

		await p.goto( `${ BASE }/product/mesa-extensible/` );
		await p.selectOption( 'form.cart select', '180 cm' );
		await p.waitForFunction( () => Number( document.querySelector( 'form.cart .variation_id' ).value ) > 0 );
		await p.fill( 'form.cart input.qty', '3' );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		l = await lines( p );
		check( 'ficha variable: llegan medida y cantidad', l.length === 1 && l[ 0 ].name.includes( '180 cm' ) && l[ 0 ].qty === '3', JSON.stringify( l ) );

		await p.goto( `${ BASE }/product/mesa-extensible/` );
		await p.selectOption( 'form.cart select', '180 cm' );
		await p.waitForFunction( () => /Ya está/.test( document.querySelector( '.iwq-add-button--single' ).textContent ) );
		await p.selectOption( 'form.cart select', '120 cm' );
		await p.waitForFunction( () => ! /Ya está/.test( document.querySelector( '.iwq-add-button--single' ).textContent ) );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		l = await lines( p );
		check( 'ficha variable: caben dos medidas del mismo producto', l.length === 2, JSON.stringify( l ) );

		p = await session();
		await p.goto( `${ BASE }/shop/` );
		const button = p.locator( 'li.product', { hasText: 'Mesa extensible' } ).locator( '.iwq-add-button' );
		await button.click();
		await p.waitForTimeout( 1500 );
		check( 'catálogo: un producto con variaciones lleva a su ficha', p.url().includes( '/product/mesa-extensible' ), p.url() );
		check( 'catálogo: no añade el producto sin medida', ( await lines( p ) ).length === 0 );
	},

	async lista() {
		let p = await session();
		await p.goto( `${ BASE }/?add-to-cart=${ await wp( 'return $ids["chair"];' ) }` );
		// El carrito de bloques se redibuja al cargar y mueve el botón.
		await p.goto( `${ BASE }/cart/`, { waitUntil: 'networkidle' } );
		await p.waitForSelector( '.iwq-cart-to-quote' );
		await Promise.all( [ p.waitForURL( '**/solicitar-presupuesto/**' ), p.click( '.iwq-cart-to-quote' ) ] );
		await p.waitForTimeout( 300 );
		let state = await p.evaluate( () => ( { visible: [ ...document.querySelectorAll( '.iwq-cart-row' ) ].filter( ( r ) => r.offsetHeight ).length, form: !! document.querySelector( '.iwq-request-form' )?.offsetHeight } ) );
		check( 'del carrito al presupuesto: los productos se ven', state.visible === 1 && state.form, JSON.stringify( state ) );

		await wp( 'update_user_meta( $ids["customer"], "_iwq_quote_list", array( "k" => array( "key" => "k", "product_id" => $ids["chair"], "variation_id" => 0, "variation" => array(), "quantity" => 4, "added_at" => time() ) ) ); global $wpdb; $wpdb->delete( $wpdb->prefix . "woocommerce_sessions", array( "session_key" => $ids["customer"] ) ); return 1;' );
		p = await session( 'cliente' );
		const l = await lines( p );
		check( 'otro dispositivo: la lista guardada se ve', l.length === 1 && l[ 0 ].visible && l[ 0 ].qty === '4', JSON.stringify( l ) );
		await p.click( '.iwq-cart-row .iwq-remove-item' );
		await p.waitForTimeout( 900 );
		check( 'al quitar el último producto se avisa de que está vacía', await p.evaluate( () => [ ...document.querySelectorAll( '.iwq-quote-page .iwq-empty' ) ].some( ( e ) => e.offsetHeight > 0 ) ) );

		p = await session();
		await p.goto( `${ BASE }/shop/` );
		await p.evaluate( () => localStorage.setItem( 'iwq_quote_state', '{"count":3,"ids":[1]}' ) );
		await p.goto( `${ BASE }/solicitar-presupuesto/` );
		check( 'sesión caducada: la página no queda en blanco', await p.evaluate( () => document.querySelector( '.iwq-quote-page' ).offsetHeight > 40 ) );
	},

	async solicitud() {
		clearMail();
		const p = await session();
		await p.goto( `${ BASE }/product/mesa-extensible/` );
		await p.selectOption( 'form.cart select', '120 cm' );
		await p.waitForFunction( () => Number( document.querySelector( 'form.cart .variation_id' ).value ) > 0 );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		await p.goto( `${ BASE }/solicitar-presupuesto/` );
		await p.fill( '#iwq-field-first_name', 'Luis' ); await p.fill( '#iwq-field-last_name', 'Gil' );
		await p.fill( '#iwq-field-email', 'luis@example.com' ); await p.fill( '#iwq-field-message', 'Hola' );
		await p.click( '.iwq-submit' );
		await p.waitForSelector( '.iwq-success' );
		check( 'el mensaje de gracias queda a la vista', await p.evaluate( () => document.querySelector( '.iwq-success' ).offsetHeight > 0 ) );
		const o = await wp( '$o = wc_get_orders( array( "limit" => 1, "status" => "iwq-new", "billing_email" => "luis@example.com" ) )[0]; $i = current( $o->get_items() ); return array( $o->get_status(), $i->get_name(), $i->get_variation_id() === $ids["120 cm"], (float) $o->get_total() );' );
		check( 'el pedido lleva la variación y su precio', o[ 2 ] && o[ 3 ] === 450, JSON.stringify( o ) );
		check( 'salen los dos correos con su PDF', mails().length === 2 && mails().every( ( m ) => m.attachments.length === 1 ), JSON.stringify( mails().map( ( m ) => [ m.to, m.subject, m.attachments ] ) ) );
	},

	async valoracion() {
		const id = await wp( `${ QUOTE } $o = $make(); ( new IWQ_Quote( $o ) )->add_counter_offer( 200, "¿Me lo dejas en 200?" ); return $o->get_id();` );
		const url = ( await wp( `return wc_get_order( ${ id } )->get_edit_order_url();` ) ).replace( /&amp;/g, '&' );
		const p = await session( 'admin' );
		p.on( 'dialog', ( d ) => d.accept() );
		await p.goto( url );
		await p.fill( '#iwq_expiry_date', '2031-05-20' );
		await p.fill( '#excerpt, textarea[name="excerpt"], textarea[name="customer_note"]', 'nota' ).catch( () => {} );
		await Promise.all( [ p.waitForNavigation(), p.click( 'button.save_order' ) ] );
		check( 'un presupuesto enviado se puede guardar', await wp( `return gmdate( "Y-m-d", ( new IWQ_Quote( ${ id } ) )->get_expiry_date() );` ) === '2031-05-20', p.url() );

		await p.goto( url );
		await p.fill( '#iwq_admin_message', 'Te lo dejo en 210.' );
		await Promise.all( [ p.waitForNavigation(), p.click( '.iwq-order-panel__reply button' ) ] );
		const thread = await wp( `return ( new IWQ_Quote( ${ id } ) )->get_negotiation_thread();` );
		check( 'la tienda puede responder al cliente', thread.length === 2 && thread[ 1 ].author === 'admin' && thread[ 1 ].message === 'Te lo dejo en 210.', JSON.stringify( thread ) );

		clearMail();
		await wp( `$o = wc_get_order( ${ id } ); foreach ( $o->get_items() as $i ) { $i->set_total( 210 ); $i->save(); } $o->calculate_totals( true ); $o->save(); return 1;` );
		const pdf = ( call ) => wp( `${ call } return md5_file( IWQ_PDF::get_or_generate( ${ id } ) );` );
		const before = await pdf( '' );
		await p.goto( url );
		await p.selectOption( 'select[name="wc_order_action"]', 'iwq_send_quote' );
		await Promise.all( [ p.waitForNavigation(), p.click( 'button.save_order' ) ] );
		const m = mails();
		check( 'el presupuesto se reenvía con el precio nuevo', m.length === 1 && m[ 0 ].to === 'cliente@example.com' && m[ 0 ].message.includes( '210' ) && m[ 0 ].attachments.length === 1, JSON.stringify( m.map( ( x ) => [ x.to, x.subject ] ) ) );
		check( 'el PDF se genera de nuevo en cada envío', before !== await pdf( '' ) );
		const after = await wp( `$q = new IWQ_Quote( ${ id } ); $notes = array_map( fn( $n ) => $n->content, wc_get_order_notes( array( "order_id" => ${ id } ) ) ); return array( $q->get_order()->get_status(), $q->get_latest_counter_offer(), implode( " | ", $notes ) );` );
		check( 'tras reenviar sigue «enviado», sin contraoferta pendiente y con nota', after[ 0 ] === 'iwq-pending' && after[ 1 ] === null && /reenviad/i.test( after[ 2 ] ), JSON.stringify( after ) );
	},

	async respuesta() {
		const q = await wp( `${ QUOTE } $a = $make( true, true ); $b = $make( true, true ); $qa = new IWQ_Quote( $a ); $qb = new IWQ_Quote( $b ); return array( "a" => $a->get_id(), "b" => $b->get_id(), "accept" => $qa->get_accept_url(), "rejectA" => $qa->get_reject_url(), "reject" => $qb->get_reject_url() );` );
		const status = ( id ) => wp( `return wc_get_order( ${ id } )->get_status();` );
		for ( const u of [ q.accept, q.rejectA ] ) { await fetch( u ); await fetch( u, { method: 'HEAD' } ); }
		check( 'abrir los enlaces no acepta ni rechaza nada', await status( q.a ) === 'iwq-pending', await status( q.a ) );

		let p = await session();
		await p.goto( q.accept );
		check( 'el enlace muestra una confirmación con el total', await p.evaluate( () => /240/.test( document.querySelector( '.iwq-respond' )?.textContent || '' ) ) );
		if ( await p.$( '.iwq-respond button[type="submit"]' ) ) { await Promise.all( [ p.waitForNavigation(), p.click( '.iwq-respond button[type="submit"]' ) ] ); }
		check( 'al confirmar, acepta y lleva al pago', await status( q.a ) === 'iwq-accepted' && p.url().includes( 'order-pay' ), p.url() );

		p = await session();
		await p.goto( q.reject );
		if ( await p.$( '.iwq-respond textarea' ) ) { await p.fill( '.iwq-respond textarea', 'Se sale de presupuesto' ); }
		if ( await p.$( '.iwq-respond button[type="submit"]' ) ) { await Promise.all( [ p.waitForNavigation(), p.click( '.iwq-respond button[type="submit"]' ) ] ); }
		const notes = await wp( `return implode( " | ", array_map( fn( $n ) => $n->content, wc_get_order_notes( array( "order_id" => ${ q.b } ) ) ) );` );
		check( 'rechazar guarda el motivo', await status( q.b ) === 'iwq-rejected' && notes.includes( 'Se sale de presupuesto' ), notes );

		// Tiendas cuya página de solicitud no lleva la lista, o que no la tienen.
		const page = await wp( 'return iwq_get_option( "quote_page_id" );' );
		const c = await wp( `${ QUOTE } return ( new IWQ_Quote( $make( true, true ) ) )->get_accept_url();` );
		const content = await wp( `$c = get_post( ${ page } )->post_content; wp_update_post( array( "ID" => ${ page }, "post_content" => "Otra cosa" ) ); return $c;` );
		await p.goto( c );
		check( 'la confirmación aparece aunque la página no lleve la lista', !! await p.$( '.iwq-respond button[type="submit"]' ) );
		await wp( `wp_update_post( array( "ID" => ${ page }, "post_content" => ${ JSON.stringify( content ) } ) ); update_option( "iwq_quote_page_id", 0 ); return 1;` );
		await p.goto( c.replace( '/solicitar-presupuesto/', '/' ) );
		check( 'la confirmación aparece aunque no haya página de solicitud', !! await p.$( '.iwq-respond button[type="submit"]' ) );
		await wp( `update_option( "iwq_quote_page_id", ${ page } ); return 1;` );
		await p.goto( q.reject.replace( /iwq_token=./, 'iwq_token=x' ) );
		check( 'un enlace manipulado no muestra la confirmación', ! await p.$( '.iwq-respond' ) );
	},

	async pago() {
		const q = await wp( `${ QUOTE } $r = array(); foreach ( array( "cod", "bacs" ) as $k ) { $o = $make(); ( new IWQ_Quote( $o ) )->accept(); $r[ $k ] = array( "id" => $o->get_id(), "pay" => $o->get_checkout_payment_url(), "key" => $o->get_order_key() ); } return $r;` );
		const p = await session( 'cliente' );
		const pay = async ( k ) => {
			clearMail();
			await p.goto( q[ k ].pay );
			await p.click( `label[for="payment_method_${ k }"]` );
			await Promise.all( [ p.waitForURL( '**/order-received/**' ), p.click( '#place_order' ) ] );
			return mails().map( ( m ) => ( { ...m, admin: m.to === 'admin@example.com' } ) );
		};
		let m = await pay( 'cod' );
		check( 'pagado: la tienda recibe «Pedido nuevo»', m.filter( ( x ) => x.admin ).length === 1, JSON.stringify( m.map( ( x ) => [ x.to, x.subject ] ) ) );
		check( 'pagado: el cliente recibe su confirmación', m.filter( ( x ) => ! x.admin ).length === 1, JSON.stringify( m.map( ( x ) => [ x.to, x.subject ] ) ) );
		m = await pay( 'bacs' );
		check( 'transferencia: el cliente recibe los datos bancarios', m.some( ( x ) => ! x.admin && x.message.replace( /\s/g, '' ).includes( 'ES9121000418450200051332' ) ), JSON.stringify( m.map( ( x ) => [ x.to, x.subject ] ) ) );

		const pdf = await p.request.get( `${ BASE }/?iwq_pdf=${ q.cod.id }&key=${ q.cod.key }` );
		check( 'tras el pago el PDF sigue disponible', pdf.status() === 200 && ( await pdf.body() ).subarray( 0, 4 ).toString() === '%PDF', String( pdf.status() ) );
		await p.goto( `${ BASE }/my-account/view-order/${ q.cod.id }/` );
		check( 'tras el pago el cliente no ve botones ni avisos de vencimiento', ! await p.$( '.iwq-quote-actions' ) && ! await p.$( '.iwq-expiry-notice' ) );

		const a = await session( 'admin' );
		await a.goto( ( await wp( `return wc_get_order( ${ q.cod.id } )->get_edit_order_url();` ) ).replace( /&amp;/g, '&' ) );
		check( 'tras el pago la tienda ve los datos del formulario', await a.evaluate( () => /Mensaje del formulario/.test( document.querySelector( '#iwq-request-data' )?.textContent || '' ) ) );
		check( 'tras el pago la caja no ofrece editar ni reenviar', await a.evaluate( () => !! document.querySelector( '#iwq-quote' ) && ! document.querySelector( '#iwq_expiry_date' ) && ! document.querySelector( 'option[value="iwq_send_quote"]' ) ) );
	},

	async tareas() {
		clearMail();
		const r = await wp( `${ QUOTE }
			foreach ( wc_get_orders( array( "status" => "iwq-pending", "limit" => -1 ) ) as $o ) { $o->delete( true ); }
			$old = $make( true, true, time() - DAY_IN_SECONDS )->get_id();
			$soon = $make( true, true, time() + DAY_IN_SECONDS )->get_id();
			$late = $make( true, true, time() + 20 * DAY_IN_SECONDS )->get_id();
			$never = $make( true, true, 0 )->get_id();
			for ( $i = 0; $i < 105; $i++ ) { $o = new WC_Order(); $o->set_billing_email( "x@example.com" ); $o->update_meta_data( "_iwq_expiry_date", time() + 30 * DAY_IN_SECONDS ); $o->set_status( "iwq-pending" ); $o->save(); }
			do_action( "iwq_check_expiration" ); do_action( "iwq_send_reminders" ); do_action( "iwq_send_reminders" );
			$st = fn( $id ) => wc_get_order( $id )->get_status();
			$out = array( "old" => $st( $old ), "soon" => $soon, "late" => $st( $late ), "never" => $st( $never ) );
			foreach ( wc_get_orders( array( "status" => "iwq-pending", "limit" => -1 ) ) as $o ) { $o->delete( true ); }
			return $out;` );
		const m = mails();
		check( 'vence el antiguo aunque haya más de cien después', r.old === 'iwq-expired', r.old );
		check( 'no vencen los que siguen vigentes', r.late === 'iwq-pending' && r.never === 'iwq-pending', JSON.stringify( r ) );
		check( 'solo se recuerda una vez al que está por vencer', m.length === 1 && m[ 0 ].message.includes( String( r.soon ) ), `${ m.length } correos` );
	},
};

// Los grupos que miran el correo o los pedidos van en fila; el resto, a la vez.
const chains = [ [ 'ficha', 'lista' ], [ 'solicitud', 'valoracion', 'respuesta', 'pago', 'tareas' ] ];
const start = Date.now();
await Promise.all( chains.map( async ( chain ) => {
	for ( const name of chain.filter( ( n ) => ! only || only.includes( n ) ) ) {
		try { await groups[ name ](); } catch ( e ) { check( `${ name }: la prueba terminó`, false, `${ e.message.split( '\n' )[ 0 ].slice( 0, 200 ) } ${ e.code ?? '' } ${ ( e.stderr || e.stdout || '' ).slice( -400 ) }` ); }
	}
} ) );
check( 'sin errores de JavaScript del plugin', errors.length === 0, errors.join( ' | ' ) );
await browser.close();
const ok = results.filter( Boolean ).length;
console.log( `\n${ ok }/${ results.length } comprobaciones correctas en ${ Math.round( ( Date.now() - start ) / 1000 ) } s` );
process.exit( ok === results.length ? 0 : 1 );
