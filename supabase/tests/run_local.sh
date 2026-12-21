#!/usr/bin/env bash
# Prueba las migraciones, las reglas y los permisos en un Postgres 15+ local desechable.
# Uso: bash supabase/tests/run_local.sh
set -euo pipefail
DIR=$(cd "$(dirname "$0")/.." && pwd)
PGBIN=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)}
TMP=$(mktemp -d)
"$PGBIN/initdb" -D "$TMP/data" -U postgres >/dev/null
"$PGBIN/pg_ctl" -D "$TMP/data" -o "-k $TMP -p 54331 -c listen_addresses='' -c timezone=UTC" -l "$TMP/log" start >/dev/null
trap '"$PGBIN/pg_ctl" -D "$TMP/data" stop >/dev/null; rm -rf "$TMP"' EXIT
P="psql -h $TMP -p 54331 -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
$P -f "$DIR/tests/local_auth_stub.sql"
# Como en Supabase: todo lo nuevo de «public» da permisos a anon y authenticated (la migración los quita)
$P -c "alter default privileges in schema public grant all on tables to anon, authenticated; alter default privileges in schema public grant execute on functions to anon, authenticated;"
$P -f "$DIR/migrations/20261214000001_esquema.sql"
# Supabase trae Vault y pg_net; en local basta una tabla vacía (sin configurar = no se llama a la función)
$P -c "create schema if not exists vault; create table if not exists vault.decrypted_secrets (name text, decrypted_secret text);"
$P -f "$DIR/migrations/20261214000003_avisos_sms.sql"
$P -f "$DIR/migrations/20261214000004_permisos_por_defecto.sql"
$P -f "$DIR/migrations/20261214000006_ajustes_seguridad.sql"
$P -f "$DIR/migrations/20261214000007_push.sql"
$P -f "$DIR/migrations/20261214000008_eliminar_cita.sql"
$P -f "$DIR/migrations/20261214000009_productos_promociones.sql"
$P -f "$DIR/migrations/20261214000010_fotos_productos.sql"
$P -f "$DIR/seed/hg.sql"
# Como en el servidor: el destacado de Ajustes ya existía cuando llegó la migración 11
$P -f "$DIR/migrations/20261215000011_destacados.sql"
$P -f "$DIR/migrations/20261215000012_favoritos.sql"
$P -f "$DIR/migrations/20261217000013_varias_peluquerias.sql"
$P -f "$DIR/migrations/20261217000014_varias_peluquerias_ajustes.sql"
$P -f "$DIR/migrations/20261217000015_servicios_de_partida.sql"
$P -f "$DIR/migrations/20261217000016_glam_date.sql"
$P -f "$DIR/migrations/20261217000017_anon_is_salon_admin.sql"
$P -f "$DIR/migrations/20261217000018_suscripcion.sql"
$P -f "$DIR/migrations/20261218000019_centros_de_belleza.sql"
$P -f "$DIR/migrations/20261218000020_senal.sql"
$P -f "$DIR/migrations/20261218000021_pagos_diagnostico.sql"
$P -f "$DIR/migrations/20261218000022_senal_devuelta_aviso.sql"
$P -f "$DIR/migrations/20261221000023_imagen_servicios.sql"
$P -f "$DIR/migrations/20261221000024_plan_anual.sql"
$P -f "$DIR/tests/reglas_test.sql"
$P -f "$DIR/tests/promociones_test.sql"
$P -f "$DIR/tests/varias_test.sql"
$P -f "$DIR/tests/suscripcion_test.sql"
$P -f "$DIR/tests/senal_test.sql"
$P -f "$DIR/tests/imagen_test.sql"
# Dos clientas reservan el mismo hueco a la vez: solo una lo consigue
bash "$DIR/tests/a_la_vez.sh" "$P"
echo "Todo correcto."
