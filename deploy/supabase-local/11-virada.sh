#!/usr/bin/env bash
# A VIRADA: o site oficial passa a usar o Supabase da própria VPS. Roteiro guiado: cada passo
# confere o anterior e espera você confirmar. Variáveis, DNS e chaves: VOCÊ troca (o script
# só confere e diz exatamente o quê). Só rode depois do ensaio aprovado.
#   bash deploy/supabase-local/11-virada.sh 2>&1 | tee ~/ensaio-supabase/11-virada.txt
#
# Antes (dias antes, sem pressa):
#   - DNS: registro A  api.meumix.app.br → IP da VPS (o script confere).
#   - E-mail do login (Brevo/Resend): SMTP_* preenchidos em /opt/supabase-local/docker/.env
#     (você edita na VPS; o script só confere se estão preenchidos).
#   - Modelos de e-mail em português: a própria virada configura (supabase/email-templates).
# Plano B a qualquer momento: bash deploy/supabase-local/12-voltar-nuvem.sh
source "$(dirname "$0")/00-config.sh"
HERE="$(cd "$(dirname "$0")" && pwd)"
PROD_HOST="${PROD_HOST:-meumix.app.br}"
PROD_API="${PROD_API:-api.meumix.app.br}"
ENVF=/opt/meumix/.env.production.local

step() { say "$1"; }
pause_for() { read -rp "  $1 (Enter quando feito) " _; }

step "0/9 Conferências"
grep -qx "$DB_CONTAINER" <<<"$(docker ps --format '{{.Names}}')" || die "Supabase local não está rodando"
[[ "$(getent ahostsv4 "$PROD_API" | awk 'NR==1{print $1}')" == "$VPS_IP" ]] ||
  die "o DNS de $PROD_API ainda não aponta para $VPS_IP (crie o registro A e espere propagar)"
ok "DNS de $PROD_API → $VPS_IP"
for v in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_ADMIN_EMAIL SMTP_SENDER_NAME; do
  val="$(sb_env "$v")"
  # Valores de exemplo do .env oficial: supabase-mail, 2500, fake_*, admin@example.com.
  [[ -n "$val" && "$val" != *example* && "$val" != your-* && "$val" != fake_* &&
    "$val" != supabase-mail && "$val" != 2500 ]] || die "$v não preenchido em $SB_DOCKER/.env (e-mail do login)"
done
ok "e-mail do login configurado"
echo
echo "Durante a virada o site fica em manutenção (~20-30 min). Confira: nenhum mix nas próximas horas."
confirm "Começar a virada agora?" || exit 0

step "1/9 Manutenção ligada (você continua vendo o site pelo seu IP)"
read -rp "  Seu IP de casa (veja em https://api.ipify.org no seu computador; vazio = ninguém vê): " MY_IP
bash "$HERE/10-manutencao.sh" on "$MY_IP"

step "2/9 Configuração definitiva do Supabase local"
cd "$SB_DOCKER"
setenv() {
  if grep -q "^$1=" .env; then
    local v="${2//\\/\\\\}"; v="${v//|/\\|}"; v="${v//&/\\&}"
    sed -i "s|^$1=.*|$1=$v|" .env
  else printf '%s=%s\n' "$1" "$2" >>.env; fi
}
cp -p .env ".env.antes-virada-$(date +%Y%m%d-%H%M%S)"
setenv SITE_URL "https://$PROD_HOST"
setenv ADDITIONAL_REDIRECT_URLS "https://$PROD_HOST/**"
setenv API_EXTERNAL_URL "https://$PROD_API/auth/v1"
setenv SUPABASE_PUBLIC_URL "https://$PROD_API"
setenv DISABLE_SIGNUP "false"
# Igual à nuvem: Authentication → Sign In / Providers → Email → "Confirm email".
if confirm "  Na nuvem, 'Confirm email' está LIGADO (conta nova precisa confirmar o e-mail)?"; then
  setenv ENABLE_EMAIL_AUTOCONFIRM "false"
else
  setenv ENABLE_EMAIL_AUTOCONFIRM "true"
fi
echo "  Chave do login: se o Supabase da nuvem mostra o 'Legacy JWT secret' (Settings → JWT Keys),"
echo "  usar o mesmo aqui mantém todo mundo logado. Sem ele, cada pessoa entra de novo uma vez."
read -rsp "  Cole o Legacy JWT secret (não aparece; vazio = gerar novo/manter o atual): " LEGACY
echo
if [[ -n "$LEGACY" ]]; then
  mapfile -t KEYS < <(node -e '
    const c = require("crypto"), s = process.argv[1], now = Math.floor(Date.now() / 1000);
    const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    for (const role of ["anon", "service_role"]) {
      const h = b({ alg: "HS256", typ: "JWT" }), p = b({ role, iss: "supabase", iat: now, exp: now + 10 * 365 * 86400 });
      console.log(h + "." + p + "." + c.createHmac("sha256", s).update(h + "." + p).digest("base64url"));
    }' "$LEGACY")
  setenv JWT_SECRET "$LEGACY"
  setenv ANON_KEY "${KEYS[0]}"
  setenv SERVICE_ROLE_KEY "${KEYS[1]}"
  ok "chave do login igual à da nuvem (sessões continuam)"
fi
unset LEGACY
# Modelos de e-mail em português (os mesmos da nuvem, guardados em supabase/email-templates).
# O login busca cada modelo por endereço; o Caddy da API serve a pasta (passo 4).
sudo mkdir -p "$SB_DIR/email-templates"
sudo cp /opt/meumix/supabase/email-templates/*.html "$SB_DIR/email-templates/"
sudo chmod 755 "$SB_DIR/email-templates" && sudo chmod 644 "$SB_DIR/email-templates/"*.html
T="https://$PROD_API/email-templates"
cat >docker-compose.emails.yml <<YML
# Gerado por deploy/supabase-local/11-virada.sh: modelos e assuntos dos e-mails do login.
services:
  auth:
    environment:
      GOTRUE_MAILER_TEMPLATES_CONFIRMATION: "$T/confirm-signup.html"
      GOTRUE_MAILER_TEMPLATES_INVITE: "$T/invite-user.html"
      GOTRUE_MAILER_TEMPLATES_MAGIC_LINK: "$T/magic-link.html"
      GOTRUE_MAILER_TEMPLATES_EMAIL_CHANGE: "$T/change-email.html"
      GOTRUE_MAILER_TEMPLATES_RECOVERY: "$T/reset-password.html"
      GOTRUE_MAILER_TEMPLATES_REAUTHENTICATION: "$T/reauthentication.html"
      GOTRUE_MAILER_SUBJECTS_CONFIRMATION: "Confirme seu cadastro no MeuMix"
      GOTRUE_MAILER_SUBJECTS_INVITE: "Você foi convidado para o MeuMix"
      GOTRUE_MAILER_SUBJECTS_MAGIC_LINK: "Seu link de acesso ao MeuMix"
      GOTRUE_MAILER_SUBJECTS_EMAIL_CHANGE: "Confirme seu novo e-mail no MeuMix"
      GOTRUE_MAILER_SUBJECTS_RECOVERY: "Redefinir sua senha do MeuMix"
      GOTRUE_MAILER_SUBJECTS_REAUTHENTICATION: "Seu código de confirmação do MeuMix"
YML
CF="$(sb_env COMPOSE_FILE)"
[[ ":$CF:" == *":docker-compose.emails.yml:"* ]] || setenv COMPOSE_FILE "${CF:-docker-compose.yml}:docker-compose.emails.yml"
ok "modelos de e-mail em português configurados"
docker compose up -d --force-recreate >/dev/null
for _ in $(seq 1 60); do
  [[ "$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $(sb_env ANON_KEY)" http://127.0.0.1:8000/auth/v1/health)" == 200 ]] && break
  sleep 5
done
ok "Supabase local reiniciado com a configuração definitiva"

step "3/9 Site de ensaio desligado (o Supabase local fica)"
sudo systemctl stop meumix-teste 2>/dev/null || true
if [[ -f "$CADDY_TESTE" ]]; then sudo mv "$CADDY_TESTE" "$WORK/meumix-teste.caddy.removido"; fi

step "4/9 Endereço da API no Caddy: https://$PROD_API (só /auth, /rest e /realtime)"
NEW=$(mktemp)
cat >"$NEW" <<CADDY
# API do Supabase da VPS — gerado por deploy/supabase-local/11-virada.sh.
$PROD_API {
  @api path /auth/v1/* /rest/v1/* /realtime/v1/*
  handle @api {
    reverse_proxy 127.0.0.1:8000
  }
  handle_path /email-templates/* {
    root * $SB_DIR/email-templates
    file_server
  }
  handle {
    respond 404
  }
}
CADDY
sudo install -m 644 "$NEW" /etc/caddy/sites/meumix-api.caddy && rm -f "$NEW"
if ! caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>"$WORK/caddy.err"; then
  sudo rm -f /etc/caddy/sites/meumix-api.caddy; cat "$WORK/caddy.err"
  die "Caddy inválido; retirei o arquivo da API. A manutenção continua ligada: 10-manutencao.sh off para reabrir na nuvem."
fi
sudo systemctl reload caddy
for _ in $(seq 1 30); do
  [[ "$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $(sb_env ANON_KEY)" "https://$PROD_API/auth/v1/health")" == 200 ]] && break
  sleep 3
done
c=$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $(sb_env ANON_KEY)" "https://$PROD_API/auth/v1/health" || true)
[[ "$c" == 200 ]] || die "https://$PROD_API não respondeu ($c). Manutenção continua ligada: 10-manutencao.sh off para reabrir na nuvem. Veja: sudo journalctl -u caddy -n 30"
ok "https://$PROD_API respondendo (certificado emitido)"

step "5/9 Cópia final da nuvem (site parado: nada muda no meio)"
ask_cloud_url   # pedido uma vez só; vale para a cópia e para a comparação
bash "$HERE/03-copiar-banco.sh"
step "6/9 Comparação final"
bash "$HERE/04-comparar.sh" | tee "$WORK/11-comparacao.txt"
grep -q "IDÊNTICOS" "$WORK/11-comparacao.txt" || {
  warn "a comparação não deu idêntico. NÃO siga: rode 12-voltar-nuvem.sh (ou 10-manutencao.sh off) e cole o resultado."
  exit 1
}

step "7/9 Variáveis (VOCÊ troca; eu não mexo)"
echo "  a) $ENVF (na VPS, editor de sua preferência):"
echo "       NEXT_PUBLIC_SUPABASE_URL=https://$PROD_API"
echo "       NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=<ANON_KEY de $SB_DOCKER/.env>"
echo "       SUPABASE_SECRET_KEY=<SERVICE_ROLE_KEY de $SB_DOCKER/.env>"
echo "       (apague as linhas antigas NEXT_PUBLIC_SUPABASE_ANON_KEY/SUPABASE_SERVICE_ROLE_KEY, se houver)"
echo "     Para ver as chaves: grep -E '^(ANON_KEY|SERVICE_ROLE_KEY)=' $SB_DOCKER/.env"
echo "  b) GitHub → ardDiogo/meumix → Settings → Secrets and variables → Actions → Variables:"
echo "       NEXT_PUBLIC_SUPABASE_URL = https://$PROD_API"
echo "       NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = <a mesma ANON_KEY>"
echo "     (os próximos builds do GitHub já saem apontando para a VPS)"
cp -p "$ENVF" "$WORK/env.production.local.antes-virada" 2>/dev/null || sudo cp -p "$ENVF" "$WORK/env.production.local.antes-virada"
chmod 600 "$WORK/env.production.local.antes-virada" 2>/dev/null || true
pause_for "Troque as variáveis (a e b)."
grep -q "^NEXT_PUBLIC_SUPABASE_URL=https://$PROD_API" "$ENVF" || die "$ENVF ainda não aponta para https://$PROD_API"
ok "$ENVF aponta para a VPS (cópia do anterior em $WORK, para o plano B)"

step "8/9 Compilando o site aqui na VPS com as variáveis novas (~5-10 min) e reiniciando"
MEUMIX_BUILD_LOCAL=1 bash /opt/meumix/deploy/vps/update.sh
code=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:3000/api/version || true)
[[ "$code" == 200 ]] || die "o site não respondeu na porta 3000 (manutenção continua ligada; veja journalctl -u meumix@3000)"
ok "site respondendo com o Supabase da VPS"

step "9/9 Teste seu (só o seu IP vê o site agora)"
echo "  Em https://$PROD_HOST: entrar, painel do mix, rankings, perfil, bolão e o tempo real"
echo "  (dois aparelhos: mude algo como admin num deles e veja o outro atualizar)."
if confirm "Tudo certo? Reabrir o site para todo mundo?"; then
  # A atualização automática baixa o build do GitHub, feito com as Variables de lá. Se elas ainda
  # apontarem para a nuvem, a próxima atualização levaria o site de volta à nuvem (dados divididos).
  VARS_OK=0
  confirm "As Variables do GitHub (passo 7b) já apontam para https://$PROD_API?" && VARS_OK=1
  bash "$HERE/10-manutencao.sh" off
  if ((VARS_OK == 0)); then
    touch /opt/meumix/.auto-update-off
    warn "atualização automática PAUSADA até você trocar as Variables do GitHub (passo 7b)."
    echo "  Depois de trocar: rm /opt/meumix/.auto-update-off"
  fi
  echo
  echo "VIRADA FEITA. O Supabase da nuvem fica intacto por 2 semanas (plano B: 12-voltar-nuvem.sh)."
  echo "Agora: bash deploy/supabase-local/13-backup-diario.sh (backup diário)."
else
  echo "Site segue em manutenção. Para voltar à nuvem: bash deploy/supabase-local/12-voltar-nuvem.sh"
fi
