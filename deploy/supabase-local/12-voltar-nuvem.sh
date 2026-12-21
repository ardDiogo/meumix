#!/usr/bin/env bash
# PLANO B: volta o site oficial para o Supabase da NUVEM (depois da virada, ou no meio dela).
#   bash deploy/supabase-local/12-voltar-nuvem.sh 2>&1 | tee ~/ensaio-supabase/12-voltar.txt
#
# Atenção: o que foi gravado no Supabase da VPS depois da virada (inscrições, resultados) NÃO
# volta sozinho para a nuvem. O script guarda um backup da VPS antes (para recuperar à mão, se
# precisar). Variáveis: VOCÊ troca de volta (o script mostra o quê e confere).
# Obs.: o projeto gratuito da nuvem pausa depois de 7 dias sem uso; se estiver pausado,
# retome no painel do Supabase (Restore) antes de rodar este script.
source "$(dirname "$0")/00-config.sh"
HERE="$(cd "$(dirname "$0")" && pwd)"
ENVF=/opt/meumix/.env.production.local
SAVED_ENV="$WORK/env.production.local.antes-virada"

echo "Volta o site para o Supabase da nuvem. Fica em manutenção durante a troca (~10-15 min)."
confirm "Voltar para a nuvem?" || exit 0

say "1/5 Manutenção"
if [[ "$(bash "$HERE/10-manutencao.sh" status | head -1)" == *LIGADA* ]]; then
  ok "já estava ligada"
else
  read -rp "  Seu IP de casa (vazio = ninguém vê): " MY_IP
  bash "$HERE/10-manutencao.sh" on "$MY_IP"
fi

say "2/5 Backup do Supabase da VPS (o que foi gravado depois da virada fica guardado)"
if grep -qx "$DB_CONTAINER" <<<"$(docker ps --format '{{.Names}}')"; then
  bash "$HERE/07-backup.sh" || warn "backup da VPS falhou; siga só se tiver certeza"
fi

say "3/5 Variáveis de volta (VOCÊ troca)"
if [[ -f "$SAVED_ENV" ]]; then
  echo "  a) O arquivo de antes da virada está guardado. Para voltar:"
  echo "       cp $SAVED_ENV $ENVF"
else
  echo "  a) Em $ENVF: NEXT_PUBLIC_SUPABASE_URL, a chave pública e a SUPABASE_SECRET_KEY da NUVEM"
  echo "     (Supabase → Settings → API Keys)."
fi
echo "  b) GitHub → Settings → Secrets and variables → Actions → Variables: NEXT_PUBLIC_SUPABASE_URL e"
echo "     NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY com os valores da NUVEM."
read -rp "  Troque (a e b) e aperte Enter... " _
grep -q '^NEXT_PUBLIC_SUPABASE_URL=https://[a-z0-9]*\.supabase\.co' "$ENVF" || die "$ENVF ainda não aponta para a nuvem (*.supabase.co)"
ok "$ENVF aponta para a nuvem"

say "4/5 Compilando com as variáveis da nuvem (~5-10 min) e reiniciando"
MEUMIX_BUILD_LOCAL=1 bash /opt/meumix/deploy/vps/update.sh
[[ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/version || true)" == 200 ]] ||
  die "o site não respondeu (manutenção continua ligada; veja journalctl -u meumix@3000)"
ok "site respondendo com a nuvem"

say "5/5 Teste seu e reabrir"
echo "  Em https://meumix.app.br: entrar, painel do mix, rankings."
if confirm "Tudo certo? Reabrir para todo mundo?"; then
  bash "$HERE/10-manutencao.sh" off
  echo "De volta na nuvem. O Supabase da VPS segue rodando (sem uso); remover: 99-remover.sh"
fi
