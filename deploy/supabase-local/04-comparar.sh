#!/usr/bin/env bash
# Etapa 4 — compara a NUVEM com a cópia LOCAL, tabela por tabela (a nuvem só é LIDA).
#   bash deploy/supabase-local/04-comparar.sh 2>&1 | tee ~/ensaio-supabase/04-comparar.txt
#
# Para cada tabela: quantidade de linhas e uma "impressão digital" (hash) de todo o conteúdo.
# Se tudo bater, rankings, ELO, bolão e histórico calculados em cima delas são idênticos.
# Login: compara quantidade e hash de id + e-mail + senha criptografada (nada disso aparece).
# Obs.: se alguém usar o site entre a cópia e a comparação, as tabelas mexidas vão diferir
# (normal); o script mostra quais. Rode logo depois da etapa 3.
source "$(dirname "$0")/00-config.sh"
ask_cloud_url

SQL_HASH=$(cat <<'SQL'
select format(
  $f$select %L, count(*), md5(coalesce(string_agg(h, '' order by h), '')) from (select md5(x::text) h from %I.%I x) s$f$,
  tablename, schemaname, tablename)
from pg_tables where schemaname = 'public' order by tablename
\gexec
select 'auth.users', count(*), md5(coalesce(string_agg(h, '' order by h), ''))
  from (select md5(id::text || coalesce(email, '') || coalesce(encrypted_password, '')) h from auth.users) s;
select 'auth.identities', count(*), md5(coalesce(string_agg(h, '' order by h), ''))
  from (select md5(id::text || user_id::text || provider) h from auth.identities) s;
select '#funções public', count(*), '' from pg_proc where pronamespace = 'public'::regnamespace;
select '#gatilhos public', count(*), '' from pg_trigger t join pg_class c on c.oid = t.tgrelid
  where c.relnamespace = 'public'::regnamespace and not t.tgisinternal;
select '#políticas public', count(*), '' from pg_policies where schemaname = 'public';
SQL
)

say "Lendo a nuvem (só leitura)"
echo "$SQL_HASH" | cloud_read -tA -F ' | ' -q >"$WORK/hash-nuvem.txt"
say "Lendo o local"
{ echo "set statement_timeout = '120s';"; echo "$SQL_HASH"; } | local_psql -tA -F ' | ' -q >"$WORK/hash-local.txt"

say "Resultado"
TOTAL=$(wc -l <"$WORK/hash-nuvem.txt")
if diff -q "$WORK/hash-nuvem.txt" "$WORK/hash-local.txt" >/dev/null; then
  ok "IDÊNTICOS: $TOTAL itens (tabelas, login, funções, gatilhos e políticas)"
else
  warn "diferenças (esquerda = nuvem, direita = local):"
  diff "$WORK/hash-nuvem.txt" "$WORK/hash-local.txt" | sed -n '1,60p'
  echo
  echo "Tabelas que mudam com o uso do site (inscrições, logs) podem diferir se houve acesso"
  echo "entre a cópia e a comparação. Cole o resultado para analisarmos."
fi
echo "Arquivos: $WORK/hash-nuvem.txt e $WORK/hash-local.txt (só contagens e hashes)"
