#!/usr/bin/env bash
#
# Monta una tienda de pruebas desechable con el plugin enlazado desde el
# repositorio. Hacen falta PHP 8.1+, unzip, curl y MariaDB o MySQL en marcha.
#
# Uso: tests/shop/setup.sh DIRECTORIO BASE_DE_DATOS PUERTO hpos|cpt
#
# El almacén de pedidos importa: varios fallos solo aparecen en uno de los
# dos, así que las pruebas se pasan en una tienda de cada tipo.

set -euo pipefail

DIR="$1"; DB="$2"; PORT="$3"; STORE="$4"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
CACHE="${IWQ_CACHE:-$DIR/../cache}"
WP_VERSION="${WP_VERSION:-6.9}"; WC_VERSION="${WC_VERSION:-10.9.0}"
DB_USER="${DB_USER:-wp}"; DB_PASS="${DB_PASS:-wp}"; DB_HOST="${DB_HOST:-127.0.0.1}"

get() { [[ -s "$2" ]] || curl -fsSL -m 120 -o "$2" "$1"; }

mkdir -p "$CACHE" "$DIR"
get https://github.com/wp-cli/wp-cli/releases/download/v2.12.0/wp-cli-2.12.0.phar "$CACHE/wp.phar"
get "https://wordpress.org/wordpress-$WP_VERSION.zip" "$CACHE/wp-$WP_VERSION.zip"
get "https://downloads.wordpress.org/plugin/woocommerce.$WC_VERSION.zip" "$CACHE/wc-$WC_VERSION.zip"
get https://downloads.wordpress.org/theme/twentytwentyone.zip "$CACHE/tt1.zip"

wp() { php -d memory_limit=512M "$CACHE/wp.phar" --path="$DIR" --allow-root "$@"; }

[[ -f "$DIR/wp-load.php" ]] || { unzip -q "$CACHE/wp-$WP_VERSION.zip" -d "$DIR.tmp" && cp -r "$DIR.tmp/wordpress/." "$DIR/" && rm -rf "$DIR.tmp"; }
[[ -d "$DIR/wp-content/plugins/woocommerce" ]] || unzip -q "$CACHE/wc-$WC_VERSION.zip" -d "$DIR/wp-content/plugins"
[[ -d "$DIR/wp-content/themes/twentytwentyone" ]] || unzip -q "$CACHE/tt1.zip" -d "$DIR/wp-content/themes"
[[ -d "$REPO/imagina-woo-quotes/vendor" ]] || composer install --no-dev -q --working-dir="$REPO/imagina-woo-quotes"
ln -sfn "$REPO/imagina-woo-quotes" "$DIR/wp-content/plugins/imagina-woo-quotes"
mkdir -p "$DIR/wp-content/mu-plugins"
cp "$HERE/mu-plugin.php" "$DIR/wp-content/mu-plugins/iwq-tests.php"

rm -f "$DIR/wp-config.php"
wp config create --dbname="$DB" --dbuser="$DB_USER" --dbpass="$DB_PASS" --dbhost="$DB_HOST" --skip-check --extra-php <<'PHP' >/dev/null
define( 'WP_DEBUG', true );
define( 'WP_DEBUG_LOG', true );
define( 'WP_DEBUG_DISPLAY', false );
define( 'DISABLE_WP_CRON', true );
PHP

wp db reset --yes >/dev/null
wp core install --url="http://127.0.0.1:$PORT" --title="Tienda de prueba" --admin_user=admin --admin_password=admin --admin_email=admin@example.com --skip-email >/dev/null
wp rewrite structure '/%postname%/' >/dev/null
wp theme activate twentytwentyone >/dev/null
wp plugin activate woocommerce >/dev/null
wp eval-file "$HERE/seed.php" "$STORE"
wp plugin activate imagina-woo-quotes >/dev/null
wp eval-file "$HERE/seed-quotes.php"
wp rewrite flush >/dev/null
echo "Tienda lista en http://127.0.0.1:$PORT ($STORE)"
