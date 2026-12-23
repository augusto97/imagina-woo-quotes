/**
 * Botones del panel «Presupuesto» en la pantalla del pedido.
 */
( function () {
	'use strict';

	/**
	 * Guarda el pedido e indica qué hacer después con el presupuesto.
	 *
	 * @param {HTMLElement} button Botón pulsado.
	 */
	function run( button ) {
		var form = button.closest( 'form' );
		var action = button.dataset.iwqAction;
		var message = form.querySelector( '[name="iwq_admin_message"]' );

		if ( action === 'message' && ! message.value.trim() ) {
			message.focus();
			return;
		}

		if ( button.dataset.iwqConfirm && ! window.confirm( button.dataset.iwqConfirm ) ) {
			return;
		}

		form.querySelector( '[name="iwq_action"]' ).value = action;
		button.disabled = true;
		form.requestSubmit();
	}

	/**
	 * Copia el contenido de un campo.
	 *
	 * @param {HTMLElement} button Botón pulsado.
	 */
	function copy( button ) {
		var field = document.querySelector( button.dataset.iwqCopy );
		var label = button.textContent;
		var done = function () {
			button.textContent = button.dataset.iwqCopied;
			setTimeout( function () {
				button.textContent = label;
			}, 2000 );
		};

		field.select();

		// El portapapeles moderno solo existe en páginas con https.
		if ( navigator.clipboard ) {
			navigator.clipboard.writeText( field.value ).then( done );
		} else if ( document.execCommand( 'copy' ) ) {
			done();
		}
	}

	document.addEventListener( 'click', function ( event ) {
		var action = event.target.closest( '[data-iwq-action]' );
		var link = event.target.closest( '[data-iwq-copy]' );

		if ( action ) {
			run( action );
		} else if ( link ) {
			copy( link );
		}
	} );
}() );
