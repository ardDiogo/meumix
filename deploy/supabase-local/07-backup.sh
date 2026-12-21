#!/usr/bin/env bash
# Etapa 7 — backup do banco LOCAL e TESTE DE RESTAURAÇÃO (o backup só vale se volta).
#   bash deploy/supabase-local/07-backup.sh 2>&1 | tee ~/ensaio-supabase/07-backup.txt
#
# 1) Gera um backup completo (pg_dump, formato custom) em /var/backups/meumix-db.
# 2) Restaura num banco separado ("restauracao_teste") e compara as contagens com o original.
# 3) Apaga o banco de teste. Guarda os 7 backups mais recentes.
# Depois da virada, este script vira a rotina diária (cron) + cópia para fora da VPS (README).
source "$(dirname "$0")/00-config.sh"
STAMP=$(date +%Y%m%d-%H%M%S)
FILE="$BACKUP_DIR/meumix-$STAMP.dump"

say "1/3 Backup"
sudo mkdir -p "$BACKUP_DIR" && sudo chown "$USER:$USER" "$BACKUP_DIR" && chmod 700 "$BACKUP_DIR"
docker exec -e PGPASSWORD="$(sb_env POSTGRES_PASSWORD)" "$DB_CONTAINER" \
  pg_dump -h 127.0.0.1 -U postgres -d postgres -Fc --schema=public --schema=auth >"$FILE"
chmod 600 "$FILE"
ok "$(du -h "$FILE" | cut -f1) em $FILE"

say "2/3 Restauração de teste (banco separado: restauracao_teste)"
local_psql -qc "drop database if exists restauracao_teste" -c "create database restauracao_teste" >/dev/null
# Restaura tudo (public + auth) sem parar em avisos: num banco vazio, partes internas do login que
# dependem de extensões do Supabase podem reclamar; o que vale aqui são os dados das tabelas.
docker exec -i -e PGPASSWORD="$(sb_env POSTGRES_PASSWORD)" "$DB_CONTAINER" \
  pg_restore -h 127.0.0.1 -U postgres -d restauracao_teste --no-owner --no-privileges <"$FILE" \
  >"$WORK/07-restore.log" 2>&1 || echo "  $(grep -c 'error' "$WORK/07-restore.log") avisos na restauração (log: $WORK/07-restore.log)"
COUNTS_SQL=$(cat <<'SQL'
select format('select %L, count(*) from public.%I', tablename, tablename) from pg_tables where schemaname = 'public' order by tablename
\gexec
select 'auth.users', count(*) from auth.users;
SQL
)
A=$(echo "$COUNTS_SQL" | local_psql -tA -q)
B=$(echo "$COUNTS_SQL" | docker exec -i -e PGPASSWORD="$(sb_env POSTGRES_PASSWORD)" "$DB_CONTAINER" \
  psql -h 127.0.0.1 -U postgres -d restauracao_teste -tA -q)
if [[ "$A" == "$B" ]]; then
  ok "restauração confere: $(echo "$A" | wc -l) tabelas com as mesmas contagens"
else
  warn "contagens diferentes:"; diff <(echo "$A") <(echo "$B") | head -20
fi
local_psql -qc "drop database restauracao_teste" >/dev/null
ok "banco de teste apagado"

say "3/3 Guardando só os 7 mais recentes"
ls -1t "$BACKUP_DIR"/meumix-*.dump 2>/dev/null | tail -n +8 | xargs -r rm -f
ls -lh "$BACKUP_DIR" | awk 'NR>1{print "  " $5 "  " $9}'
