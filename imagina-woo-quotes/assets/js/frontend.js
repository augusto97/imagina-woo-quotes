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
	 * Envía una petición al servidor.
	 *
	 * @param {string} action Acción de WooCommerce.
	 * @param {Object} data   Pares clave/valor a enviar.
	 * @return {Promise<Object>} Cuerpo `data` de la respuesta.
	 */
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
		// Un producto agrupado usa `quantity[ID]` para cada hijo: esas
		// cantidades no son la del producto y se dejan fuera.
		var quantityInput = form && form.querySelector( '[name="quantity"]' );
		var variationInput = form && form.querySelector( '[name="variation_id"]' );

		var payload = {
			product_id: button.dataset.productId,
			quantity: quantityInput ? quantityInput.value : 1,
			variation_id: variationInput ? variationInput.value : 0
		};

		// Recogemos los atributos elegidos de un producto variable.
		if ( form ) {
			form.querySelectorAll( '[name^="attribute_"]' ).forEach( function ( input ) {
				payload[ 'variation[' + input.name + ']' ] = input.value;
			} );
		}

		button.classList.add( 'is-loading' );
		button.setAttribute( 'aria-busy', 'true' );

		post( 'iwq_add_item', payload )
			.then( function ( data ) {
				writeState( { count: data.count, ids: data.ids } );
				syncUI( data );
				notify( i18n.itemAdded, 'success' );

				if ( settings.redirect && settings.quoteUrl ) {
					window.location.href = settings.quoteUrl;
					return;
				}

				if ( settings.openAfterAdd ) {
					openDrawer();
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
	 * Abre el panel lateral y carga su contenido.
	 */
	function openDrawer() {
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

		loadDrawerContent();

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

		var focusables = drawer.querySelectorAll(
			'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex]:not([tabindex="-1"])'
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
	 * Pide al servidor el contenido del panel.
	 */
	function loadDrawerContent() {
		var body = drawer.querySelector( '.iwq-drawer__body' );

		if ( ! body ) {
			return;
		}

		body.setAttribute( 'aria-busy', 'true' );

		post( 'iwq_get_list', {} )
			.then( function ( data ) {
				body.innerHTML = data.html || '';
				writeState( { count: data.count, ids: data.ids } );
				syncUI( data );
			} )
			.catch( function () {
				body.textContent = i18n.error;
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

		post( 'iwq_remove_item', { key: row.dataset.itemKey } )
			.then( function ( data ) {
				row.remove();
				writeState( { count: data.count, ids: data.ids } );
				syncUI( data );
				notify( i18n.itemRemoved, 'success' );
			} )
			.catch( function ( error ) {
				row.classList.remove( 'is-removing' );
				notify( error.message || i18n.error, 'error' );
			} );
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

	var quantityTimer = null;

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

		clearTimeout( quantityTimer );

		quantityTimer = setTimeout( function () {
			post( 'iwq_update_item', { key: row.dataset.itemKey, quantity: input.value } )
				.then( function ( data ) {
					writeState( { count: data.count, ids: data.ids } );
					syncUI( data );

					// La tabla tipo carrito muestra el subtotal de la línea; el
					// HTML viene de wc_price() en nuestro propio endpoint.
					var subtotal = row.querySelector( '.iwq-line-subtotal' );

					if ( subtotal && data.subtotal ) {
						subtotal.innerHTML = data.subtotal;
					}
				} )
				.catch( function ( error ) {
					notify( error.message || i18n.error, 'error' );
				} );
		}, 500 );
	}

	/**
	 * Vacía la lista tras confirmarlo con el usuario.
	 */
	function clearList() {
		if ( ! window.confirm( i18n.confirmClear ) ) {
			return;
		}

		post( 'iwq_clear_list', {} )
			.then( function ( data ) {
				var body = drawer && drawer.querySelector( '.iwq-drawer__body' );

				if ( body ) {
					body.innerHTML = data.html || '';
				}

				document.querySelectorAll( '.iwq-list__row, .iwq-cart-row' ).forEach( function ( row ) {
					row.remove();
				} );

				writeState( { count: 0, ids: [] } );
				syncUI( data );
			} )
			.catch( function ( error ) {
				notify( error.message || i18n.error, 'error' );
			} );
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

		if ( button ) {
			button.disabled = true;
			button.setAttribute( 'aria-busy', 'true' );
		}

		getRecaptchaToken( form )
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
					return;
				}

				writeState( { count: 0, ids: [] } );

				if ( json.data.redirect ) {
					window.location.href = json.data.redirect;
					return;
				}

				// El mensaje sustituye al formulario y debe seguir a la vista
				// aunque la lista ya esté vacía.
				var wrap = form.closest( '.iwq-has-items' );

				if ( wrap ) {
					wrap.classList.remove( 'iwq-has-items' );
				}

				replaceWithMessage( form, json.data.message );
				form.scrollIntoView( { behavior: 'smooth', block: 'center' } );
			} )
			.catch( function () {
				notify( i18n.error, 'error' );
			} )
			.finally( function () {
				if ( button ) {
					button.disabled = false;
					button.removeAttribute( 'aria-busy' );
				}
			} );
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
	 */
	function replaceWithMessage( form, message ) {
		var box = document.createElement( 'div' );

		box.className = 'iwq-success';
		box.setAttribute( 'role', 'status' );
		box.textContent = message;

		form.replaceChildren( box );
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

		Object.keys( errors ).forEach( function ( id ) {
			var control = form.querySelector( '#iwq-field-' + id );
			var field = control && control.closest( '.iwq-field' );

			if ( ! field ) {
				return;
			}

			field.classList.add( 'iwq-field--error' );

			var message = document.createElement( 'span' );

			message.className = 'iwq-field__error';
			message.setAttribute( 'role', 'alert' );
			message.textContent = errors[ id ];
			field.appendChild( message );

			if ( ! firstField ) {
				firstField = control;
			}
		} );

		if ( firstField ) {
			firstField.focus();
			firstField.scrollIntoView( { behavior: 'smooth', block: 'center' } );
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
			offer: form.querySelector( '[name="iwq_offer"]' ).value,
			message: ( form.querySelector( '[name="iwq_message"]' ) || {} ).value || ''
		} )
			.then( function ( data ) {
				replaceWithMessage( form, data.message );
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

		document.addEventListener( 'change', function ( event ) {
			if ( event.target.matches( '.iwq-quantity' ) ) {
				updateQuantity( event.target );
			}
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
