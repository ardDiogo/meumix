#!/usr/bin/env bash
# Etapa 5 — sobe uma CÓPIA do site apontando para o Supabase local, com senha, para testar
# no navegador. O site oficial continua igual (outra pasta, outra porta, outro endereço).
#   bash deploy/supabase-local/05-site-teste.sh 2>&1 | tee ~/ensaio-supabase/05-site.txt
#
# Segurança do ensaio (o banco copiado tem dados reais):
# - Sem chaves de avisos no celular, IA, Twitch, YouTube etc.: o site de ensaio não manda push
#   nem chama serviços externos. Sem e-mail no login local.
# - Cadastro de contas novas desligado no Supabase local (etapa 2).
# - O site de ensaio pede usuário e senha (só quem você passar entra).
# - A API local publica só /auth, /rest e /realtime; o painel (Studio) fica fechado.
source "$(dirname "$0")/00-config.sh"
BRANCH="${BRANCH:-claude/amazing-mendel-72nzru}"

say "1/5 Conferências"
grep -qx "$DB_CONTAINER" <<<"$(docker ps --format '{{.Names}}')" || die "Supabase local não está rodando (etapa 2)"
local_psql -tAc "select count(*) from public.profiles" >/dev/null 2>&1 || die "banco local vazio (etapa 3)"
echo "Site de ensaio: https://$SITE_HOST · API local: https://$API_HOST"
confirm "Continuar?" || exit 0

say "2/5 Endereços no Caddy (arquivo separado: $CADDY_TESTE)"
read -rsp "Escolha uma senha para o site de ensaio (usuário: ensaio): " PASS
echo
[[ ${#PASS} -ge 8 ]] || die "use 8 caracteres ou mais"
HASH=$(caddy hash-password --plaintext "$PASS")
NEW=$(mktemp)
cat >"$NEW" <<CADDY
# Ensaio do Supabase na VPS — gerado por deploy/supabase-local/05-site-teste.sh.
# Remover: bash deploy/supabase-local/99-remover.sh
$API_HOST {
  @api path /auth/v1/* /rest/v1/* /realtime/v1/*
  handle @api {
    reverse_proxy 127.0.0.1:8000
  }
  handle {
    respond 404
  }
}
$SITE_HOST {
  encode zstd gzip
  basicauth {
    ensaio $HASH
  }
  reverse_proxy 127.0.0.1:$TESTE_PORT
}
CADDY
sudo install -m 644 "$NEW" "$CADDY_TESTE" && rm -f "$NEW"
if ! caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>"$WORK/caddy.err"; then
  sudo rm -f "$CADDY_TESTE"
  cat "$WORK/caddy.err"
  die "configuração do Caddy inválida; o arquivo de ensaio foi retirado (nada mudou)"
fi
sudo systemctl reload caddy
ok "Caddy recarregado (o site oficial segue igual)"

say "3/5 Cópia do site em $TESTE_DIR (branch $BRANCH)"
sudo mkdir -p "$TESTE_DIR" && sudo chown "$USER:$USER" "$TESTE_DIR"
if [[ -d "$TESTE_DIR/.git" ]]; then
  git -C "$TESTE_DIR" fetch -q origin "$BRANCH" && git -C "$TESTE_DIR" reset -q --hard "origin/$BRANCH"
else
  git clone -q --depth 1 -b "$BRANCH" https://github.com/ardDiogo/meumix.git "$TESTE_DIR"
fi
echo "Versão: $(git -C "$TESTE_DIR" log -1 --format='%h %s')"
ADMINS="$(sed -n 's/^SUPER_ADMIN_EMAILS=//p' /opt/meumix/.env.production.local 2>/dev/null | tail -1)"
umask 077
cat >"$TESTE_DIR/.env.production.local" <<ENV
# Ensaio: aponta para o Supabase LOCAL. Sem push, IA ou serviços externos.
NEXT_PUBLIC_SUPABASE_URL=https://$API_HOST
NEXT_PUBLIC_SUPABASE_ANON_KEY=$(sb_env ANON_KEY)
SUPABASE_SERVICE_ROLE_KEY=$(sb_env SERVICE_ROLE_KEY)
SUPER_ADMIN_EMAILS=$ADMINS
ENV
umask 022

say "4/5 Compilando com prioridade baixa (o site oficial tem preferência; ~5-10 min)"
cd "$TESTE_DIR"
nice -n 19 npm ci --no-audit --no-fund --loglevel=error
NEXT_TELEMETRY_DISABLED=1 nice -n 19 npx next build >"$WORK/05-build.log" 2>&1 || {
  tail -30 "$WORK/05-build.log"
  die "compilação falhou (log: $WORK/05-build.log)"
}
ok "compilado"

say "5/5 Iniciando (serviço temporário meumix-teste, porta $TESTE_PORT, prioridade baixa)"
sudo systemctl stop meumix-teste 2>/dev/null || true
sudo systemd-run --unit=meumix-teste --uid="$USER" --working-directory="$TESTE_DIR" \
  --property=Nice=10 --property=MemoryMax=1500M \
  --setenv=NODE_ENV=production --setenv=NEXT_TELEMETRY_DISABLED=1 --setenv=PATH="$PATH" \
  "$(command -v npx)" next start -p "$TESTE_PORT" -H 127.0.0.1 >/dev/null
for _ in $(seq 1 30); do
  code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$TESTE_PORT/api/version" || true)
  [[ "$code" == 200 ]] && break
  sleep 2
done
[[ "$code" == 200 ]] || die "o site de ensaio não respondeu (veja: sudo journalctl -u meumix-teste -n 50)"
ok "site de ensaio no ar"
echo
echo "Abra: https://$SITE_HOST  (usuário: ensaio, senha: a que você escolheu)"
echo "Entre com a SUA conta do MeuMix (mesma senha de sempre: os usuários foram copiados)."
echo "Roteiro de testes no README (etapa 5). Logs: sudo journalctl -u meumix-teste -f"
