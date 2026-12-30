/**
 * Recorrido completo de un presupuesto en una tienda real: ficha, lista,
 * solicitud, valoración, respuesta del cliente, pago, tareas programadas y la
 * palabra elegida («presupuesto» o «cotización»).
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
const wp = async ( code, before = '' ) => {
	const script = `${ before } $_SERVER["HTTP_HOST"]="${ new URL( BASE ).host }"; require "${ SHOP }/wp-load.php"; $ids=get_option("iwq_test_ids"); $r=(function() use($ids){ ${ code } })(); echo "\n@@".wp_json_encode($r);`;
	const { stdout } = await run( 'php', [ '-d', 'memory_limit=512M', '-d', 'display_errors=0', '-r', script ], { cwd: SHOP, maxBuffer: 1e8 } );
	return JSON.parse( stdout.slice( stdout.lastIndexOf( '@@' ) + 2 ) );
};
// Lo mismo, con el plugin en modo seguro.
const safeWp = ( code ) => wp( code, '$_COOKIE["iwq_sin_licencia"]="1";' );
const mails = () => fs.existsSync( MAIL ) ? fs.readFileSync( MAIL, 'utf8' ).trim().split( '\n' ).filter( Boolean ).map( ( l ) => JSON.parse( l ) ) : [];

// Cada grupo mira solo los correos que salen desde que abre su buzón y que
// hablan de lo suyo, así varios grupos pueden ir a la vez.
const mailbox = ( about = /./ ) => {
	const from = mails().length;
	return () => mails().slice( from ).filter( ( m ) => about.test( `${ m.to } ${ m.subject } ${ m.message }` ) ).map( ( m ) => ( { ...m, admin: m.to === 'admin@example.com' } ) );
};
const brief = ( list ) => JSON.stringify( list.map( ( m ) => [ m.to, m.subject, m.attachments ] ) );

// Crea un presupuesto directamente, para no repetir el formulario en cada caso.
const QUOTE = `
	$make = function( $sent = true, $guest = false, $expiry = null ) use ( $ids ) {
		$guest = true === $guest ? 'invitada@example.com' : $guest;
		$o = wc_create_order( array( 'customer_id' => $guest ? 0 : $ids['customer'] ) );
		$o->add_product( wc_get_product( $ids['chair'] ), 2 );
		$o->set_address( array( 'first_name' => 'Ana', 'last_name' => 'Pérez', 'email' => $guest ? $guest : 'cliente@example.com', 'country' => 'ES', 'state' => 'M', 'city' => 'Madrid', 'postcode' => '28001', 'address_1' => 'Calle Mayor 1', 'phone' => '600000000' ), 'billing' );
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

const browser = await playwright.chromium.launch( { args: [ '--blink-settings=imagesEnabled=false', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost' ], ...( process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {} ) } );
const errors = [];
const session = async ( login = null ) => {
	const ctx = await browser.newContext( { viewport: { width: 1280, height: 1000 } } );
	const p = await ctx.newPage();
	p.setDefaultTimeout( 12000 );
	p.on( 'pageerror', ( e ) => { if ( /iwq|imagina-woo-quotes/.test( e.stack || '' ) ) { errors.push( e.message ); } } );
	if ( login ) {
		// Sin abrir el escritorio, que tarda y no se prueba aquí.
		await ctx.addCookies( [ { name: 'wordpress_test_cookie', value: 'WP Cookie check', url: BASE } ] );
		await ctx.request.post( `${ BASE }/wp-login.php`, { form: { log: login, pwd: login, testcookie: '1' }, maxRedirects: 0 } );
	}
	return p;
};
const lines = async ( p ) => {
	await p.goto( `${ BASE }/solicitar-presupuesto/` );
	await p.waitForTimeout( 200 );
	return p.evaluate( () => [ ...document.querySelectorAll( '.iwq-cart-row' ) ].map( ( r ) => ( { name: r.querySelector( 'td.product-name a' ).textContent.trim(), qty: r.querySelector( '.iwq-quantity' ).value, visible: r.offsetHeight > 0 } ) ) );
};
const editOrder = async ( p, id ) => p.goto( ( await wp( `return wc_get_order( ${ id } )->get_edit_order_url();` ) ).replace( /&amp;/g, '&' ) );
const status = ( id ) => wp( `return wc_get_order( ${ id } )->get_status();` );
const fillContact = async ( p, email ) => {
	await p.fill( '#iwq-field-first_name', 'Luis' ); await p.fill( '#iwq-field-last_name', 'Gil' );
	await p.fill( '#iwq-field-email', email ); await p.fill( '#iwq-field-message', 'Hola' );
};
const saved = ( p, action ) => p.waitForResponse( ( r ) => r.url().includes( action ) );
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
		await p.waitForURL( '**/product/mesa-extensible/**' ).catch( () => {} );
		check( 'catálogo: un producto con variaciones lleva a su ficha', p.url().includes( '/product/mesa-extensible' ), p.url() );
		check( 'catálogo: no añade el producto sin medida', ( await lines( p ) ).length === 0 );

		p = await session();
		await p.goto( `${ BASE }/product/lampara-a-medida/` );
		await p.fill( '.iwq-single input.qty', '7' );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		l = await lines( p );
		check( 'sin botón de compra también se elige la cantidad', l.length === 1 && l[ 0 ].qty === '7', JSON.stringify( l ) );
		await p.goto( `${ BASE }/product/taburete-agotado/` );
		check( 'un producto agotado se puede presupuestar', await p.locator( '.iwq-add-button--single' ).count() === 1 );
	},

	async ocultos() {
		const html = await ( await fetch( `${ BASE }/product/lampara-a-medida/` ) ).text();
		const ld = [ ...html.matchAll( /<script type="application\/ld\+json"[^>]*>(.*?)<\/script>/gs ) ].map( ( m ) => m[ 1 ] ).join( '' );
		check( 'precio oculto: no sale en los datos para buscadores', /Product/.test( ld ) && ! /offers|9876/.test( ld ), ld.slice( 0, 300 ) );
		check( 'precio oculto: no está en el código de la página', ! /9[.,]?876/.test( html ), ( html.match( /.{60}9[.,]?876.{60}/s ) || [ '' ] )[ 0 ] );
		const table = await ( await fetch( `${ BASE }/product/armario-a-medida/` ) ).text();
		check( 'precio oculto: tampoco en las variaciones', /product_variations/.test( table ) && ! /8765/.test( table ), ( table.match( /.{60}8765.{60}/s ) || [ '' ] )[ 0 ] );
		const ids = await wp( 'return $ids;' );
		const one = await ( await fetch( `${ BASE }/?rest_route=/wc/store/v1/products/${ ids.lamp }` ) ).json();
		const all = await ( await fetch( `${ BASE }/?rest_route=/wc/store/v1/products&per_page=50` ) ).json();
		check( 'precio oculto: la API de la tienda no lo da', one.prices?.price === '' && ! /9876|8765/.test( JSON.stringify( all ) ), JSON.stringify( one.prices ) );
		const tags = await wp( `$go = function( $id ) { query_posts( array( "post_type" => "product", "p" => $id ) ); $GLOBALS["wp_the_query"] = $GLOBALS["wp_query"]; $offer = array( "p" => array( "@type" => "Product", "offers" => array( "price" => 1 ), "hasVariant" => array( array( "offers" => array( "price" => 1 ) ) ) ) ); return array( array_merge( ...apply_filters( "woocommerce_open_graph_tags", array( array( "og:title" => "x" ), array( "product:price:amount" => "1" ), array( "og:price:standard_amount" => "1" ), array( "product:sale_price_dates:start" => "1" ) ), wc_get_product( $id ) ) ), apply_filters( "rank_math/json_ld", $offer ), apply_filters( "rank_math/opengraph/facebook/product_price_amount", "1" ), apply_filters( "rank_math/opengraph/slack_enhanced_data", array( "Price" => "1", "Availability" => "2" ) ) ); }; return array( $go( $ids["lamp"] ), $go( $ids["chair"] ) );` );
		check( 'precio oculto: ni en las etiquetas para redes ni en las de Rank Math', JSON.stringify( tags[ 0 ] ) === '[{"og:title":"x"},{"p":{"@type":"Product","hasVariant":[[]]}},"",{"Availability":"2"}]', JSON.stringify( tags[ 0 ] ) );
		check( 'los demás precios siguen en esas etiquetas', JSON.stringify( tags[ 1 ] ).split( '"1"' ).length === 6 && !! tags[ 1 ][ 1 ].p.offers, JSON.stringify( tags[ 1 ] ) );
		check( 'los demás precios siguen en la API', all.find( ( x ) => x.id === ids.chair )?.prices?.price === '12000', JSON.stringify( all.find( ( x ) => x.id === ids.chair )?.prices ) );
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
		await p.waitForFunction( () => ! document.querySelector( '.iwq-cart-row' ) );
		check( 'al quitar el último producto se avisa de que está vacía', await p.evaluate( () => [ ...document.querySelectorAll( '.iwq-quote-page .iwq-empty' ) ].some( ( e ) => e.offsetHeight > 0 ) ) );

		p = await session();
		await p.goto( `${ BASE }/shop/` );
		await p.evaluate( () => localStorage.setItem( 'iwq_quote_state', '{"count":3,"ids":[1]}' ) );
		await p.goto( `${ BASE }/solicitar-presupuesto/` );
		check( 'sesión caducada: la página no queda en blanco', await p.evaluate( () => document.querySelector( '.iwq-quote-page' ).offsetHeight > 40 ) );

	},

	async panel() {
		let p = await session();
		const calls = [];
		p.on( 'request', ( r ) => { const m = r.url().match( /wc-ajax=(iwq_\w+)/ ); if ( m ) { calls.push( m[ 1 ] ); } } );
		await p.goto( `${ BASE }/product/silla-de-roble/` );
		await p.click( '.iwq-add-button--single' );
		await p.waitForSelector( '.iwq-drawer.is-open .iwq-mini-item' );
		check( 'añadir y abrir el panel es una sola petición', calls.length === 1 && calls[ 0 ] === 'iwq_add_item', calls.join() );
		check( 'con el panel abierto el aviso no tapa sus botones', await p.evaluate( () => [ ...document.querySelectorAll( '.iwq-toast' ) ].every( ( t ) => getComputedStyle( t ).pointerEvents === 'none' && ( getComputedStyle( t ).opacity < 0.05 || ! t.classList.contains( 'is-visible' ) ) ) ) );
		await p.goto( `${ BASE }/product/lampara-a-medida/` );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		await p.goto( `${ BASE }/product/taburete-agotado/` );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		await p.goto( `${ BASE }/solicitar-presupuesto/` );
		const qty = p.locator( '.iwq-cart-row .iwq-quantity' );
		let updates = 0;
		p.on( 'response', ( x ) => { updates += x.url().includes( 'iwq_update_item' ) ? 1 : 0; } );
		await qty.nth( 0 ).fill( '4' ); await qty.nth( 1 ).fill( '6' );
		for ( let i = 0; i < 60 && updates < 2; i++ ) { await p.waitForTimeout( 100 ); }
		await qty.nth( 2 ).fill( '' );
		await qty.nth( 2 ).blur();
		await p.waitForTimeout( 900 );
		const kept = await qty.nth( 2 ).inputValue();
		const both = await lines( p );
		check( 'cambiar dos cantidades seguidas guarda las dos', both[ 0 ]?.qty === '4' && both[ 1 ]?.qty === '6', JSON.stringify( both ) );
		check( 'dejar vacía una cantidad no quita el producto', both.length === 3 && kept === '1' && both[ 2 ].qty === '1', `${ kept } ${ JSON.stringify( both ) }` );

		await p.focus( '.iwq-cart-row .iwq-remove-item' );
		await Promise.all( [ saved( p, 'iwq_remove_item' ), p.keyboard.press( 'Space' ) ] );
		await p.waitForFunction( () => document.querySelectorAll( '.iwq-cart-row' ).length === 2 );
		check( 'la barra espaciadora quita y el foco pasa al siguiente', await p.evaluate( () => document.activeElement === document.querySelector( '.iwq-cart-row .iwq-remove-item' ) ) );

		p = await session();
		await p.goto( `${ BASE }/shop/` );
		await p.evaluate( () => { const a = document.createElement( 'button' ); a.className = 'iwq-open-drawer'; a.textContent = 'x'; document.body.appendChild( a ); a.click(); } );
		await p.waitForSelector( '.iwq-drawer.is-open .iwq-empty a' );
		await p.waitForTimeout( 400 );
		const inside = [];
		for ( let i = 0; i < 5; i++ ) { await p.keyboard.press( 'Tab' ); inside.push( await p.evaluate( () => !! document.activeElement.closest( '.iwq-drawer' ) ) ); }
		check( 'con el panel vacío el tabulador no se escapa', inside.every( Boolean ), inside.join() );
	},

	async solicitud() {
		const box = mailbox( /luis@example\.com|Luis Gil/ );
		const p = await session();
		await p.goto( `${ BASE }/product/mesa-extensible/` );
		await p.selectOption( 'form.cart select', '120 cm' );
		await p.waitForFunction( () => Number( document.querySelector( 'form.cart .variation_id' ).value ) > 0 );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		await p.goto( `${ BASE }/solicitar-presupuesto/` );
		await p.fill( '#iwq-field-email', 'mal' );
		await p.click( '.iwq-submit' );
		await p.waitForSelector( '.iwq-field__error' );
		const a11y = await p.evaluate( () => { const e = document.querySelector( '#iwq-field-email' ), f = document.activeElement; return { invalid: e.getAttribute( 'aria-invalid' ), text: ( e.getAttribute( 'aria-describedby' ) || '' ).split( ' ' ).map( ( i ) => document.getElementById( i )?.textContent ).join(), first: f === document.querySelector( '.iwq-field--error input' ) }; } );
		check( 'los errores se marcan, se leen y reciben el foco', a11y.invalid === 'true' && /correo|email/i.test( a11y.text ) && a11y.first, JSON.stringify( a11y ) );
		await fillContact( p, 'luis@example.com' );
		await p.fill( '.iwq-cart-row .iwq-quantity', '2' );
		await p.click( '.iwq-submit' );
		await p.waitForSelector( '.iwq-success' );
		const after = await p.evaluate( () => ( { shown: document.querySelector( '.iwq-success' ).offsetHeight > 0, focus: document.activeElement.className, rows: document.querySelectorAll( '[data-item-key]' ).length, empty: [ ...document.querySelectorAll( '.iwq-quote-page .iwq-empty' ) ].some( ( e ) => e.offsetHeight ), link: document.querySelector( '.iwq-success a' )?.href } ) );
		check( 'el mensaje de gracias queda a la vista, sin la lista', after.shown && after.focus === 'iwq-success' && after.rows === 0 && ! after.empty, JSON.stringify( after ) );
		await p.goto( after.link );
		check( 'desde ahí un invitado ve su solicitud', await p.evaluate( () => /Mesa extensible/.test( document.querySelector( '.iwq-respond' )?.textContent || '' ) ) );
		const o = await wp( '$o = wc_get_orders( array( "limit" => 1, "status" => "iwq-new", "billing_email" => "luis@example.com" ) )[0]; $i = current( $o->get_items() ); return array( $o->get_status(), $i->get_name(), $i->get_variation_id() === $ids["120 cm"], (float) $o->get_total() );' );
		check( 'el pedido lleva la variación, el precio y la cantidad recién escrita', o[ 2 ] && o[ 3 ] === 900, JSON.stringify( o ) );
		const m = box();
		check( 'salen los dos correos con su PDF', m.length === 2 && m.every( ( x ) => x.attachments.length === 1 ), brief( m ) );
	},

	async valoracion() {
		const id = await wp( `${ QUOTE } $o = $make( true, 'valora@example.com' ); ( new IWQ_Quote( $o ) )->add_counter_offer( 200, "¿Me lo dejas en 200?" ); return $o->get_id();` );
		const box = mailbox( /valora@example\.com/ );
		const p = await session( 'admin' );
		p.on( 'dialog', ( d ) => d.accept() );
		const press = ( action ) => Promise.all( [ p.waitForNavigation(), p.click( `[data-iwq-action="${ action }"]` ) ] );
		const pdf = () => wp( `return md5_file( IWQ_PDF::get_or_generate( ${ id } ) );` );
		await editOrder( p, id );
		check( 'la contraoferta dice a qué descuento equivale', await p.evaluate( () => /16,67|16\.67/.test( document.querySelector( '.iwq-order-panel__alert' )?.textContent || '' ) ) );
		await p.fill( '#iwq_expiry_date', '2031-05-20' );
		await Promise.all( [ p.waitForNavigation(), p.click( 'button.save_order' ) ] );
		check( 'un presupuesto enviado se puede guardar', await wp( `return wp_date( "Y-m-d", ( new IWQ_Quote( ${ id } ) )->get_expiry_date() );` ) === '2031-05-20', p.url() );

		await p.fill( '#iwq_discount', '5' );
		await Promise.all( [ p.waitForNavigation(), p.press( '#iwq_discount', 'Enter' ) ] );
		check( 'pulsar Intro guarda, pero no envía nada', box().length === 0 && await wp( `return (float) wc_get_order( ${ id } )->get_total();` ) === 228, `${ brief( box() ) } ${ await wp( `return wc_get_order( ${ id } )->get_total();` ) }` );

		await p.fill( '#iwq_admin_message', 'Te lo puedo dejar en 210.' );
		await press( 'message' );
		const thread = await wp( `return ( new IWQ_Quote( ${ id } ) )->get_negotiation_thread();` );
		let m = box();
		check( 'la tienda puede responder y al cliente le llega', thread.length === 2 && thread[ 1 ].author === 'admin' && m.length === 1 && m[ 0 ].to === 'valora@example.com' && m[ 0 ].message.includes( 'Te lo puedo dejar en 210.' ) && /iwq_token/.test( m[ 0 ].message ), brief( m ) );

		const before = await pdf();
		await p.fill( '#iwq_discount', '12.5' );
		await p.fill( '#iwq_admin_message', 'Aquí va con el descuento.' );
		await press( 'send' );
		m = box().slice( 1 );
		check( 'el presupuesto se reenvía con descuento y mensaje en un solo correo', m.length === 1 && m[ 0 ].message.includes( '210' ) && m[ 0 ].message.includes( 'Aquí va con el descuento.' ) && /12[.,]5/.test( m[ 0 ].message ) && m[ 0 ].attachments.length === 1, brief( m ) );
		check( 'el PDF se genera de nuevo en cada envío', before !== await pdf() );
		const after = await wp( `$q = new IWQ_Quote( ${ id } ); $notes = array_map( fn( $n ) => $n->content, wc_get_order_notes( array( "order_id" => ${ id } ) ) ); return array( $q->get_order()->get_status(), $q->get_latest_counter_offer(), implode( " | ", $notes ), (float) $q->get_order()->get_total(), count( $q->get_order()->get_fees() ) );` );
		check( 'tras reenviar sigue «enviado», sin contraoferta pendiente y con nota', after[ 0 ] === 'iwq-pending' && after[ 1 ] === null && /reenviad/i.test( after[ 2 ] ) && after[ 3 ] === 210 && after[ 4 ] === 1, JSON.stringify( after ) );

		await p.goto( await wp( `return admin_url( "${ SHOP.includes( 'cpt' ) ? 'edit.php?post_type=shop_order' : 'admin.php?page=wc-orders' }" );` ) );
		check( 'el listado de pedidos dice cuándo vence', await p.evaluate( ( n ) => [ ...document.querySelectorAll( 'tr' ) ].some( ( r ) => r.textContent.includes( `#${ n } ` ) && /Vence el/.test( r.querySelector( '.column-iwq_quote' )?.textContent || '' ) ), id ) );

		await editOrder( p, id );
		await press( 'accept' );
		m = box().slice( 2 );
		check( 'la tienda puede aceptar en nombre del cliente', await status( id ) === 'iwq-accepted' && m.length === 0, `${ await status( id ) } ${ brief( m ) }` );

	},

	async envio() {
		const p = await session( 'admin' );
		const press = ( action ) => Promise.all( [ p.waitForNavigation(), p.click( `[data-iwq-action="${ action }"]` ) ] );
		const fresh = await wp( `${ QUOTE } return $make( false, 'nueva@example.com' )->get_id();` );
		const newBox = mailbox( /nueva@example\.com/ );
		await editOrder( p, fresh );
		await press( 'send' );
		const m = newBox();
		check( 'un botón envía el presupuesto por primera vez', await status( fresh ) === 'iwq-pending' && m.length === 1 && m[ 0 ].attachments.length === 1, `${ await status( fresh ) } ${ brief( m ) }` );
	},

	async publica() {
		const q = await wp( `${ QUOTE } $o = $make( true, 'sincuenta@example.com' ); $o->set_date_created( time() - DAY_IN_SECONDS ); $o->save(); $x = new IWQ_Quote( $o ); return array( "id" => $o->get_id(), "view" => $x->get_public_url(), "accept" => $x->get_accept_url() );` );
		const box = mailbox( new RegExp( `sincuenta@example\\.com|[^0-9]${ q.id }[^0-9]` ) );
		const p = await session();
		await p.goto( q.view );
		check( 'sin cuenta se ve el presupuesto completo', await p.evaluate( () => /240/.test( document.querySelector( '.iwq-respond' )?.textContent || '' ) && !! document.querySelector( '.iwq-quote-actions' ) && !! document.querySelector( 'a[href*="iwq_pdf"]' ) ) );
		await p.click( '.iwq-counter-offer summary' );
		await p.fill( '#iwq-offer-message', '¿Incluye el transporte?' );
		await p.click( '.iwq-counter-offer-form [type="submit"]' );
		await p.waitForSelector( '.iwq-success' );
		let m = box();
		check( 'sin cuenta se puede preguntar y la tienda se entera', m.length === 1 && m[ 0 ].admin && m[ 0 ].message.includes( '¿Incluye el transporte?' ) && /Mensaje/.test( m[ 0 ].subject ), brief( m ) );
		await wp( `( new IWQ_Quote( ${ q.id } ) )->add_admin_reply( "Sí, va incluido." ); return 1;` );
		m = box().slice( 1 );
		check( 'la respuesta lleva a la página del presupuesto', m.length === 1 && m[ 0 ].to === 'sincuenta@example.com' && m[ 0 ].message.includes( 'Sí, va incluido.' ), brief( m ) );
		await p.goto( q.view );
		await p.fill( '#iwq-offer', '215.50' );
		await p.click( '.iwq-counter-offer-form [type="submit"]' );
		await p.waitForSelector( '.iwq-success' );
		check( 'sin cuenta se puede proponer otro precio', ( await wp( `return ( new IWQ_Quote( ${ q.id } ) )->get_latest_counter_offer();` ) )?.offer === 215.5 );

		const actions = await wp( `${ QUOTE } $new = $make( false ); return array( array_keys( wc_get_account_orders_actions( wc_get_order( ${ q.id } ) ) ), array_keys( wc_get_account_orders_actions( $new ) ) );` );
		check( 'un presupuesto enviado se rechaza, no se cancela', ! actions[ 0 ].includes( 'cancel' ) && actions[ 1 ].includes( 'cancel' ), JSON.stringify( actions ) );

		const token = new URL( q.view ).searchParams.get( 'iwq_token' );
		const forged = new URL( q.accept ); forged.searchParams.set( 'iwq_token', token );
		await p.goto( forged.href );
		check( 'el enlace de ver no sirve para aceptar', ! await p.$( '.iwq-respond form[method="post"]' ) && await status( q.id ) === 'iwq-pending' );

		await p.goto( q.view );
		await Promise.all( [ p.waitForNavigation(), p.click( '.iwq-quote-actions a[href*="accept"]' ) ] );
		await Promise.all( [ p.waitForNavigation(), p.click( '.iwq-respond button[type="submit"]' ) ] );
		check( 'al día siguiente un invitado paga sin verificar su correo', p.url().includes( 'order-pay' ) && !! await p.$( '#place_order' ) && ! await p.$( '#email' ), p.url() );
		check( 'al pagar un presupuesto no se ofrece pedir otro', ! await p.$( '#payment_method_iwq_quote' ) );
		await p.goto( q.view );
		check( 'una vez aceptado, su página ofrece pagar', !! await p.$( '.iwq-respond a[href*="order-pay"]' ) );
	},

	async respuesta() {
		const q = await wp( `${ QUOTE } $a = $make( true, true ); $b = $make( true, true ); $qa = new IWQ_Quote( $a ); $qb = new IWQ_Quote( $b ); return array( "a" => $a->get_id(), "b" => $b->get_id(), "accept" => $qa->get_accept_url(), "rejectA" => $qa->get_reject_url(), "reject" => $qb->get_reject_url() );` );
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

		await p.goto( q.reject.replace( /iwq_token=./, 'iwq_token=x' ) );
		check( 'un enlace manipulado no muestra la confirmación', ! await p.$( '.iwq-respond' ) );
	},

	async pago() {
		const q = await wp( `${ QUOTE } $r = array(); foreach ( array( "cod", "bacs" ) as $k ) { $o = $make(); ( new IWQ_Quote( $o ) )->accept(); $r[ $k ] = array( "id" => $o->get_id(), "pay" => $o->get_checkout_payment_url(), "key" => $o->get_order_key() ); } return $r;` );
		const p = await session( 'cliente' );
		const pay = async ( k ) => {
			const box = mailbox( new RegExp( `[^0-9]${ q[ k ].id }[^0-9]` ) );
			await p.goto( q[ k ].pay );
			await p.click( `label[for="payment_method_${ k }"]` );
			await Promise.all( [ p.waitForURL( '**/order-received/**' ), p.click( '#place_order' ) ] );
			return box();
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
		check( 'tras el pago la caja no ofrece editar ni reenviar', await a.evaluate( () => !! document.querySelector( '#iwq-quote' ) && ! document.querySelector( '#iwq_expiry_date' ) && ! document.querySelector( '[data-iwq-action]' ) && ! document.querySelector( 'option[value="iwq_send_quote"]' ) ) );
	},

	// Sin licencia activa. Con SIN_LICENCIA=1 se prueba una copia protegida de
	// verdad; si no, la cookie de la tienda de pruebas quita el arranque.
	async seguro() {
		const real = !! process.env.SIN_LICENCIA;
		const cookie = { name: 'iwq_sin_licencia', value: '1', url: BASE };
		const visit = async ( login ) => { const p = await session( login ); await p.context().addCookies( [ cookie ] ); return p; };
		const text = ( p, css = 'body' ) => p.evaluate( ( q ) => document.querySelector( q )?.innerText || '', css );
		const q = await safeWp( `${ QUOTE } $r = array( "on" => IWQ_Safe_Mode::is_on() ); foreach ( array( "a", "b", "c" ) as $k ) { $o = $make( true, "seguro-$k@example.com" ); $x = new IWQ_Quote( $o ); $r[ $k ] = array( "id" => $o->get_id(), "view" => $x->get_public_url(), "accept" => $x->get_accept_url(), "reject" => $x->get_reject_url() ); } $o = $make( true ); $r["own"] = $o->get_id(); return $r;` );
		check( 'modo seguro: arranca cuando el plugin completo no lo hace', q.on === true );

		let p = await visit();
		await p.goto( `${ BASE }/product/lampara-a-medida/` );
		let html = await p.content();
		check( 'modo seguro: el precio oculto sigue oculto', /Precio bajo consulta/.test( await text( p ) ) && ! /9[.,]?876/.test( html ), ( html.match( /.{60}9[.,]?876.{60}/s ) || [ '' ] )[ 0 ] );
		check( 'modo seguro: no vuelve el botón de compra ni sale el de presupuesto', ! await p.$( '.single_add_to_cart_button' ) && ! await p.$( '.iwq-add-button' ) );
		const table = await ( await p.request.get( `${ BASE }/product/armario-a-medida/` ) ).text();
		const api = await ( await p.request.get( `${ BASE }/?rest_route=/wc/store/v1/products&per_page=50` ) ).text();
		check( 'modo seguro: tampoco sale en las variaciones ni en la API', ! /8765/.test( table ) && ! /9876|8765/.test( api ) );
		await p.goto( `${ BASE }/product/silla-de-roble/` );
		check( 'modo seguro: lo que se vende con precio se sigue vendiendo', !! await p.$( '.single_add_to_cart_button' ) && /120/.test( await text( p ) ) && ! await p.$( '.iwq-add-button' ) && ! /iwq-frontend/.test( await p.content() ) );
		await p.goto( `${ BASE }/shop/` );
		check( 'modo seguro: el catálogo no ofrece presupuestos', ! await p.$( '.iwq-add-button' ) );

		await p.goto( `${ BASE }/solicitar-presupuesto/` );
		html = await text( p );
		check( 'modo seguro: la página de solicitud lo explica', /no recibimos solicitudes de presupuesto/.test( html ) && ! /\[iwq_/.test( html ) && ! await p.$( '.iwq-request-form' ), html.slice( 0, 200 ) );
		const count = () => safeWp( 'return count( wc_get_orders( array( "limit" => -1, "return" => "ids", "billing_email" => "colado@example.com" ) ) );' );
		const nonce = ( await ( await p.request.get( `${ BASE }/?wc-ajax=iwq_nonce` ) ).json() ).data?.nonce;
		const post = ( action, form ) => p.request.post( `${ BASE }/?wc-ajax=${ action }`, { form: { nonce, ...form } } ).then( ( r ) => r.text() );
		const sent = [ await post( 'iwq_add_item', { product_id: ( await wp( 'return $ids["chair"];' ) ) } ), await post( 'iwq_submit_request', { 'iwq_field[first_name]': 'X', 'iwq_field[email]': 'colado@example.com' } ) ];
		check( 'modo seguro: no entran solicitudes nuevas ni a mano', !! nonce && ! sent.some( ( r ) => /success/.test( r ) ) && await count() === 0, sent.join( ' | ' ).slice( 0, 300 ) );

		// Lo ya enviado: verlo, su PDF, preguntar, aceptar y pagar sin cuenta.
		let box = mailbox( new RegExp( `[^0-9]${ q.a.id }[^0-9]` ) );
		await p.goto( q.a.view );
		check( 'modo seguro: el enlace privado abre el presupuesto', /240/.test( await text( p, '.iwq-respond' ) ) && !! await p.$( '.iwq-quote-actions' ) );
		const pdf = await p.request.get( await p.getAttribute( 'a[href*="iwq_pdf"]', 'href' ) );
		check( 'modo seguro: el PDF se descarga', pdf.status() === 200 && ( await pdf.body() ).subarray( 0, 4 ).toString() === '%PDF', String( pdf.status() ) );
		await p.click( '.iwq-counter-offer summary' );
		await p.fill( '#iwq-offer-message', '¿Sigue en pie?' );
		await p.click( '.iwq-counter-offer-form [type="submit"]' );
		await p.waitForSelector( '.iwq-success' );
		check( 'modo seguro: el cliente puede preguntar y la tienda se entera', box().some( ( m ) => m.admin && m.message.includes( '¿Sigue en pie?' ) ), brief( box() ) );
		await p.goto( q.a.accept );
		await Promise.all( [ p.waitForNavigation(), p.click( '.iwq-respond button[type="submit"]' ) ] );
		check( 'modo seguro: acepta y pasa a pagar', await status( q.a.id ) === 'iwq-accepted' && p.url().includes( 'order-pay' ) && !! await p.$( '#place_order' ), `${ await status( q.a.id ) } ${ p.url() }` );
		check( 'modo seguro: la tienda se entera de que aceptó', box().filter( ( m ) => m.admin && ! m.message.includes( '¿Sigue en pie?' ) ).length === 1, brief( box() ) );
		box = mailbox( new RegExp( `[^0-9]${ q.a.id }[^0-9]` ) );
		await p.click( 'label[for="payment_method_cod"]' );
		await Promise.all( [ p.waitForURL( '**/order-received/**' ), p.click( '#place_order' ) ] );
		check( 'modo seguro: el pago lo convierte en pedido y salen sus correos', await status( q.a.id ) === 'processing' && box().filter( ( m ) => m.admin ).length === 1 && box().filter( ( m ) => ! m.admin ).length === 1, `${ await status( q.a.id ) } ${ brief( box() ) }` );
		await p.goto( q.b.reject );
		await p.fill( '.iwq-respond textarea', 'Ya lo compré' );
		await Promise.all( [ p.waitForNavigation(), p.click( '.iwq-respond button[type="submit"]' ) ] );
		check( 'modo seguro: también puede rechazarlo', await status( q.b.id ) === 'iwq-rejected', await status( q.b.id ) );
		await p.goto( q.c.view.replace( /iwq_token=./, 'iwq_token=x' ) );
		html = await text( p );
		check( 'modo seguro: un enlace manipulado avisa y no enseña nada', ! await p.$( '.iwq-respond' ) && /no es válido/.test( html ) && /no recibimos solicitudes/.test( html ), html.slice( 0, 200 ) );

		p = await visit( 'cliente' );
		await p.goto( `${ BASE }/my-account/presupuestos/` );
		check( 'modo seguro: el cliente ve los suyos en su cuenta', ( await text( p ) ).includes( String( q.own ) ), p.url() );

		const inside = await safeWp( `do_action( "before_woocommerce_init" ); $c = Automattic\\WooCommerce\\Utilities\\FeaturesUtil::get_compatible_features_for_plugin( "imagina-woo-quotes/imagina-woo-quotes.php" ); return array( in_array( "custom_order_tables", $c["compatible"], true ), in_array( "iwq-accepted", apply_filters( "woocommerce_analytics_excluded_order_statuses", array() ), true ), has_action( "iwq_send_reminders" ), isset( WC()->payment_gateways()->payment_gateways()["iwq_quote"] ) );` );
		check( 'modo seguro: compatible con HPOS y fuera de los informes de ventas', inside[ 0 ] && inside[ 1 ], JSON.stringify( inside ) );
		check( 'modo seguro: sin recordatorios ni método de pago para pedir otro', ! inside[ 2 ] && ! inside[ 3 ], JSON.stringify( inside ) );

		p = await visit( 'admin' );
		await p.goto( await wp( `return admin_url( "${ SHOP.includes( 'cpt' ) || SHOP.includes( 'nueva2' ) ? 'edit.php?post_type=shop_order' : 'admin.php?page=wc-orders' }" );` ) );
		html = await text( p );
		check( 'modo seguro: la tienda ve sus presupuestos en Pedidos', html.includes( `#${ q.c.id } ` ) && /Presupuesto enviado/.test( html ) );
		check( 'modo seguro: un aviso explica qué sigue y qué no', /modo seguro porque su licencia no está activa/.test( html ) && /siguen ocultos/.test( html ) );
		check( 'modo seguro: no quedan menús que no llevan a nada', ! await p.$( '#adminmenu a[href*="iwq"]' ) );
		await editOrder( p, q.c.id );
		check( 'modo seguro: el presupuesto se abre en Pedidos', /Ana/.test( await text( p, '#woocommerce-order-data' ) ) && ! await p.$( '#iwq-quote' ) );
		const mode = 'return get_post_meta( $ids["lamp"], "_iwq_mode", true );';
		await p.goto( `${ BASE }/wp-admin/post.php?post=${ await wp( 'return $ids["lamp"];' ) }&action=edit` );
		await Promise.all( [ p.waitForNavigation(), p.click( '#publish' ) ] );
		check( 'modo seguro: guardar un producto no borra su ajuste', await wp( mode ) === 'only', await wp( mode ) );

		if ( real ) { return; }
		p = await session();
		await p.goto( `${ BASE }/product/lampara-a-medida/` );
		check( 'con la licencia activa vuelve todo', !! await p.$( '.iwq-add-button--single' ) );
	},

	// Lo que se comprueba sin navegador.
	async datos() {
		const day = await wp( `add_filter( "pre_option_timezone_string", fn() => "America/Bogota" ); $t = IWQ_Quote::end_of_day( "2031-05-20" ); $o = new WC_Order(); $q = new IWQ_Quote( $o ); $q->set_expiry_date( IWQ_Quote::end_of_day( "today" ) ); $today = $q->get_days_to_expiry(); $q->set_expiry_date( IWQ_Quote::end_of_day( "tomorrow" ) ); return array( gmdate( "c", $t ), wp_date( "Y-m-d", $t ), $today, $q->get_days_to_expiry(), $q->is_expired() );` );
		check( 'el vencimiento usa la hora de la tienda', day[ 0 ] === '2031-05-21T04:59:59+00:00' && day[ 1 ] === '2031-05-20' && day[ 2 ] === 0 && day[ 3 ] === 1 && ! day[ 4 ], JSON.stringify( day ) );

		const date = await wp( `${ QUOTE } $o = $make(); $o->set_date_created( time() - 10 * DAY_IN_SECONDS ); $o->save(); ( new IWQ_Quote( $o ) )->accept(); add_filter( "pre_option_iwq_sale_date", fn() => "paid" ); $o = wc_get_order( $o->get_id() ); $o->update_status( "on-hold" ); $mid = $o->get_date_created()->getTimestamp(); $o->update_status( "processing" ); return array( time() - $mid > DAY_IN_SECONDS, time() - wc_get_order( $o->get_id() )->get_date_created()->getTimestamp() < HOUR_IN_SECONDS );` );
		check( 'por transferencia, la venta lleva la fecha del pago', date[ 0 ] && date[ 1 ], JSON.stringify( date ) );

		const sheets = await wp( `${ QUOTE } $o = $make( true, "disenos@example.com" ); $q = new IWQ_Quote( $o ); $q->send( false, "Hola" ); $q->add_counter_offer( 90, "¿90?" ); $q->add_negotiation_entry( array( "author" => "admin", "message" => "Vale" ) ); $o = wc_get_order( $o->get_id() ); $bad = array(); set_error_handler( function( $n, $m, $f, $l ) use ( &$bad ) { if ( str_contains( $f, "imagina-woo-quotes" ) ) { $bad[] = "$m $f:$l"; } return true; } ); $n = 0; $preview = wc_get_container()->get( Automattic\\WooCommerce\\Internal\\Admin\\EmailPreview\\EmailPreview::class ); foreach ( array( "moderno", "minimal", "woocommerce" ) as $design ) { add_filter( "pre_option_iwq_email_style", $f = fn() => $design ); foreach ( WC()->mailer()->get_emails() as $class => $e ) { if ( ! str_starts_with( $e->id, "iwq_" ) ) { continue; } $e->prepare( $o ); foreach ( array( $e->get_content_html(), $e->get_content_plain() ) as $c ) { $n++; if ( strlen( $c ) < 150 ) { $bad[] = $e->id; } } if ( "moderno" === $design ) { $preview->set_email_type( $class ); if ( strlen( $preview->render() ) < 500 ) { $bad[] = "previa " . $e->id; } } } remove_filter( "pre_option_iwq_email_style", $f ); } return array( $n, $bad );` );
		check( 'los siete correos se pintan en los tres diseños y en la vista previa de WooCommerce', sheets[ 0 ] === 42 && ! sheets[ 1 ].length, JSON.stringify( sheets ) );

		const privacy = await wp( `${ QUOTE } $o = $make( true, "privada@example.com" ); $q = new IWQ_Quote( $o ); $q->add_customer_message( "Mi secreto" ); $path = IWQ_PDF::get_or_generate( $o->get_id() ); $export = wp_json_encode( WC_Privacy_Exporters::order_data_exporter( "privada@example.com", 1 ), JSON_UNESCAPED_UNICODE ); WC_Privacy_Erasers::remove_order_personal_data( wc_get_order( $o->get_id() ) ); $o = wc_get_order( $o->get_id() ); return array( str_contains( $export, "Mensaje del formulario" ) && str_contains( $export, "Mi secreto" ), $o->get_meta( "_iwq_form_data" ), str_contains( wp_json_encode( $o->get_meta( "_iwq_negotiation" ) ), "secreto" ), file_exists( $path ), (float) $o->get_total() );` );
		check( 'privacidad: se exporta lo del presupuesto y se borra al pedirlo', privacy[ 0 ] && ! privacy[ 1 ] && ! privacy[ 2 ] && ! privacy[ 3 ] && privacy[ 4 ] === 240, JSON.stringify( privacy ) );
	},

	async ajustes() {
		const p = await session();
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

		// Cantidad máxima por producto.
		await wp( 'update_option( "iwq_max_quantity", 8 ); return 1;' );
		await p.goto( `${ BASE }/product/silla-de-roble/` );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		await p.goto( `${ BASE }/solicitar-presupuesto/` );
		await p.evaluate( () => { const i = document.querySelector( '.iwq-cart-row .iwq-quantity' ); i.value = '50'; i.dispatchEvent( new Event( 'input', { bubbles: true } ) ); } );
		await saved( p, 'iwq_update_item' );
		await p.waitForTimeout( 100 );
		check( 'la casilla muestra la cantidad que ha quedado', await p.inputValue( '.iwq-cart-row .iwq-quantity' ) === '8' );
		await wp( 'update_option( "iwq_max_quantity", 0 ); return 1;' );

		// Grupo de opciones, planos adjuntos y límite de envíos.
		const fields = await wp( 'return get_option( "iwq_form_fields" );' );
		await wp( `$f = iwq_get_default_form_fields(); $f["acabado"] = array( "id" => "acabado", "type" => "radio", "label" => "Acabado", "required" => "yes", "enabled" => "yes", "options" => array( array( "value" => "mate", "label" => "Mate" ), array( "value" => "brillo", "label" => "Brillo" ) ) ); $f["plano"] = array( "id" => "plano", "type" => "file", "label" => "Plano", "enabled" => "yes", "file_types" => "dwg,pdf", "max_size" => 2 ); update_option( "iwq_form_fields", $f ); update_option( "iwq_rate_limit", 1 ); global $wpdb; $wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE '%iwq_rl_%'" ); return 1;` );
		const box = mailbox( /planos@example\.com|Luis Gil/ );
		const files = () => wp( '$d = wp_upload_dir()["basedir"] . "/imagina-quotes/attachments"; if ( ! is_dir( $d ) ) { $d = wp_upload_dir()["basedir"] . "/imagina-quotes"; } $n = 0; foreach ( new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $d, FilesystemIterator::SKIP_DOTS ) ) as $f ) { $n += "dwg" === $f->getExtension() ? 1 : 0; } return $n;' );
		const before = await files();
		await p.goto( `${ BASE }/solicitar-presupuesto/` );
		await fillContact( p, 'planos@example.com' );
		await p.setInputFiles( '#iwq-field-plano', { name: 'planta.dwg', mimeType: 'application/octet-stream', buffer: Buffer.from( 'AC1032\0\0\0\0plano de prueba' ) } );
		await p.click( '.iwq-submit' );
		await p.waitForSelector( '.iwq-field--radio .iwq-field__error' );
		check( 'el error de un grupo de opciones se ve junto al grupo', await p.evaluate( () => document.activeElement.name === 'iwq_field[acabado]' && document.querySelectorAll( '.iwq-field__error' ).length === 1 ), await p.evaluate( () => [ ...document.querySelectorAll( '.iwq-field__error' ) ].map( ( e ) => e.textContent ).join( ' | ' ) ) );
		check( 'un envío con errores no deja archivos en el servidor', await files() === before, `${ before } → ${ await files() }` );
		await p.click( '.iwq-submit' );
		await p.waitForTimeout( 800 );
		await p.check( '.iwq-field--radio input[value="mate"]' );
		await p.click( '.iwq-submit' );
		await p.waitForSelector( '.iwq-success' );
		check( 'equivocarse no gasta los envíos permitidos y el plano DWG se acepta', await files() === before + 1 );
		await p.goto( `${ BASE }/product/silla-de-roble/` );
		await Promise.all( [ added( p ), p.click( '.iwq-add-button--single' ) ] );
		await p.goto( `${ BASE }/solicitar-presupuesto/` );
		await fillContact( p, 'planos@example.com' );
		await p.check( '.iwq-field--radio input[value="mate"]' );
		const [ blocked ] = await Promise.all( [ saved( p, 'iwq_submit_request' ), p.click( '.iwq-submit' ) ] );
		check( 'el límite de solicitudes por hora se aplica', blocked.status() === 429, String( blocked.status() ) );
		const link = ( box().find( ( m ) => m.admin )?.message.match( /href="([^"]*iwq_download[^"]*)"/ ) || [] )[ 1 ]?.replace( /&amp;|&#038;/g, '&' );
		const a = await session( 'admin' );
		const file = link ? await a.request.get( link ) : null;
		const anonymous = link ? await fetch( link, { redirect: 'manual' } ) : null;
		check( 'la tienda abre el adjunto desde su correo; un extraño, no', file?.status() === 200 && ( await file.body() ).toString().startsWith( 'AC1032' ) && anonymous.status === 302, `${ link } ${ file?.status() } ${ anonymous?.status }` );
		await wp( `$f = json_decode( ${ JSON.stringify( JSON.stringify( fields ) ).replace( /\$/g, '\\$' ) }, true ); $f ? update_option( "iwq_form_fields", $f ) : delete_option( "iwq_form_fields" ); update_option( "iwq_rate_limit", 0 ); return 1;` );

		// PDF desactivado.
		const off = await wp( `${ QUOTE } update_option( "iwq_pdf_enabled", "no" ); $o = $make( true, "sinpdf@example.com" ); $q = new IWQ_Quote( $o ); $q->send(); return array( IWQ_PDF::get_or_generate( $o->get_id() ), $q->get_public_url() );` );
		await p.goto( off[ 1 ] );
		check( 'con el PDF desactivado no se genera ni se ofrece', off[ 0 ] === false && ! await p.$( 'a[href*="iwq_pdf"]' ) && mails().filter( ( m ) => m.to === 'sinpdf@example.com' ).every( ( m ) => ! m.attachments.length ), JSON.stringify( off ) );
		await wp( 'update_option( "iwq_pdf_enabled", "yes" ); return 1;' );

		// Cifras: un presupuesto pagado sigue siendo un éxito.
		const stats = await wp( `${ QUOTE } $get = function() { delete_transient( "iwq_stats_30" ); return IWQ_Statistics::get_data( 30 ); }; $a = $get(); $o = $make(); ( new IWQ_Quote( $o ) )->accept(); $o = wc_get_order( $o->get_id() ); $o->update_status( "processing" ); $s = $make(); $s->update_meta_data( "_iwq_sample", "yes" ); $s->save(); $b = $get(); $s->delete( true ); return array( $b["total"] - $a["total"], $b["accepted"] - $a["accepted"], $b["counts"]["paid"] - $a["counts"]["paid"], $b["value"] - $a["value"] );` );
		check( 'las cifras cuentan los pagados y no los de ejemplo', stats.join() === '1,1,1,240', stats.join() );

		// Instalación en silencio: subida por FTP o con un gestor de sitios.
		const installed = await wp( `$page = get_option( "iwq_quote_page_id" ); $post = get_post( $page ); wp_update_post( array( "ID" => $page, "post_status" => "draft" ) ); delete_option( "iwq_quote_page_id" ); delete_option( "iwq_version" ); IWQ_Install::maybe_update(); $new = (int) get_option( "iwq_quote_page_id" ); $ok = $new && "publish" === get_post_status( $new ); if ( $new && $new !== (int) $page ) { wp_delete_post( $new, true ); } wp_update_post( array( "ID" => $page, "post_status" => "publish", "post_name" => $post->post_name ) ); update_option( "iwq_quote_page_id", $page ); return array( $ok, IWQ_VERSION === get_option( "iwq_version" ) );` );
		installed.push( await wp( 'return wp_next_scheduled( "iwq_send_reminders" ) > 0;' ) );
		check( 'instalado sin activar también crea su página', installed.every( Boolean ), JSON.stringify( installed ) );
	},

	// Con «cotización» no puede quedar un solo «presupuesto» a la vista.
	async palabra() {
		await wp( 'update_option( "iwq_quote_word", "cotizacion" ); update_option( "iwq_button_label", "Solicitar presupuesto" ); update_option( "iwq_pdf_filename", "presupuesto-{order_number}" ); return 1;' );
		try {
			const box = mailbox( /palabra@example\.com|#\d+/ );
			const q = await wp( `${ QUOTE } $o = $make( false, "palabra@example.com" ); $q = new IWQ_Quote( $o ); foreach ( array( "IWQ_Email_New_Request", "IWQ_Email_Request_Received" ) as $c ) { WC()->mailer()->emails[ $c ]->trigger( $o->get_id() ); } $q->send(); $q->add_counter_offer( 200, "¿Mejor precio?" ); $q->add_admin_reply( "Claro" ); $url = $q->get_public_url(); $pdf = IWQ_PDF::get_or_generate( $o->get_id() ); foreach ( array( "IWQ_Email_Reminder", "IWQ_Email_Quote_Status" ) as $c ) { WC()->mailer()->emails[ $c ]->trigger( $o->get_id() ); } $mine = $make(); return array( "id" => $o->get_id(), "url" => $url, "pdf" => $pdf, "mine" => $mine->get_view_order_url() );` );
			const texts = {};
			const read = async ( p, name, url ) => { await p.goto( url ); await p.waitForTimeout( 300 ); texts[ name ] = await p.evaluate( () => document.title + ' ' + document.body.innerText + ' ' + [ ...document.querySelectorAll( '[placeholder],[title],[aria-label],[alt]' ) ].map( ( e ) => [ 'placeholder', 'title', 'aria-label', 'alt' ].map( ( a ) => e.getAttribute( a ) || '' ).join( ' ' ) ).join( ' ' ) + ' ' + [ ...document.querySelectorAll( 'input[type=text], textarea' ) ].map( ( e ) => e.value ).join( ' · ' ) ); };
			const guest = await session();
			await guest.goto( `${ BASE }/product/silla-de-roble/` );
			await Promise.all( [ added( guest ), guest.click( '.iwq-add-button--single' ) ] );
			await guest.waitForTimeout( 500 );
			texts.panel = await guest.evaluate( () => document.body.innerText );
			await read( guest, 'solicitud', `${ BASE }/solicitar-presupuesto/` );
			await read( guest, 'página del cliente', q.url );
			await read( guest, 'confirmar', q.url.replace( 'iwq_action=view', 'iwq_action=accept' ) );
			const customer = await session( 'cliente' );
			await read( customer, 'mi cuenta', `${ BASE }/my-account/cotizaciones/` );
			check( 'Mi cuenta abre también en /cotizaciones/', /Cotización enviada/.test( texts[ 'mi cuenta' ] ), texts[ 'mi cuenta' ].slice( 0, 200 ) );
			await read( customer, 'detalle', q.mine );
			const admin = await session( 'admin' );
			for ( const tab of [ 'inicio', 'stats', 'preview', 'general', 'display', 'design', 'quote', 'form', 'pdf', 'emails', 'rules' ] ) { await read( admin, `ajustes ${ tab }`, `${ BASE }/wp-admin/admin.php?page=iwq-settings&tab=${ tab }` ); }
			await editOrder( admin, q.id );
			texts.pedido = await admin.evaluate( () => document.body.innerText );
			await read( admin, 'pedidos', ( await wp( 'return admin_url( "yes" === get_option( "woocommerce_custom_orders_table_enabled" ) ? "admin.php?page=wc-orders" : "edit.php?post_type=shop_order" );' ) ) );
			box().forEach( ( m, i ) => { texts[ `correo ${ i } ${ m.subject }` ] = `${ m.subject } ${ m.message.replace( /<(style|head)[\s\S]*?<\/\1>/g, '' ).replace( /https?:[^\s"<]+/g, '' ) } ${ m.attachments }`; } );
			// La palabra que se elige en el propio ajuste no cuenta.
			texts[ 'ajustes general' ] = texts[ 'ajustes general' ].replace( /Cómo se dice en tu tienda[\s\S]{0,60}/, '' );
			const left = Object.entries( texts ).flatMap( ( [ name, t ] ) => ( t.match( /.{0,40}presupuest.{0,20}/gi ) || [] ).slice( 0, 2 ).map( ( m ) => `${ name }: ${ m.trim() }` ) );
			check( 'con «cotización» no queda ningún «presupuesto»', left.length === 0 && box().length >= 6 && Object.values( texts ).every( ( t ) => t.length > 40 ), `${ box().length } correos; ${ left.join( ' | ' ) }` );
			check( 'la página del cliente concuerda en femenino', /Solicitada el/.test( texts[ 'página del cliente' ] ), texts[ 'página del cliente' ].slice( 0, 200 ) );
			check( 'el PDF se llama cotizacion-', /cotizacion-\d+/.test( JSON.stringify( box().map( ( m ) => m.attachments ) ) ), JSON.stringify( q.pdf ) );
			const page = await wp( 'return get_the_title( get_option( "iwq_quote_page_id" ) );' );
			check( 'la página de solicitud cambia de título', page === 'Solicitar cotización', page );
		} finally {
			await wp( 'update_option( "iwq_quote_word", "presupuesto" ); return 1;' );
		}
		const back = await wp( 'return array( iwq_get_option( "button_label" ), get_the_title( get_option( "iwq_quote_page_id" ) ), iwq_get_status_label( "iwq-accepted" ) );' );
		check( 'volver a «presupuesto» lo deja como estaba', back.join() === 'Solicitar presupuesto,Solicitar presupuesto,Presupuesto aceptado', back.join() );
	},

	async tareas() {
		const box = mailbox();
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
		const m = box();
		check( 'vence el antiguo aunque haya más de cien después', r.old === 'iwq-expired', r.old );
		check( 'no vencen los que siguen vigentes', r.late === 'iwq-pending' && r.never === 'iwq-pending', JSON.stringify( r ) );
		check( 'solo se recuerda una vez al que está por vencer', m.length === 1 && m[ 0 ].message.includes( String( r.soon ) ), `${ m.length } correos` );
	},
};

// Los que cambian ajustes o borran pedidos van solos, al final.
const together = [ [ 'valoracion' ], [ 'pago', 'envio' ], [ 'ficha', 'ocultos', 'datos' ], [ 'lista', 'solicitud' ], [ 'seguro' ], [ 'panel', 'publica', 'respuesta' ] ];
const alone = [ [ 'ajustes', 'palabra', 'tareas' ] ];
const start = Date.now();
fs.rmSync( MAIL, { force: true } );
for ( const stage of [ together, alone ] ) {
	await Promise.all( stage.map( async ( chain ) => {
		for ( const name of chain.filter( ( n ) => ! only || only.includes( n ) ) ) {
			const began = Date.now();
			try { await groups[ name ](); } catch ( e ) { check( `${ name }: la prueba terminó`, false, `${ e.message.split( '\n' )[ 0 ].slice( 0, 200 ) } ${ e.stack.split( '\n' ).find( ( l ) => l.includes( 'flow.mjs' ) ) || '' } ${ ( e.stderr || e.stdout || '' ).slice( -400 ) }` ); }
			if ( process.env.TIMES ) { console.log( `     ${ name }: ${ Math.round( ( Date.now() - began ) / 1000 ) } s` ); }
		}
	} ) );
}
check( 'sin errores de JavaScript del plugin', errors.length === 0, errors.join( ' | ' ) );
await browser.close();
const ok = results.filter( Boolean ).length;
console.log( `\n${ ok }/${ results.length } comprobaciones correctas en ${ Math.round( ( Date.now() - start ) / 1000 ) } s` );
process.exit( ok === results.length ? 0 : 1 );
