#!/usr/bin/env bash
# P-07: aplica as migrações até a 0064, guarda as políticas, aplica a 0065 e testa o que
# cada papel lê; reaplica (idempotente); roda o rollback e confere que as políticas voltaram
# EXATAMENTE como antes. Postgres descartável; nunca aponte para o banco real.
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=${PG_BIN:-$(dirname "$(command -v initdb 2>/dev/null || ls /usr/lib/postgresql/*/bin/initdb | tail -1)")}
DIR=$(mktemp -d)
PORT=${PG_PORT:-5493}
AS=()
# Como root (ex.: contêiner), o Postgres roda como o usuário postgres.
[[ "$(id -u)" == "0" ]] && { chown postgres "$DIR"; AS=(runuser -u postgres --); }
trap '"${AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
"${AS[@]}" "$BIN/initdb" -D "$DIR/data" -A trust -U postgres >/dev/null
"${AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" start >/dev/null
PSQL=("$BIN/psql" -h "$DIR" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -f supabase/tests/bootstrap.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do
  [[ $f == *0065_league_isolation.sql ]] && continue
  "${PSQL[@]}" -f "$f" >/dev/null 2>&1 || { echo "Migração falhou: $f"; "${PSQL[@]}" -f "$f"; exit 1; }
done
SNAP="select tablename, policyname, permissive, roles::text, cmd, coalesce(qual,''), coalesce(with_check,'') from pg_policies where schemaname = 'public' and tablename <> 'rls_policy_backup_0065' order by 1, 2"
"${PSQL[@]}" -At -c "$SNAP" > "$DIR/antes.txt"
echo "Políticas antes da 0065: $(wc -l < "$DIR/antes.txt")"

"${PSQL[@]}" -f supabase/migrations/0065_league_isolation.sql >/dev/null 2>&1
"${PSQL[@]}" -f supabase/tests/league_isolation.sql
echo "--- reaplicando a 0065 (idempotente)"
"${PSQL[@]}" -f supabase/migrations/0065_league_isolation.sql >/dev/null 2>&1
"${PSQL[@]}" -f supabase/tests/league_isolation.sql | tail -1
echo "--- testes de RLS anteriores com a 0065"
"${PSQL[@]}" -f supabase/tests/rls.sql | tail -1

echo "--- rollback"
"${PSQL[@]}" -f supabase/rollback/0065_league_isolation_rollback.sql 2>&1 | grep -i "restauradas" || true
"${PSQL[@]}" -At -c "$SNAP" > "$DIR/depois.txt"
if ! diff "$DIR/antes.txt" "$DIR/depois.txt"; then echo "FALHOU: o rollback não restaurou as políticas exatamente"; exit 1; fi
left=$("${PSQL[@]}" -At -c "select count(*) from pg_proc where proname in ('can_read_league','can_read_match','can_read_schedule','can_read_tiebreak_round','is_platform_admin')")
[[ $left == 0 ]] || { echo "FALHOU: funções da 0065 continuam depois do rollback"; exit 1; }
echo "ok  rollback: as $(wc -l < "$DIR/antes.txt") políticas voltaram idênticas e as funções foram removidas"

echo "--- 0065 de novo depois do rollback"
"${PSQL[@]}" -f supabase/migrations/0065_league_isolation.sql >/dev/null 2>&1
"${PSQL[@]}" -f supabase/tests/league_isolation.sql | tail -1
