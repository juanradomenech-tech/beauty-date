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
$P -f "$DIR/migrations/20261214000001_esquema.sql"
$P -f "$DIR/seed/hg.sql"
$P -f "$DIR/tests/reglas_test.sql"
# Dos clientas reservan el mismo hueco a la vez: solo una lo consigue
bash "$DIR/tests/a_la_vez.sh" "$P"
echo "Todo correcto."
