#!/usr/bin/env bash
# Desempenho e equivalência das consultas num Postgres descartável com ~3 anos de dados:
# aplica as migrações, gera o volume (supabase/tests/perf-seed.sql), roda os EXPLAIN ANALYZE
# (supabase/tests/perf-explain.sql) e confere que a função player_averages_before dá o mesmo
# resultado da conta em JavaScript (e que o 1º do Desempenho no mix é o Coringa). Requer initdb/pg_ctl/psql. Nunca aponte para o banco real.
set -euo pipefail
cd "$(dirname "$0")/.."
BIN=${PG_BIN:-$(dirname "$(command -v initdb 2>/dev/null || ls /usr/lib/postgresql/*/bin/initdb | tail -1)")}
DIR=$(mktemp -d)
PORT=${PG_PORT:-5497}
AS=()
[[ "$(id -u)" == "0" ]] && { chown postgres "$DIR"; AS=(runuser -u postgres --); }
trap '"${AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"' EXIT
"${AS[@]}" "$BIN/initdb" -D "$DIR/data" -A trust -U postgres >/dev/null
"${AS[@]}" "$BIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" start >/dev/null
PSQL=(psql -h "$DIR" -p "$PORT" -U postgres -v ON_ERROR_STOP=1 -q)
"${PSQL[@]}" -f supabase/tests/bootstrap.sql >/dev/null 2>&1
for f in supabase/migrations/*.sql; do "${PSQL[@]}" -f "$f" >/dev/null 2>&1 || { echo "Migração falhou: $f"; "${PSQL[@]}" -f "$f"; exit 1; }; done
"${PSQL[@]}" -f supabase/tests/perf-seed.sql >/dev/null
echo "Migrações e volume aplicados."
[[ "${1:-}" == "--explain" ]] && "${PSQL[@]}" -f supabase/tests/perf-explain.sql

# Mixes anteriores a um mix (mesma ordem do Coringa), só para montar as linhas cruas.
"${PSQL[@]}" <<'SQL'
create function prev(p uuid) returns table (id uuid) language sql stable as $$
  select m.id from mix_matches m, mix_matches c
   where c.id = p and (m.event_date, m.finalized_at, m.id) < (c.event_date, c.finalized_at, c.id) $$;
SQL
# Equivalência: para 40 mixes, as linhas cruas (para a conta em JavaScript) e a resposta da função.
FIX="$DIR/averages.json"
"${PSQL[@]}" -At > "$FIX" <<'SQL'
with cases as (select id from mix_matches order by event_date desc limit 40)
select json_agg(json_build_object(
  'matchId', c.id,
  'users', (select json_agg(user_id) from player_match_records where match_id = c.id and user_id is not null),
  'rpc', (select json_agg(row_to_json(a)) from player_averages_before(
            (select array_agg(user_id) from player_match_records where match_id = c.id and user_id is not null), c.id) a),
  'now', (select json_agg(json_build_object('userId', user_id, 'kills', kills, 'deaths', deaths,
                'firstKills', first_kills, 'adr', adr, 'kast', kast))
              from player_match_records where match_id = c.id and user_id is not null),
  'records', (select json_agg(json_build_object('user_id', user_id, 'kills', kills, 'deaths', deaths,
                'first_kills', first_kills, 'adr', adr, 'kast', kast))
              from player_match_records where match_id in (select id from prev(c.id))
                and user_id in (select user_id from player_match_records where match_id = c.id)),
  'gc', (select json_agg(data order by match_id, map_order) from match_gc_maps where match_id in (select id from prev(c.id)))))
from cases c;
SQL
# A história toda (para o Coringa em JavaScript, com a ordem dele).
ALL="$DIR/history.json"
"${PSQL[@]}" -At > "$ALL" <<'SQL'
select json_agg(json_build_object('id', m.id, 'eventDate', m.event_date, 'createdAt', m.finalized_at,
  'records', coalesce((select json_agg(json_build_object('userId', user_id, 'kills', kills, 'deaths', deaths,
      'firstKills', first_kills, 'adr', adr, 'kast', kast))
    from player_match_records where match_id = m.id and user_id is not null), '[]'::json)))
from mix_matches m;
SQL
AVERAGES_FIXTURE="$FIX" HISTORY_FIXTURE="$ALL" node --conditions=react-server --experimental-test-module-mocks --import tsx --test src/services/player-averages.test.mts
