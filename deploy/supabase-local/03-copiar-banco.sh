#!/usr/bin/env bash
# Etapa 3 — copia o banco da NUVEM para o Supabase local (a nuvem só é LIDA).
#   bash deploy/supabase-local/03-copiar-banco.sh 2>&1 | tee ~/ensaio-supabase/03-copiar.txt
#
# Método oficial do Supabase (CLI "db dump"): papéis, esquema e dados (inclui os usuários do
# login com as senhas criptografadas). Depois reaplica a 0071 (avisos do tempo real).
# A cópia fica em ~/ensaio-supabase/dump (só seu usuário lê) e é apagada pelo 99-remover.sh.
# Rode fora do horário de mix: a leitura pesa um pouco no banco da nuvem (alguns minutos).
source "$(dirname "$0")/00-config.sh"
MIGRATIONS="$(cd "$(dirname "$0")/../../supabase/migrations" && pwd)"
DUMP="$WORK/dump"

say "1/5 Conferências"
[[ -w /var/run/docker.sock ]] || die "seu usuário ainda não usa o docker sem sudo: saia e entre de novo no SSH (ou rode: newgrp docker) e repita"
grep -qx "$DB_CONTAINER" <<<"$(docker ps --format '{{.Names}}')" || die "Supabase local não está rodando (etapa 2)"
ask_cloud_url
CLOUD_VER=$(echo 'select version()' | cloud_read -tA | tail -1 | cut -d' ' -f1-2) || true
[[ "$CLOUD_VER" == PostgreSQL* ]] || die "não consegui entrar no banco da nuvem (veja a mensagem acima: senha errada? porta 5432?). Nada foi copiado."
echo "Nuvem: $CLOUD_VER"
echo "Local: $(local_psql -tAc 'select version()' | cut -d' ' -f1-2)"
TABLES=$(local_psql -tAc "select count(*) from pg_tables where schemaname = 'public'")
if ((TABLES > 0)); then
  warn "o banco LOCAL já tem $TABLES tabelas (cópia anterior)."
  confirm "Apagar só o banco LOCAL de ensaio e copiar de novo?" || exit 0
  (cd "$SB_DOCKER" && docker compose down && sudo rm -rf volumes/db/data && docker compose up -d)
  echo "Esperando o banco local voltar..."
  for _ in $(seq 1 60); do
    [[ "$(local_psql -tAc "select to_regprocedure('realtime.send(jsonb, text, text, boolean)') is not null" 2>/dev/null)" == t ]] && break
    sleep 5
  done
fi

say "2/5 Lendo da nuvem (papéis, esquema, dados)"
mkdir -p "$DUMP" && chmod 700 "$DUMP"
SB="npx -y supabase@2"
$SB --version
$SB db dump --db-url "$CLOUD_DB_URL" -f "$DUMP/roles.sql" --role-only
$SB db dump --db-url "$CLOUD_DB_URL" -f "$DUMP/schema.sql"
$SB db dump --db-url "$CLOUD_DB_URL" -f "$DUMP/data.sql" --use-copy --data-only
chmod 600 "$DUMP"/*.sql
ls -lh "$DUMP" | awk 'NR>1{print "  " $5 "  " $9}'

say "3/5 Gravando no banco LOCAL (uma transação só: ou entra tudo, ou nada)"
# Permissões internas do Supabase sobre configurações do servidor (ex.: GRANT SET ON PARAMETER
# "log_min_messages" TO supabase_realtime_admin): o Supabase local já cria as dele e o usuário
# postgres não pode concedê-las. Não tocam em dados nem nas tabelas do MeuMix.
SKIP=$(grep -c '^GRANT SET ON PARAMETER' "$DUMP/roles.sql" || true)
((SKIP > 0)) && echo "  pulando $SKIP permissão(ões) interna(s) do Supabase (GRANT SET ON PARAMETER)"
# Conecta como supabase_admin (o administrador do Supabase local). Papéis e esquema entram como
# postgres (SET ROLE), para as tabelas terem o mesmo dono da nuvem. Os dados entram como
# administrador, porque as tabelas internas do Supabase (ex.: storage.buckets_vectors) não
# aceitam gravação do postgres.
{
  echo "SET ROLE postgres;"
  grep -v '^GRANT SET ON PARAMETER' "$DUMP/roles.sql" || true
  cat "$DUMP/schema.sql"
  echo "RESET ROLE;"
  echo "SET session_replication_role = replica;"
  cat "$DUMP/data.sql"
} | LOCAL_PGUSER=supabase_admin local_psql --single-transaction -q >"$WORK/03-restore.log" 2>&1 || {
  tail -20 "$WORK/03-restore.log"
  die "a gravação falhou e foi desfeita (log completo: $WORK/03-restore.log). Cole as linhas acima."
}
ok "dados gravados"

say "4/5 Reaplicando a 0071 (política dos avisos do tempo real, que fica fora da cópia)"
local_psql -q -f - <"$MIGRATIONS/0071_realtime_broadcast.sql" >/dev/null
ok "0071 aplicada"
local_psql -qc "analyze" >/dev/null
ok "estatísticas do banco atualizadas"

say "5/5 Resumo do banco local"
local_psql -tA <<'SQL'
select 'tabelas public: ' || count(*) from pg_tables where schemaname = 'public';
select 'funções public: ' || count(*) from pg_proc where pronamespace = 'public'::regnamespace;
select 'gatilhos: ' || count(*) from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where c.relnamespace = 'public'::regnamespace and not t.tgisinternal;
select 'políticas (RLS): ' || count(*) from pg_policies where schemaname = 'public';
select 'usuários do login: ' || count(*) from auth.users;
select 'perfis: ' || count(*) from public.profiles;
SQL
echo
echo "Cópia feita. Próximo: etapa 4 (comparar nuvem × local)."
