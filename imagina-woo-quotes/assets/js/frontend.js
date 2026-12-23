/**
 * Imagina Woo Quotes — front.
 *
 * Sin dependencias: ni jQuery ni ninguna librería. Todo el estado del
 * servidor llega en `iwqData`; el contador se refleja en localStorage para
 * que las páginas cacheadas puedan pintarlo sin una petición de red.
 */
( function () {
	'use strict';

	var STORAGE_KEY = 'iwq_quote_state';

	// Solo los botones que llevan un producto son «añadir a la lista». Otros
	// elementos comparten la clase por estilo (enviar, aceptar, enlaces) y no
	// deben tocarse.
	var ADD_SELECTOR = '.iwq-add-button[data-product-id]';

	var settings = window.iwqData || {};
	var i18n = settings.i18n || {};

	/* ------------------------------------------------------------------
	 * Utilidades
	 * --------------------------------------------------------------- */

	/**
	 * Construye la URL de un endpoint AJAX de WooCommerce.
	 *
	 * @param {string} action Nombre de la acción.
	 * @return {string} URL completa.
	 */
	function endpoint( action ) {
		return ( settings.ajaxUrl || '' ).replace( '%%endpoint%%', action );
	}

	/**
	 * Indica si la respuesta es un rechazo por nonce caducado.
	 *
	 * @param {Object} json Respuesta del servidor.
	 * @return {boolean}
	 */
	function isStaleNonce( json ) {
		return !! ( json && ! json.success && json.data && json.data.code === 'nonce' );
	}

	/**
	 * Pide un nonce nuevo al servidor.
	 *
	 * Una página servida desde caché puede llevar un nonce de hace horas o
	 * días; en vez de pedir al cliente que recargue, se renueva y se repite
	 * la acción.
	 *
	 * @return {Promise<string>} Nonce nuevo.
	 */
	function refreshNonce() {
		return fetch( endpoint( 'iwq_nonce' ), {
			method: 'POST',
			credentials: 'same-origin',
			headers: { 'X-Requested-With': 'XMLHttpRequest' }
		} )
			.then( function ( response ) {
				return response.json();
			} )
			.then( function ( json ) {
				if ( ! json.success || ! json.data || ! json.data.nonce ) {
					throw new Error( i18n.error );
				}

				settings.nonce = json.data.nonce;

				return settings.nonce;
			} );
	}

	/**
	 * Envía un FormData al servidor y, si el nonce caducó, lo renueva y
	 * repite el envío una vez.
	 *
	 * @param {string}   action Acción de WooCommerce.
	 * @param {FormData} body   Cuerpo de la petición.
	 * @return {Promise<{response: Response, json: Object}>}
	 */
	function send( action, body ) {
		body.set( 'nonce', settings.nonce );

		return fetch( endpoint( action ), {
			method: 'POST',
			body: body,
			credentials: 'same-origin',
			headers: { 'X-Requested-With': 'XMLHttpRequest' }
		} )
			.then( function ( response ) {
				return response.json().then( function ( json ) {
					return { response: response, json: json };
				} );
			} )
			.then( function ( result ) {
				if ( ! isStaleNonce( result.json ) ) {
					return result;
				}

				return refreshNonce().then( function () {
					body.set( 'nonce', settings.nonce );

					return fetch( endpoint( action ), {
						method: 'POST',
						body: body,
						credentials: 'same-origin',
						headers: { 'X-Requested-With': 'XMLHttpRequest' }
					} ).then( function ( response ) {
						return response.json().then( function ( json ) {
							return { response: response, json: json };
						} );
					} );
				} );
			} );
	}

	/**
	 * Envía una petición al servidor.
	 *
	 * @param {string} action Acción de WooCommerce.
	 * @param {Object} data   Pares clave/valor a enviar.
	 * @return {Promise<Object>} Cuerpo `data` de la respuesta.
	 */
	function post( action, data ) {
		var body = new FormData();

		Object.keys( data || {} ).forEach( function ( key ) {
			var value = data[ key ];

			if ( value === null || value === undefined ) {
				return;
			}

			if ( typeof value === 'object' && ! ( value instanceof File ) ) {
				Object.keys( value ).forEach( function ( sub ) {
					body.append( key + '[' + sub + ']', value[ sub ] );
				} );
				return;
			}

			body.append( key, value );
		} );

		return send( action, body ).then( function ( result ) {
			var json = result.json;

			if ( ! result.response.ok || ! json.success ) {
				var error = new Error( ( json.data && json.data.message ) || i18n.error );
				error.data = json.data || {};
				throw error;
			}

			return json.data;
		} );
	}

	var lastChange = Promise.resolve();

	/**
	 * Envía un cambio de la lista cuando termine el anterior.
	 *
	 * La sesión de WooCommerce se guarda entera en cada petición: dos cambios
	 * a la vez se pisarían y uno de los dos se perdería.
	 *
	 * @param {string} action Acción de WooCommerce.
	 * @param {Object} data   Pares clave/valor a enviar.
	 * @return {Promise<Object>} Cuerpo `data` de la respuesta.
	 */
	function change( action, data ) {
		var request = lastChange.then( function () {
			return post( action, data );
		} );

		lastChange = request.catch( function () {} );

		return request;
	}

	/**
	 * Lee el estado guardado en el navegador.
	 *
	 * @return {{count: number, ids: number[]}} Estado conocido.
	 */
	function readState() {
		try {
			return JSON.parse( localStorage.getItem( STORAGE_KEY ) ) || { count: 0, ids: [] };
		} catch ( e ) {
			return { count: 0, ids: [] };
		}
	}

	/**
	 * Guarda el estado en el navegador.
	 *
	 * @param {Object} state Estado a persistir.
	 */
	function writeState( state ) {
		try {
			localStorage.setItem( STORAGE_KEY, JSON.stringify( state ) );
		} catch ( e ) {
			// Modo privado o almacenamiento lleno: seguimos sin persistir.
		}
	}

	/* ------------------------------------------------------------------
	 * Avisos accesibles
	 * --------------------------------------------------------------- */

	var liveRegion = null;

	/**
	 * Muestra un aviso flotante y lo anuncia a los lectores de pantalla.
	 *
	 * @param {string} message Texto del aviso.
	 * @param {string} type    `success` o `error`.
	 */
	function notify( message, type ) {
		if ( ! liveRegion ) {
			liveRegion = document.createElement( 'div' );
			liveRegion.className = 'iwq-toasts';
			liveRegion.setAttribute( 'role', 'status' );
			liveRegion.setAttribute( 'aria-live', 'polite' );
			document.body.appendChild( liveRegion );
		}

		var toast = document.createElement( 'div' );

		toast.className = 'iwq-toast iwq-toast--' + ( type || 'success' );
		toast.textContent = message;
		liveRegion.appendChild( toast );

		// Forzamos un reflow para que la transición de entrada se ejecute.
		void toast.offsetWidth;
		toast.classList.add( 'is-visible' );

		setTimeout( function () {
			toast.classList.remove( 'is-visible' );
			toast.addEventListener( 'transitionend', function () {
				toast.remove();
			}, { once: true } );
		}, 4000 );
	}

	/* ------------------------------------------------------------------
	 * Contador y botones
	 * --------------------------------------------------------------- */

	/**
	 * Refleja el estado actual en los contadores y botones de la página.
	 *
	 * @param {Object} state Estado con `count` e `ids`.
	 */
	function syncUI( state ) {
		document.querySelectorAll( '.iwq-count' ).forEach( function ( node ) {
			node.textContent = state.count;
			node.hidden = state.count === 0;
		} );

		// Contador del título y subtotal del panel, como el mini carrito.
		var quantity = typeof state.quantity === 'number' ? state.quantity : state.count;

		document.querySelectorAll( '.iwq-drawer__count' ).forEach( function ( node ) {
			node.textContent = quantity === 1 ? i18n.countOne : String( i18n.countMany || '(%d)' ).replace( '%d', quantity );
			node.hidden = ! state.count;
		} );

		if ( typeof state.total === 'string' ) {
			document.querySelectorAll( '.iwq-drawer__subtotal' ).forEach( function ( node ) {
				node.hidden = state.total === '';
				node.querySelector( '.iwq-drawer__subtotal-value' ).innerHTML = state.total;
			} );

			// Fila de total de la página de solicitud.
			document.querySelectorAll( '.iwq-cart-total' ).forEach( function ( node ) {
				node.hidden = state.total === '';
			} );

			document.querySelectorAll( '.iwq-cart-total__value' ).forEach( function ( node ) {
				node.innerHTML = state.total;
			} );
		}

		refreshEmptyState( state.count );

		syncButtons( state );
	}

	/**
	 * Marca los botones de los productos que ya están en la lista.
	 *
	 * @param {Object} state Estado con `ids`.
	 */
	function syncButtons( state ) {
		document.querySelectorAll( ADD_SELECTOR ).forEach( function ( button ) {
			setButtonAdded( button, isInList( button, state.ids ) );
		} );
	}

	/**
	 * Indica si lo que añadiría un botón ya está en la lista.
	 *
	 * En un producto con variaciones cuenta la elegida: tener la mesa de
	 * 120 cm no impide pedir también la de 180.
	 *
	 * @param {HTMLElement} button Botón.
	 * @param {number[]}    ids    Productos y variaciones de la lista.
	 * @return {boolean}
	 */
	function isInList( button, ids ) {
		var form = findCartForm( button );
		var variation = form && form.querySelector( '[name="variation_id"]' );
		var id = variation ? variation.value : button.dataset.productId;

		return ids.indexOf( parseInt( id, 10 ) ) !== -1;
	}

	/**
	 * Cambia un botón entre «añadir» y «ya añadido».
	 *
	 * @param {HTMLElement} button Botón.
	 * @param {boolean}     added  Si el producto está en la lista.
	 */
	function setButtonAdded( button, added ) {
		var label = button.querySelector( '.iwq-add-button__label' ) || button;

		button.classList.toggle( 'is-added', added );
		label.textContent = added ? i18n.added : ( button.dataset.label || i18n.add );

		if ( added ) {
			button.setAttribute( 'href', settings.quoteUrl || '#' );
		}
	}

	var CART_FORM_SELECTOR = 'form.cart, form.wc-block-add-to-cart-with-options';

	/**
	 * Indica si un formulario de compra es el de un producto concreto.
	 *
	 * @param {HTMLFormElement} form      Formulario.
	 * @param {string}          productId ID del producto.
	 * @return {boolean}
	 */
	function isFormOf( form, productId ) {
		if ( form.dataset.product_id ) {
			return form.dataset.product_id === productId;
		}

		var field = form.querySelector( '[name="product_id"]' ) || form.querySelector( '[name="add-to-cart"]' );

		return !! field && field.value === productId;
	}

	/**
	 * Busca el formulario de compra que corresponde a un botón.
	 *
	 * WooCommerce pinta el botón después de cerrar el formulario, así que no
	 * basta con mirar hacia arriba: se recorre la página desde el botón hacia
	 * fuera y se toma el formulario más cercano de ese mismo producto. Así no
	 * se confunde con el de un producto relacionado ni con una copia fija al
	 * pie de la pantalla.
	 *
	 * @param {HTMLElement} button Botón pulsado.
	 * @return {HTMLFormElement|null}
	 */
	function findCartForm( button ) {
		var inside = button.closest( CART_FORM_SELECTOR );

		if ( inside ) {
			return inside;
		}

		for ( var node = button.parentElement; node; node = node.parentElement ) {
			var forms = node.querySelectorAll( CART_FORM_SELECTOR );

			for ( var i = 0; i < forms.length; i++ ) {
				if ( isFormOf( forms[ i ], button.dataset.productId ) ) {
					return forms[ i ];
				}
			}
		}

		return null;
	}

	/**
	 * Añade un producto a la lista.
	 *
	 * @param {HTMLElement} button Botón pulsado.
	 */
	function addToQuote( button ) {
		if ( button.classList.contains( 'is-loading' ) ) {
			return;
		}

		// Si ya está en la lista, el botón hace de enlace a la página.
		if ( settings.quoteUrl && isInList( button, readState().ids ) ) {
			window.location.href = settings.quoteUrl;
			return;
		}

		var form = findCartForm( button );
		// Un producto que no se puede comprar no tiene formulario: la cantidad
		// la pone el propio plugin junto al botón.
		var own = button.closest( '.iwq-single' );
		// Un producto agrupado usa `quantity[ID]` para cada hijo: esas
		// cantidades no son la del producto y se dejan fuera.
		var quantityInput = form ? form.querySelector( '[name="quantity"]' ) : own && own.querySelector( '[name="iwq_quantity"]' );
		var variationInput = form && form.querySelector( '[name="variation_id"]' );

		var payload = {
			product_id: button.dataset.productId,
			quantity: quantityInput ? quantityInput.value : 1,
			variation_id: variationInput ? variationInput.value : 0,
			with_html: opensDrawer() ? 1 : null
		};

		// Recogemos los atributos elegidos de un producto variable.
		if ( form ) {
			form.querySelectorAll( '[name^="attribute_"]' ).forEach( function ( input ) {
				payload[ 'variation[' + input.name + ']' ] = input.value;
			} );
		}

		button.classList.add( 'is-loading' );
		button.setAttribute( 'aria-busy', 'true' );

		change( 'iwq_add_item', payload )
			.then( function ( data ) {
				writeState( { count: data.count, ids: data.ids } );
				syncUI( data );
				notify( i18n.itemAdded, 'success' );

				if ( settings.redirect && settings.quoteUrl ) {
					window.location.href = settings.quoteUrl;
					return;
				}

				if ( opensDrawer() ) {
					openDrawer( data );
				}
			} )
			.catch( function ( error ) {
				// Falta elegir la variación. Desde el catálogo no se puede, así
				// que llevamos a la ficha, como hace WooCommerce.
				if ( error.data && error.data.code === 'options' && ! form && error.data.url ) {
					window.location.href = error.data.url;
					return;
				}

				notify( error.message || i18n.error, 'error' );
			} )
			.finally( function () {
				button.classList.remove( 'is-loading' );
				button.removeAttribute( 'aria-busy' );
			} );
	}

	/* ------------------------------------------------------------------
	 * Panel lateral
	 * --------------------------------------------------------------- */

	var drawer = null;
	var lastFocused = null;

	/**
	 * Indica si al añadir un producto se abre el panel.
	 *
	 * @return {boolean}
	 */
	function opensDrawer() {
		return !! settings.openAfterAdd && ! settings.redirect && !! document.getElementById( 'iwq-drawer' );
	}

	/**
	 * Abre el panel lateral con el contenido recibido o, si no lo hay, lo pide.
	 *
	 * @param {Object} [data] Respuesta del servidor que ya trae el contenido.
	 */
	function openDrawer( data ) {
		drawer = drawer || document.getElementById( 'iwq-drawer' );

		if ( ! drawer ) {
			if ( settings.quoteUrl ) {
				window.location.href = settings.quoteUrl;
			}
			return;
		}

		lastFocused = document.activeElement;

		drawer.hidden = false;
		document.body.classList.add( 'iwq-drawer-open' );

		// Un reflow antes de añadir la clase permite animar la entrada.
		void drawer.offsetWidth;
		drawer.classList.add( 'is-open' );

		if ( data && typeof data.html === 'string' ) {
			fillDrawer( data );
		} else {
			loadDrawerContent();
		}

		var closeButton = drawer.querySelector( '.iwq-drawer__close' );

		if ( closeButton ) {
			closeButton.focus();
		}

		document.addEventListener( 'keydown', onDrawerKeydown );
	}

	/**
	 * Cierra el panel lateral y devuelve el foco a su origen.
	 */
	function closeDrawer() {
		if ( ! drawer || drawer.hidden ) {
			return;
		}

		drawer.classList.remove( 'is-open' );
		document.body.classList.remove( 'iwq-drawer-open' );
		document.removeEventListener( 'keydown', onDrawerKeydown );

		var hide = function () {
			drawer.hidden = true;
		};

		// Esperamos a que termine la animación, con un tope por si el
		// usuario ha desactivado las transiciones.
		var panel = drawer.querySelector( '.iwq-drawer__panel' );

		if ( panel && window.getComputedStyle( panel ).transitionDuration !== '0s' ) {
			panel.addEventListener( 'transitionend', hide, { once: true } );
		} else {
			hide();
		}

		if ( lastFocused ) {
			lastFocused.focus();
			lastFocused = null;
		}
	}

	/**
	 * Gestiona Escape y el ciclo de tabulación dentro del panel.
	 *
	 * @param {KeyboardEvent} event Evento de teclado.
	 */
	function onDrawerKeydown( event ) {
		if ( event.key === 'Escape' ) {
			closeDrawer();
			return;
		}

		if ( event.key !== 'Tab' ) {
			return;
		}

		// Solo lo que se ve: el panel guarda a la vez el pie y el aviso de
		// lista vacía, y uno de los dos está siempre oculto.
		var focusables = Array.prototype.filter.call(
			drawer.querySelectorAll( 'a[href]:not([tabindex="-1"]), button:not([disabled]), input:not([disabled]), select, textarea, [tabindex="0"]' ),
			function ( node ) {
				return node.getClientRects().length > 0;
			}
		);

		if ( ! focusables.length ) {
			return;
		}

		var first = focusables[ 0 ];
		var last = focusables[ focusables.length - 1 ];

		if ( event.shiftKey && document.activeElement === first ) {
			event.preventDefault();
			last.focus();
		} else if ( ! event.shiftKey && document.activeElement === last ) {
			event.preventDefault();
			first.focus();
		}
	}

	/**
	 * Pone en el panel el contenido que trae una respuesta del servidor.
	 *
	 * @param {Object} data Respuesta con `html` y el estado de la lista.
	 */
	function fillDrawer( data ) {
		drawer.querySelector( '.iwq-drawer__body' ).innerHTML = data.html || '';
		writeState( { count: data.count, ids: data.ids } );
		syncUI( data );
	}

	/**
	 * Pide al servidor el contenido del panel.
	 */
	function loadDrawerContent() {
		var body = drawer.querySelector( '.iwq-drawer__body' );

		if ( ! body ) {
			return;
		}

		body.setAttribute( 'aria-busy', 'true' );

		change( 'iwq_get_list', {} )
			.then( fillDrawer )
			.catch( function () {
				body.textContent = i18n.error;
				notify( i18n.error, 'error' );
			} )
			.finally( function () {
				body.removeAttribute( 'aria-busy' );
			} );
	}

	/* ------------------------------------------------------------------
	 * Operaciones sobre la lista
	 * --------------------------------------------------------------- */

	/**
	 * Quita una línea de la lista.
	 *
	 * @param {HTMLElement} button Botón de eliminar.
	 */
	function removeItem( button ) {
		var row = button.closest( '[data-item-key]' );

		if ( ! row ) {
			return;
		}

		row.classList.add( 'is-removing' );
		clearTimeout( quantityTimers[ row.dataset.itemKey ] );
		delete quantityTimers[ row.dataset.itemKey ];

		change( 'iwq_remove_item', { key: row.dataset.itemKey } )
			.then( function ( data ) {
				var next = getFocusAfterRemoving( row );

				// La misma línea puede estar en la página y en el panel.
				getRows( row.dataset.itemKey ).forEach( function ( node ) {
					node.remove();
				} );

				writeState( { count: data.count, ids: data.ids } );
				syncUI( data );
				notify( i18n.itemRemoved, 'success' );

				if ( next ) {
					next.focus();
				}
			} )
			.catch( function ( error ) {
				row.classList.remove( 'is-removing' );
				notify( error.message || i18n.error, 'error' );
			} );
	}

	/**
	 * Filas que muestran una misma línea de la lista.
	 *
	 * @param {string} key Clave de la línea.
	 * @return {HTMLElement[]}
	 */
	function getRows( key ) {
		return Array.prototype.filter.call( document.querySelectorAll( '[data-item-key]' ), function ( node ) {
			return node.dataset.itemKey === key;
		} );
	}

	/**
	 * Decide dónde dejar el foco al desaparecer una fila.
	 *
	 * Sin esto, quien usa teclado o lector de pantalla vuelve al principio de
	 * la página cada vez que quita un producto.
	 *
	 * @param {HTMLElement} row Fila que se va a quitar.
	 * @return {HTMLElement|null} Null si el foco no estaba en la fila.
	 */
	function getFocusAfterRemoving( row ) {
		if ( ! row.contains( document.activeElement ) ) {
			return null;
		}

		var rows = Array.prototype.slice.call( row.parentElement.querySelectorAll( '[data-item-key]' ) );
		var index = rows.indexOf( row );
		var near = rows[ index + 1 ] || rows[ index - 1 ];

		if ( near ) {
			return near.querySelector( '.iwq-remove-item' );
		}

		var scope = row.closest( '.iwq-drawer, .iwq-quote-page' );

		return scope && scope.querySelector( '.iwq-empty a' );
	}

	/**
	 * Botones más y menos del control de cantidad del panel.
	 *
	 * @param {HTMLElement} button Botón pulsado.
	 */
	function stepQuantity( button ) {
		var wrap = button.closest( '.iwq-qty' );
		var input = wrap && wrap.querySelector( '.iwq-quantity' );

		if ( ! input ) {
			return;
		}

		var value = parseInt( input.value, 10 ) || 1;
		var min = parseInt( input.min, 10 ) || 1;
		var max = parseInt( input.max, 10 ) || Infinity;

		value += button.classList.contains( 'iwq-qty__button--minus' ) ? -1 : 1;
		value = Math.min( max, Math.max( min, value ) );

		if ( String( value ) === input.value ) {
			return;
		}

		input.value = value;
		input.dispatchEvent( new Event( 'change', { bubbles: true } ) );
	}

	// Un temporizador por línea: cambiar una no cancela lo pendiente en otra.
	var quantityTimers = {};
	// Última cantidad enviada de cada línea, mientras el servidor contesta.
	var quantitiesSent = {};

	/**
	 * Guarda la nueva cantidad de una línea, agrupando pulsaciones seguidas.
	 *
	 * @param {HTMLElement} input Campo de cantidad.
	 */
	function updateQuantity( input ) {
		var row = input.closest( '[data-item-key]' );

		if ( ! row ) {
			return;
		}

		var key = row.dataset.itemKey;

		clearTimeout( quantityTimers[ key ] );
		delete quantityTimers[ key ];

		// Vacía o a cero es alguien a medio escribir.
		if ( ! ( parseInt( input.value, 10 ) > 0 ) ) {
			return;
		}

		quantityTimers[ key ] = setTimeout( function () {
			saveQuantity( key, input );
		}, 500 );
	}

	/**
	 * Envía al servidor la cantidad de una línea y refleja la que ha quedado.
	 *
	 * @param {string}      key   Clave de la línea.
	 * @param {HTMLElement} input Campo de cantidad.
	 */
	function saveQuantity( key, input ) {
		var sent = input.value;

		clearTimeout( quantityTimers[ key ] );
		delete quantityTimers[ key ];

		// El mismo cambio llega por varios eventos: el del navegador, el de
		// jQuery y el de salir de la casilla.
		if ( sent === ( quantitiesSent[ key ] || input.defaultValue ) ) {
			return;
		}

		quantitiesSent[ key ] = sent;

		change( 'iwq_update_item', { key: key, quantity: sent } )
			.then( function ( data ) {
				var saved = String( data.item_quantity || sent );
				var isLast = quantitiesSent[ key ] === sent && ! quantityTimers[ key ];

				if ( isLast ) {
					delete quantitiesSent[ key ];
				}

				writeState( { count: data.count, ids: data.ids } );
				syncUI( data );

				getRows( key ).forEach( function ( row ) {
					var field = row.querySelector( '.iwq-quantity' );
					// El HTML viene de wc_price() en nuestro propio endpoint.
					var subtotal = row.querySelector( '.iwq-line-subtotal' );

					if ( field && isLast ) {
						field.defaultValue = saved;
						field.value = saved;
					}

					if ( subtotal && data.subtotal ) {
						subtotal.innerHTML = data.subtotal;
					}
				} );

				if ( saved !== sent ) {
					notify( i18n.quantityLimited.replace( '%d', saved ), 'success' );
				}
			} )
			.catch( function ( error ) {
				delete quantitiesSent[ key ];
				input.value = input.defaultValue;
				notify( error.message || i18n.error, 'error' );
			} );
	}

	/**
	 * Envía ya las cantidades que estaban esperando y avisa cuando acaben.
	 *
	 * @return {Promise} Se resuelve cuando no queda ningún cambio en marcha.
	 */
	function flushQuantities() {
		Object.keys( quantityTimers ).forEach( function ( key ) {
			getRows( key ).some( function ( row ) {
				var field = row.querySelector( '.iwq-quantity' );

				if ( field && field.value !== field.defaultValue ) {
					saveQuantity( key, field );
					return true;
				}

				return false;
			} );
		} );

		return lastChange;
	}

	/**
	 * Vacía la lista tras confirmarlo con el usuario.
	 */
	function clearList() {
		if ( ! window.confirm( i18n.confirmClear ) ) {
			return;
		}

		change( 'iwq_clear_list', {} )
			.then( function () {
				emptyList();

				var shop = document.querySelector( '.iwq-quote-page .iwq-empty a' );

				if ( shop ) {
					shop.focus();
				}
			} )
			.catch( function ( error ) {
				notify( error.message || i18n.error, 'error' );
			} );
	}

	/**
	 * Deja toda la página como corresponde a una lista vacía.
	 */
	function emptyList() {
		document.querySelectorAll( '[data-item-key]' ).forEach( function ( row ) {
			row.remove();
		} );

		quantityTimers = {};
		writeState( { count: 0, ids: [] } );
		syncUI( { count: 0, ids: [], quantity: 0, total: '' } );
	}

	/**
	 * Muestra el mensaje de lista vacía cuando corresponde.
	 *
	 * @param {number} count Número de líneas restantes.
	 */
	function refreshEmptyState( count ) {
		document.querySelectorAll( '.iwq-empty' ).forEach( function ( node ) {
			node.hidden = count > 0;
		} );

		document.querySelectorAll( '.iwq-has-items' ).forEach( function ( node ) {
			node.hidden = count === 0;
		} );
	}

	/* ------------------------------------------------------------------
	 * Formulario de solicitud
	 * --------------------------------------------------------------- */

	/**
	 * Envía el formulario de solicitud por AJAX.
	 *
	 * @param {HTMLFormElement} form Formulario.
	 */
	function submitForm( form ) {
		var button = form.querySelector( '[type="submit"]' );
		var body = new FormData( form );

		clearFormErrors( form );

		// Sin desactivarlo: un botón desactivado pierde el foco.
		if ( button.classList.contains( 'is-loading' ) ) {
			return;
		}

		button.classList.add( 'is-loading' );
		button.setAttribute( 'aria-busy', 'true' );

		// Una cantidad recién escrita tiene que llegar antes que la solicitud.
		flushQuantities()
			.then( function () {
				return getRecaptchaToken( form );
			} )
			.then( function ( token ) {
				if ( token ) {
					body.set( 'iwq_recaptcha_token', token );
				}

				return send( 'iwq_submit_request', body );
			} )
			.then( function ( result ) {
				var json = result.json;

				if ( ! json.success ) {
					showFormErrors( form, json.data || {} );
					resetRecaptcha( form );
					return;
				}

				writeState( { count: 0, ids: [] } );

				if ( json.data.redirect ) {
					window.location.href = json.data.redirect;
					return;
				}

				showRequestSent( form, json.data );
			} )
			.catch( function () {
				notify( i18n.error, 'error' );
				resetRecaptcha( form );
			} )
			.finally( function () {
				button.classList.remove( 'is-loading' );
				button.removeAttribute( 'aria-busy' );
			} );
	}

	/**
	 * Convierte la página de solicitud en la confirmación del envío.
	 *
	 * @param {HTMLFormElement} form Formulario enviado.
	 * @param {Object}          data Respuesta con `message` y `view_url`.
	 */
	function showRequestSent( form, data ) {
		var page = form.closest( '.iwq-quote-page' );
		var wrap = form.closest( '.iwq-quote-page__form' ) || form;
		var box = replaceWithMessage( wrap, data.message );

		// El mensaje debe seguir a la vista aunque la lista ya esté vacía, y
		// sin el aviso de que no hay productos.
		wrap.classList.remove( 'iwq-has-items' );

		if ( page ) {
			page.classList.remove( 'iwq-quote-page--columns' );
			page.querySelectorAll( '.iwq-empty' ).forEach( function ( node ) {
				node.remove();
			} );
		}

		if ( data.view_url ) {
			var link = document.createElement( 'a' );

			link.href = data.view_url;
			link.textContent = i18n.viewRequest;
			box.appendChild( document.createElement( 'br' ) );
			box.appendChild( link );
		}

		emptyList();
		box.focus();
		box.scrollIntoView( { block: 'center' } );
	}

	/**
	 * Sustituye el contenido de un formulario por un mensaje de éxito.
	 *
	 * Se usa `textContent` en lugar de `innerHTML`: aunque el mensaje viene de
	 * un ajuste del administrador, un texto nunca debe interpretarse como
	 * marcado.
	 *
	 * @param {HTMLElement} form    Formulario.
	 * @param {string}      message Texto a mostrar.
	 * @return {HTMLElement} Caja del mensaje.
	 */
	function replaceWithMessage( form, message ) {
		var box = document.createElement( 'div' );

		box.className = 'iwq-success';
		box.setAttribute( 'role', 'status' );
		box.tabIndex = -1;
		box.textContent = message;

		form.replaceChildren( box );

		return box;
	}

	/**
	 * Borra los mensajes de error de una validación anterior.
	 *
	 * @param {HTMLFormElement} form Formulario.
	 */
	function clearFormErrors( form ) {
		form.querySelectorAll( '.iwq-field--error' ).forEach( function ( field ) {
			field.classList.remove( 'iwq-field--error' );
		} );

		form.querySelectorAll( '.iwq-field__error' ).forEach( function ( node ) {
			node.remove();
		} );

		form.querySelectorAll( '[aria-invalid]' ).forEach( function ( control ) {
			control.removeAttribute( 'aria-invalid' );
			setDescription( control, control.dataset.iwqDescribedby || '' );
		} );
	}

	/**
	 * Cambia los textos que describen un control para el lector de pantalla.
	 *
	 * @param {HTMLElement} control Control del formulario.
	 * @param {string}      ids     Identificadores separados por espacios.
	 */
	function setDescription( control, ids ) {
		if ( ids ) {
			control.setAttribute( 'aria-describedby', ids );
		} else {
			control.removeAttribute( 'aria-describedby' );
		}
	}

	/**
	 * Pinta los errores devueltos por el servidor junto a cada campo.
	 *
	 * @param {HTMLFormElement} form Formulario.
	 * @param {Object}          data Respuesta de error.
	 */
	function showFormErrors( form, data ) {
		var errors = data.errors || {};
		var firstField = null;

		// En el orden en que se ven, no en el que los devuelve el servidor.
		form.querySelectorAll( '[data-field]' ).forEach( function ( field ) {
			var id = field.dataset.field;
			var controls = field.querySelectorAll( 'input, select, textarea' );

			if ( ! errors[ id ] || ! controls.length ) {
				return;
			}

			field.classList.add( 'iwq-field--error' );

			var message = document.createElement( 'span' );

			message.id = 'iwq-field-' + id + '-error';
			message.className = 'iwq-field__error';
			message.textContent = errors[ id ];
			field.appendChild( message );

			// El lector de pantalla lee el error al llegar al campo.
			controls.forEach( function ( control ) {
				var previous = control.getAttribute( 'aria-describedby' ) || '';

				control.dataset.iwqDescribedby = previous;
				control.setAttribute( 'aria-invalid', 'true' );
				setDescription( control, ( message.id + ' ' + previous ).trim() );
			} );

			firstField = firstField || controls[ 0 ];
		} );

		if ( firstField ) {
			firstField.focus( { preventScroll: true } );
			firstField.closest( '.iwq-field' ).scrollIntoView( { block: 'center' } );
			notify( data.message || i18n.error, 'error' );
		} else if ( data.message ) {
			notify( data.message, 'error' );
		}
	}

	/**
	 * Obtiene el token de reCAPTCHA v3, si está configurado.
	 *
	 * @param {HTMLFormElement} form Formulario.
	 * @return {Promise<string>} Token, o cadena vacía.
	 */
	function getRecaptchaToken( form ) {
		var holder = form.querySelector( '.iwq-recaptcha-token' );

		if ( ! holder || ! window.grecaptcha || ! window.grecaptcha.execute ) {
			return Promise.resolve( '' );
		}

		return new Promise( function ( resolve ) {
			window.grecaptcha.ready( function () {
				window.grecaptcha
					.execute( holder.dataset.sitekey, { action: 'iwq_quote' } )
					.then( resolve )
					.catch( function () {
						resolve( '' );
					} );
			} );
		} );
	}

	/**
	 * Prepara la casilla de reCAPTCHA v2 para otro intento: cada respuesta
	 * sirve una sola vez, también cuando el envío falla por otro campo.
	 *
	 * @param {HTMLFormElement} form Formulario.
	 */
	function resetRecaptcha( form ) {
		if ( form.querySelector( '.g-recaptcha' ) && window.grecaptcha && window.grecaptcha.reset ) {
			window.grecaptcha.reset();
		}
	}

	/* ------------------------------------------------------------------
	 * Contraoferta
	 * --------------------------------------------------------------- */

	/**
	 * Envía una contraoferta desde la vista del pedido.
	 *
	 * @param {HTMLFormElement} form Formulario de contraoferta.
	 */
	function submitCounterOffer( form ) {
		var button = form.querySelector( '[type="submit"]' );

		if ( button ) {
			button.disabled = true;
		}

		post( 'iwq_counter_offer', {
			order_id: form.dataset.orderId,
			token: form.dataset.token,
			offer: ( form.querySelector( '[name="iwq_offer"]' ) || {} ).value || '',
			message: ( form.querySelector( '[name="iwq_message"]' ) || {} ).value || ''
		} )
			.then( function ( data ) {
				replaceWithMessage( form, data.message ).focus();
			} )
			.catch( function ( error ) {
				notify( error.message || i18n.error, 'error' );

				if ( button ) {
					button.disabled = false;
				}
			} );
	}

	/* ------------------------------------------------------------------
	 * Arranque
	 * --------------------------------------------------------------- */

	/**
	 * Engancha los manejadores por delegación, así funcionan también con
	 * el contenido que llega por AJAX.
	 */
	function init() {
		var page = document.querySelector( '[data-iwq-state]' );

		// La página de solicitud nunca se sirve desde caché y trae la lista
		// real. El recuerdo del navegador puede estar vacío (carrito pasado a
		// presupuesto, otro dispositivo) o ser viejo (sesión caducada).
		if ( page ) {
			try {
				var state = JSON.parse( page.dataset.iwqState );

				writeState( { count: state.count, ids: state.ids } );
			} catch ( e ) {
				// Sin estado legible, vale el del navegador.
			}
		}

		syncUI( readState() );

		document.addEventListener( 'click', function ( event ) {
			var target = event.target;

			var add = target.closest( ADD_SELECTOR );

			if ( add ) {
				event.preventDefault();
				addToQuote( add );
				return;
			}

			if ( target.closest( '.iwq-open-drawer' ) ) {
				event.preventDefault();
				openDrawer();
				return;
			}

			if ( target.closest( '.iwq-drawer__close' ) || target.closest( '.iwq-drawer__overlay' ) ) {
				event.preventDefault();
				closeDrawer();
				return;
			}

			var step = target.closest( '.iwq-qty__button' );

			if ( step ) {
				event.preventDefault();
				stepQuantity( step );
				return;
			}

			if ( target.closest( '.iwq-drawer__continue' ) ) {
				event.preventDefault();
				closeDrawer();
				return;
			}

			// Salir hacia la página de solicitud justo después de cambiar una
			// cantidad no debe dejarla sin guardar.
			var leave = target.closest( '.iwq-drawer__submit' );

			if ( leave && Object.keys( quantityTimers ).length ) {
				event.preventDefault();
				flushQuantities().then( function () {
					window.location.href = leave.href;
				} );
				return;
			}

			var remove = target.closest( '.iwq-remove-item' );

			if ( remove ) {
				event.preventDefault();
				removeItem( remove );
				return;
			}

			if ( target.closest( '.iwq-clear-list' ) ) {
				event.preventDefault();
				clearList();
			}
		} );

		// Las aspas de la tabla son enlaces con papel de botón, como en el
		// carrito: un botón también responde a la barra espaciadora.
		document.addEventListener( 'keydown', function ( event ) {
			if ( event.key === ' ' && event.target.matches( 'a.iwq-remove-item' ) ) {
				event.preventDefault();
				removeItem( event.target );
			}
		} );

		document.addEventListener( 'change', function ( event ) {
			if ( ! event.target.matches( '.iwq-quantity' ) ) {
				return;
			}

			// Al salir de una casilla vacía vuelve la cantidad guardada.
			if ( ! ( parseInt( event.target.value, 10 ) > 0 ) ) {
				event.target.value = event.target.defaultValue;
			}

			updateQuantity( event.target );
		} );

		// Escribir la cantidad también cuenta, sin esperar a perder el foco.
		document.addEventListener( 'input', function ( event ) {
			if ( event.target.matches( '.iwq-quantity' ) ) {
				updateQuantity( event.target );
			}
		} );

		// Muchos temas sustituyen la caja de cantidad por su propio control
		// con más y menos y anuncian el cambio con jQuery: ese evento no llega
		// a los oyentes nativos, así que lo escuchamos también por jQuery.
		if ( window.jQuery ) {
			window.jQuery( document ).on( 'change input', '.iwq-quantity', function () {
				updateQuantity( this );
			} );

			// Al elegir otra variación, el botón pasa a hablar de ella.
			window.jQuery( document ).on( 'found_variation reset_data', 'form.cart', function () {
				syncButtons( readState() );
			} );
		}

		document.addEventListener( 'submit', function ( event ) {
			if ( event.target.matches( '.iwq-request-form' ) ) {
				event.preventDefault();
				submitForm( event.target );
				return;
			}

			if ( event.target.matches( '.iwq-counter-offer-form' ) ) {
				event.preventDefault();
				submitCounterOffer( event.target );
			}
		} );

		// Otra pestaña puede haber cambiado la lista.
		window.addEventListener( 'storage', function ( event ) {
			if ( event.key === STORAGE_KEY ) {
				syncUI( readState() );
			}
		} );
	}

	if ( document.readyState === 'loading' ) {
		document.addEventListener( 'DOMContentLoaded', init );
	} else {
		init();
	}
}() );
