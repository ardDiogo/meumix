#!/usr/bin/env bash
# Etapa 2 — instala o Supabase local (Docker) EM PARALELO ao site atual.
#   bash deploy/supabase-local/02-instalar-supabase.sh 2>&1 | tee ~/ensaio-supabase/02-instalar.txt
#
# - Usa o docker-compose oficial do Supabase (mesmo Postgres, login, API e tempo real da nuvem).
# - Todas as portas ficam SÓ na própria máquina (127.0.0.1); o script confere e para se alguma
#   ficar aberta para a internet.
# - Cadastro de contas novas desligado e sem e-mail (é só ensaio).
# - Não toca no site atual, nas variáveis dele nem no Caddy do MeuMix.
# Rodar de novo é seguro: reaproveita o que já existe (segredos incluídos).
source "$(dirname "$0")/00-config.sh"

say "1/7 Conferências"
FREE_GB=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
((FREE_GB >= 10)) || die "só $FREE_GB GB livres em / (precisa de 10+)"
for p in 8000 8443 5432 6543 4000; do
  if [[ "$(ss -ltn "sport = :$p")" == *LISTEN* ]] && ! grep -q '^supabase-' <<<"$(docker ps --format '{{.Names}}' 2>/dev/null)"; then
    die "a porta $p já está em uso por outro programa (veja o diagnóstico)"
  fi
done
ok "disco e portas"
echo "API de ensaio: https://$API_HOST"
confirm "Continuar com a instalação?" || exit 0

say "2/7 Docker"
if ! command -v docker >/dev/null; then
  sudo install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  sudo chmod a+r /etc/apt/keyrings/docker.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" |
    sudo tee /etc/apt/sources.list.d/docker.list >/dev/null
  sudo apt-get update -y
  sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
  sudo usermod -aG docker "$USER"
fi
docker --version
CV=$(docker compose version --short | sed 's/^v//')
printf '%s\n2.24.4\n' "$CV" | sort -V -C 2>/dev/null && die "docker compose $CV é antigo (precisa de 2.24.4+): sudo apt-get install --only-upgrade docker-compose-plugin"
ok "docker compose $CV"

say "3/7 Arquivos oficiais do Supabase (pasta docker/ do repositório supabase/supabase)"
sudo mkdir -p "$SB_DIR" && sudo chown "$USER:$USER" "$SB_DIR"
if [[ ! -d "$SB_DIR/repo/.git" ]]; then
  git clone -q --depth 1 --filter=blob:none --sparse https://github.com/supabase/supabase "$SB_DIR/repo"
  git -C "$SB_DIR/repo" sparse-checkout set docker
fi
ln -sfn "$SB_DIR/repo/docker" "$SB_DOCKER"
echo "Versão dos arquivos: $(git -C "$SB_DIR/repo" log -1 --format='%h %cs')"

say "4/7 Segredos do Supabase local (gerados aqui; ficam só em $SB_DOCKER/.env)"
cd "$SB_DOCKER"
setenv() { # setenv CHAVE VALOR: troca a linha ou acrescenta
  if grep -q "^$1=" .env; then
    local v="${2//\\/\\\\}"; v="${v//|/\\|}"; v="${v//&/\\&}"
    sed -i "s|^$1=.*|$1=$v|" .env
  else
    printf '%s=%s\n' "$1" "$2" >>.env
  fi
}
if [[ ! -f .env.ensaio-gerado ]]; then
  cp .env.example .env
  chmod 600 .env
  JWT_SECRET=$(openssl rand -hex 32)
  mapfile -t KEYS < <(node -e '
    const c = require("crypto"), s = process.argv[1], now = Math.floor(Date.now() / 1000);
    const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
    for (const role of ["anon", "service_role"]) {
      const h = b({ alg: "HS256", typ: "JWT" }), p = b({ role, iss: "supabase", iat: now, exp: now + 10 * 365 * 86400 });
      console.log(h + "." + p + "." + c.createHmac("sha256", s).update(h + "." + p).digest("base64url"));
    }' "$JWT_SECRET")
  setenv POSTGRES_PASSWORD "$(openssl rand -hex 24)"
  setenv JWT_SECRET "$JWT_SECRET"
  setenv ANON_KEY "${KEYS[0]}"
  setenv SERVICE_ROLE_KEY "${KEYS[1]}"
  setenv DASHBOARD_USERNAME "ensaio"
  setenv DASHBOARD_PASSWORD "$(openssl rand -hex 16)"
  setenv SECRET_KEY_BASE "$(openssl rand -hex 32)"
  setenv VAULT_ENC_KEY "$(openssl rand -hex 16)"
  setenv PG_META_CRYPTO_KEY "$(openssl rand -hex 16)"
  setenv LOGFLARE_PUBLIC_ACCESS_TOKEN "$(openssl rand -hex 24)"
  setenv LOGFLARE_PRIVATE_ACCESS_TOKEN "$(openssl rand -hex 24)"
  setenv POOLER_TENANT_ID "meumix"
  touch .env.ensaio-gerado
  ok "segredos novos gerados"
else
  ok "segredos já existiam (mantidos)"
fi
setenv SITE_URL "https://$SITE_HOST"
setenv ADDITIONAL_REDIRECT_URLS "https://$SITE_HOST/**"
setenv API_EXTERNAL_URL "https://$API_HOST"
setenv SUPABASE_PUBLIC_URL "https://$API_HOST"
setenv DISABLE_SIGNUP "true"
setenv ENABLE_EMAIL_AUTOCONFIRM "false"
setenv ENABLE_ANONYMOUS_USERS "false"
setenv ENABLE_PHONE_SIGNUP "false"
setenv JWT_EXPIRY "3600"

say "5/7 Portas só na própria máquina"
cat > docker-compose.override.yml <<'YML'
# Ensaio MeuMix: nenhuma porta aberta para a internet (o Caddy publica só o necessário).
services:
  kong:
    ports: !override
      - "127.0.0.1:${KONG_HTTP_PORT}:8000/tcp"
      - "127.0.0.1:${KONG_HTTPS_PORT}:8443/tcp"
  supavisor:
    ports: !override
      - "127.0.0.1:${POSTGRES_PORT}:5432"
      - "127.0.0.1:${POOLER_PROXY_PORT_TRANSACTION}:6543"
  analytics:
    ports: !override
      - "127.0.0.1:4000:4000"
YML
docker compose config --format json >"$WORK/compose.json" || die "docker compose não aceitou a configuração (cole a mensagem acima)"
python3 - "$WORK/compose.json" <<'PY' || die "há porta aberta para a internet; nada foi iniciado"
import json, sys
cfg = json.load(open(sys.argv[1]))
bad = []
for name, svc in cfg.get("services", {}).items():
    for p in svc.get("ports", []) or []:
        if p.get("published") and p.get("host_ip") not in ("127.0.0.1", "::1"):
            bad.append(f"{name}: {p.get('host_ip') or '0.0.0.0'}:{p['published']}")
print("\n".join(bad) if bad else "  todas as portas em 127.0.0.1")
sys.exit(1 if bad else 0)
PY
rm -f "$WORK/compose.json" # contém os segredos

say "6/7 Baixando as imagens e subindo (alguns minutos)"
docker compose pull -q
docker compose up -d
echo "Esperando ficar pronto..."
ANON=$(sb_env ANON_KEY)
for _ in $(seq 1 60); do
  a=$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $ANON" http://127.0.0.1:8000/auth/v1/health || true)
  r=$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $ANON" -H "Authorization: Bearer $ANON" http://127.0.0.1:8000/rest/v1/ || true)
  [[ "$a" == 200 && "$r" == 200 ]] && break
  sleep 5
done
[[ "$a" == 200 ]] && ok "login (auth) respondendo" || warn "auth: $a"
[[ "$r" == 200 ]] && ok "API (rest) respondendo" || warn "rest: $r"
docker compose ps --format '  {{.Name}}: {{.Status}}'

say "7/7 Conferências do banco local"
for _ in $(seq 1 24); do
  [[ "$(local_psql -tAc "select to_regprocedure('realtime.send(jsonb, text, text, boolean)') is not null" 2>/dev/null)" == t ]] && break
  sleep 5
done
[[ "$(local_psql -tAc "select to_regprocedure('realtime.send(jsonb, text, text, boolean)') is not null")" == t ]] &&
  ok "realtime.send existe (avisos da Fase 2)" || warn "realtime.send ainda não existe (o tempo real pode estar subindo; rode de novo em 1 min)"
echo "Postgres local: $(local_psql -tAc 'show server_version')"
free -h | sed -n 2p | awk '{print "Memória da VPS agora: " $3 " usados de " $2}'

echo
echo "Supabase local no ar, só na própria máquina. Próximo: etapa 3 (copiar o banco)."
echo "Painel (Studio), se quiser olhar: do seu computador, ssh -L 8000:127.0.0.1:8000 USUARIO@$VPS_IP"
echo "  e abra http://localhost:8000 (usuário: ensaio; senha: grep DASHBOARD_PASSWORD $SB_DOCKER/.env)"
