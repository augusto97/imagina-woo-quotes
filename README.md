# Imagina Quotes

Sistema de solicitud de presupuestos para WooCommerce. El cliente arma una lista
de productos, envía una solicitud, la tienda la valora y el cliente acepta,
rechaza o **contraoferta**.

## Por qué otro plugin de presupuestos

Este repositorio nació analizando dos plugins comerciales del sector
(YITH Request a Quote y WPC Request a Quote). La conclusión fue que el problema
no es la falta de funciones, sino el peso: los plugins de esta categoría tienen
fama de ralentizar las tiendas, y con razón.

| | YITH | WPC | Este plugin |
|---|---|---|---|
| Framework de admin | `plugin-fw`, 18 MB, en todo el admin | — | interfaz propia de 38 KB, solo en su pantalla |
| jQuery en el front | jQuery + jQuery UI + dialog | jQuery | **ninguno** |
| Librería de gráficos | — | Chart.js, 208 KB | SVG generado en PHP |
| Sesión de WooCommerce | se abre a todo visitante | ídem | **solo al primer añadido** |
| Assets | globales | globales | solo donde hay botón |

El renglón de la sesión es el importante. Abrir la sesión de WooCommerce para
cada visitante anónimo pone una cookie que **invalida la caché de página
completa del sitio entero**. Aquí no se abre ninguna sesión hasta que alguien
añade un producto de verdad, y el contador de la cabecera se hidrata desde
`localStorage`, de modo que funciona sobre páginas cacheadas sin una sola
petición al servidor.

Resultado: **~19 KB de JavaScript y ~12 KB de CSS sin minificar**, cargados solo
en las páginas que los necesitan.

## Funciones

**Catálogo y botón**
- Botón en ficha de producto, catálogo, carrito, shortcodes y bloques
- Ocultar precio y botón de compra, globalmente o por rol de usuario
- Reglas por producto, categoría, etiqueta, estado de stock y tipo de producto
- Ajuste por producto: heredar, permitir, solo presupuesto, o nunca
- «Presupuesto» o «cotización»: un ajuste cambia la palabra en la tienda, los
  correos, el PDF, los estados del pedido y el panel

**Solicitud**
- Panel lateral accesible con trampa de foco, `Escape` y avisos por `aria-live`
- Constructor de formularios con 16 tipos de campo, reordenables arrastrando
  o con el teclado
- Los campos se enlazan a los datos de facturación del pedido en vez de quedar
  como metadatos sueltos
- Adjuntos guardados fuera del alcance del navegador, servidos por un endpoint
  que comprueba permisos y verifica que el contenido coincida con la extensión
- reCAPTCHA v2 y v3, con el script de Google cargado solo donde hace falta
- Límite de solicitudes por IP

**Presupuesto**
- Cinco estados de pedido de WooCommerce: solicitado, enviado, aceptado,
  rechazado, vencido
- Los presupuestos son pedidos reales, así que heredan HPOS, notas, informes y
  reembolsos sin reimplementar nada
- Vencimiento automático con recordatorio previo
- **Contraoferta y mensajes** entre cliente y tienda, con aviso por correo en
  los dos sentidos
- Página propia de cada presupuesto con enlace firmado: quien no tiene cuenta
  lo ve, pregunta, negocia, acepta y paga
- Panel en el pedido para enviar, descontar un porcentaje, escribir al cliente
  y registrar una respuesta recibida por teléfono o chat
- Exportación y borrado de datos personales con las herramientas de WordPress
- Pasarela opcional para solicitar presupuesto desde el checkout

**PDF**
- Plantillas editables con el editor de bloques, con siete bloques propios que
  se renderizan en servidor con el pedido en contexto
- Marcadores de texto: `{order_number}`, `{expiry_date}`, `{accept_url}`…
- dompdf se carga solo al generar un documento y el resultado se cachea

**Emails**
- Siete clases `WC_Email`, configurables desde WooCommerce → Ajustes → Emails
- Tres diseños seleccionables (moderno, minimalista, como WooCommerce) con
  color de acento, logotipo y pie propios
- Plantillas HTML y de texto plano, sobreescribibles desde el tema; el
  contenido se compone de partes reutilizables en `templates/emails/parts/`
- Vista previa en el admin de cada email y del PDF adjunto, tal como los
  recibe el cliente o el administrador, con envío de prueba

**Datos**
- Estadísticas: tasa de aceptación, de respuesta y de cobro, valor aceptado,
  reparto por estado
- Contador de solicitudes por producto, con columna ordenable en el listado

**Diseño del front**
- La lista de la página de solicitud usa la tabla del carrito de WooCommerce
  (mismas clases, misma caja de cantidad, mismos botones), así que el tema la
  pinta igual que el carrito; opcionalmente, la lista compacta del plugin
- Pestaña «Diseño» con vista previa en vivo: colores, redondeo y modo
  oscuro; tipografía, tamaño, grosor, mayúsculas, relleno, redondeo, sombra
  y ancho del botón; título, lado, ancho, cabecera y velo del panel lateral;
  disposición en una o dos columnas (a ancho amplio y con la lista fija al
  hacer scroll), tarjetas, miniaturas y estilo de campos de la página de
  solicitud; CSS adicional
- Todo se traduce a variables CSS impresas en línea tras la hoja del front,
  sin archivos generados; con los valores por defecto no se imprime nada

**Panel de administración**
- Interfaz propia en WooCommerce → Presupuestos: navegación lateral con
  iconos, tarjetas por sección, barra de guardado fija con estado de cambios,
  atajo Ctrl/Cmd + S y avisos flotantes
- Pestaña de inicio con métricas, lista de puesta en marcha, accesos rápidos
  y actividad reciente
- Sin frameworks: CSS y JavaScript propios que solo se cargan en esa
  pantalla; pedidos y productos reciben un par de archivos de dos
  kilobytes. El guardado usa la API de ajustes de WordPress con nonce,
  capacidad `manage_woocommerce` y saneado por campo

## Manual de uso

La guía para clientes vive en la rama [`docs`](https://github.com/augusto97/imagina-woo-quotes/tree/docs),
siempre actualizada y lista para descargar: un solo archivo HTML con las
capturas incrustadas, o un zip con `index.html` e `images/` para subirlo a un
servidor. Explica el flujo completo, lo que ve el cliente, cada pestaña de
ajustes, los bloques y shortcodes, y las preguntas frecuentes. El índice
marca la sección que se está leyendo y la página se adapta al móvil.

Se edita en `docs/manual.src.html` (las capturas van en `docs/images/`), se
reconstruye con `python3 docs/build-manual.py` y se publica con
`./publish-docs.sh` seguido de `git push origin docs`.

## Pruebas

`tests/` recorre un presupuesto completo en una tienda real, desde la ficha
hasta el pago. Conviene pasarlo antes de publicar, con los dos almacenes de
pedidos de WooCommerce: hay fallos que solo aparecen en uno.

```bash
tests/shop/setup.sh /tmp/tienda/hpos hpos 8081 hpos   # y otra con: cpt 8082 cpt
PHP_CLI_SERVER_WORKERS=6 php -S 127.0.0.1:8081 -t /tmp/tienda/hpos tests/shop/router.php &
node tests/e2e/flow.mjs http://127.0.0.1:8081 /tmp/tienda/hpos
```

Hacen falta MariaDB o MySQL con las bases creadas, Node y Playwright. Los
correos no se envían: quedan en `wp-content/mail.jsonl`.

## Requisitos

- WordPress 6.4 o superior
- WooCommerce 8.0 o superior
- PHP 8.1 o superior

## Instalación

Probado en WordPress 6.9.7 con WooCommerce 10.9.0 y en WordPress 7.2 con
WooCommerce 11.4.2, sobre PHP 8.3 y 8.4.

```bash
git clone https://github.com/augusto97/imagina-woo-quotes.git
cd imagina-woo-quotes/imagina-woo-quotes
composer install --no-dev --optimize-autoloader
```

El plugin funciona sin `composer install`; lo único que no estará disponible es
la generación de PDF, y los ajustes lo avisan.

Para generar un zip instalable:

```bash
./build.sh
```

El zip lleva también los CSS y JS comprimidos (con `npx`); el repositorio solo
tiene los originales, que son los que se cargan con `SCRIPT_DEBUG`.

La plantilla de traducción está en `languages/imagina-woo-quotes.pot`. Se
regenera con `wp i18n make-pot imagina-woo-quotes
imagina-woo-quotes/languages/imagina-woo-quotes.pot --exclude=vendor`.

Si no quieres compilar nada, la rama `release` contiene siempre un único
`imagina-woo-quotes.zip` con la última versión publicada, listo para subir
desde **Plugins → Añadir nuevo → Subir plugin**.

### Publicar una versión

```bash
./bump-version.sh 1.9.5      # cabecera, IWQ_VERSION y sección del CHANGELOG
git commit -am "Versión 1.9.5" && git tag -a v1.9.5 -m "v1.9.5"
./build.sh                   # comprueba coherencia y genera zip + SHA-256
./publish-release.sh         # reemplaza el zip de la rama release
git push origin <rama> release v1.9.5
```

La rama `release` guarda solo tres archivos: el zip con nombre fijo, su
SHA-256 y un README con la versión actual. El historial de cambios vive en
`CHANGELOG.md` de esta rama.

## Personalización

**Plantillas.** Cópialas a tu tema bajo `imagina-woo-quotes/`, respetando la
ruta. Por ejemplo, `templates/quote/drawer.php` se sobreescribe en
`tu-tema/imagina-woo-quotes/quote/drawer.php`.

**Estilos.** Todo el CSS del front usa variables. Para cambiar el color de los
botones basta con:

```css
:root {
	--iwq-accent: #e11d48;
	--iwq-accent-hover: #be123c;
}
```

**Código.** El plugin expone filtros y acciones en todos los puntos de
extensión. Los más útiles:

| Hook | Para qué |
|---|---|
| `iwq_is_quotable` | Decidir si un producto admite presupuesto |
| `iwq_form_fields` | Añadir o quitar campos del formulario en tiempo de ejecución |
| `iwq_validate_form` | Validaciones propias |
| `iwq_request_created` | Actuar cuando llega una solicitud |
| `iwq_quote_accepted` / `iwq_quote_rejected` | Reaccionar a la respuesta del cliente |
| `iwq_counter_offer_received` | Reaccionar a una contraoferta |
| `iwq_customer_message_received` / `iwq_admin_reply_added` | Reaccionar a los mensajes de la conversación |
| `iwq_pdf_html` | Modificar el HTML del PDF antes de renderizarlo |
| `iwq_enqueue_assets` | Forzar la carga de assets en una página concreta |
| `iwq_safe_mode_message` | Cambiar el texto de la página de solicitud en modo seguro |

## Estructura

```
imagina-woo-quotes/
├── imagina-woo-quotes.php     Archivo principal
├── includes/
│   ├── iwq-bootstrap.php      Lo que se carga siempre, también en modo seguro
│   ├── class-iwq.php          Contenedor y arranque de módulos
│   ├── class-iwq-safe-mode.php  Qué sigue en pie sin licencia activa
│   ├── class-iwq-quote.php    Máquina de estados del presupuesto
│   ├── class-iwq-session.php  Lista del visitante
│   ├── admin/                 Ajustes, estadísticas, paneles
│   ├── emails/                Siete clases WC_Email
│   ├── forms/                 Render, validación y reCAPTCHA
│   └── pdf/                   Generación y bloques del documento
├── templates/                 Todas sobreescribibles desde el tema
├── assets/                    CSS y JS del front y del admin
└── blocks/                    Bloques del editor, sin paso de compilación
```

## Licencia

GPL-3.0-or-later.
