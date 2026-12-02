#!/usr/bin/env bash
# MeuMix numa VPS (Ubuntu 24.04: Google Cloud e2-micro ou Oracle Cloud). Rode com o seu usuário (não root):
#   bash setup.sh
# Faz: pacotes, Node 22, Caddy (https automático), firewall da Oracle, swap, clona o repositório,
# pede as variáveis, compila, cria o serviço (reinicia sozinho) e agenda as rotinas (cron).
set -euo pipefail

REPO="git@github.com:ardDiogo/meumix.git"
BRANCH="claude/amazing-mendel-72nzru"
APP="/opt/meumix"
PORT=3000

say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }

IP="$(curl -fsS https://api.ipify.org)"
# Endereço com https sem comprar domínio: 203-0-113-10.sslip.io aponta para 203.0.113.10.
HOST="${MEUMIX_HOST:-${IP//./-}.sslip.io}"
say "IP público: $IP · endereço do site: https://$HOST"

say "1/9 Pacotes do sistema"
sudo apt-get update -y
sudo DEBIAN_FRONTEND=noninteractive apt-get upgrade -y
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y git curl ca-certificates gnupg \
  debian-keyring debian-archive-keyring apt-transport-https iptables-persistent

say "2/9 Node.js 22"
if ! command -v node >/dev/null || [[ "$(node -v)" != v22* ]]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
node -v

say "3/9 Caddy (https automático)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list >/dev/null
  sudo apt-get update -y && sudo apt-get install -y caddy
fi

say "4/9 Firewall (só a imagem da Oracle bloqueia 80/443; no Google Cloud o firewall é o do painel)"
if sudo iptables -S INPUT | grep -q -- '-j REJECT'; then
  for p in 80 443; do
    sudo iptables -C INPUT -p tcp --dport "$p" -m state --state NEW -j ACCEPT 2>/dev/null ||
      sudo iptables -I INPUT 1 -p tcp --dport "$p" -m state --state NEW -j ACCEPT
  done
  sudo netfilter-persistent save
else
  echo "Sem bloqueio local: nada a fazer."
fi

say "5/9 Swap de 4 GB (a compilação do Next.js usa bastante memória)"
if ! swapon --show | grep -q /swapfile; then
  sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
  grep -q /swapfile /etc/fstab || echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
fi

say "6/9 Acesso de leitura ao repositório no GitHub"
# Repositório público: baixa por https, sem chave. Se ficar privado, usa uma Deploy key.
if git ls-remote "https://github.com/ardDiogo/meumix.git" >/dev/null 2>&1; then
  REPO="https://github.com/ardDiogo/meumix.git"
  echo "Repositório público: sem chave."
else
  mkdir -p ~/.ssh && chmod 700 ~/.ssh
  [[ -f ~/.ssh/meumix_deploy ]] || ssh-keygen -t ed25519 -N "" -f ~/.ssh/meumix_deploy -C "meumix-vps" >/dev/null
  grep -q meumix_deploy ~/.ssh/config 2>/dev/null ||
    printf 'Host github.com\n  IdentityFile ~/.ssh/meumix_deploy\n  IdentitiesOnly yes\n' >> ~/.ssh/config
  ssh-keyscan -t ed25519 github.com >> ~/.ssh/known_hosts 2>/dev/null
  if ! git ls-remote "$REPO" >/dev/null 2>&1; then
    echo
    echo "Copie a chave abaixo e adicione em: GitHub → ardDiogo/meumix → Settings → Deploy keys → Add deploy key"
    echo "(Title: meumix-vps · deixe \"Allow write access\" DESMARCADO)"
    echo
    cat ~/.ssh/meumix_deploy.pub
    echo
    read -rp "Depois de adicionar, aperte Enter... " _
    git ls-remote "$REPO" >/dev/null
  fi
fi
if [[ ! -d "$APP/.git" ]]; then
  sudo mkdir -p "$APP" && sudo chown "$USER:$USER" "$APP"
  git clone -b "$BRANCH" "$REPO" "$APP"
fi

say "7/9 Variáveis do site"
ENV="$APP/.env.production.local"
# Mudando de VPS: o arquivo da VPS antiga colado em ~/meumix.env é usado direto.
if [[ ! -f "$ENV" && -s "$HOME/meumix.env" ]]; then
  cp "$HOME/meumix.env" "$ENV"
  echo "Usando as variáveis de ~/meumix.env."
fi
if [[ ! -f "$ENV" ]]; then
  cp "$APP/deploy/vps/env.example" "$ENV"
  echo "Abra o arquivo e cole os valores (os mesmos da Vercel → Settings → Environment Variables)."
  read -rp "Aperte Enter para abrir o editor (salvar: Ctrl+O, Enter · sair: Ctrl+X)... " _
  nano "$ENV"
fi
chmod 600 "$ENV"
# Endereço do site (o código usa este nome, que vinha da Vercel).
grep -q '^VERCEL_PROJECT_PRODUCTION_URL=' "$ENV" && sed -i "s|^VERCEL_PROJECT_PRODUCTION_URL=.*|VERCEL_PROJECT_PRODUCTION_URL=$HOST|" "$ENV" ||
  echo "VERCEL_PROJECT_PRODUCTION_URL=$HOST" >> "$ENV"
grep -q '^NEXT_PUBLIC_SUPABASE_URL=.\+' "$ENV" || { echo "Falta NEXT_PUBLIC_SUPABASE_URL em $ENV"; exit 1; }
grep -q '^CRON_SECRET=.\+' "$ENV" || { echo "Falta CRON_SECRET em $ENV"; exit 1; }

say "8/9 Dependências e o site já compilado pelo GitHub"
cd "$APP"
echo "VERCEL_GIT_COMMIT_SHA=$(git rev-parse HEAD)" > "$APP/.env.version"
if [[ "$(sha256sum package-lock.json)" != "$(cat .deps-hash 2>/dev/null)" || ! -d node_modules ]]; then
  npm ci --no-audit --no-fund
  sha256sum package-lock.json > .deps-hash
fi
if [[ "${MEUMIX_BUILD_LOCAL:-}" == "1" ]]; then
  MEUMIX_LOW_MEMORY=1 NODE_OPTIONS=--max-old-space-size=2560 npm run build
else
  bash deploy/vps/fetch-build.sh
fi

# Um processo do site por núcleo (até 2), cada um numa porta; o Caddy divide os acessos e,
# se um estiver reiniciando, manda para o outro (atualização sem queda). Máquina pequena
# (1 núcleo ou menos de 3 GB): um só. Forçar: MEUMIX_INSTANCES=1 (ou 2) bash setup.sh
CORES="$(nproc)"
MEM_MB="$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)"
INSTANCES="${MEUMIX_INSTANCES:-$(( CORES >= 2 && MEM_MB >= 3000 ? 2 : 1 ))}"
PORTS=()
for i in $(seq 0 $(( INSTANCES - 1 ))); do PORTS+=($(( PORT + i ))); done
echo "Processos do site: ${#PORTS[@]} (portas ${PORTS[*]})"
echo "MEUMIX_PORTS=$(IFS=,; echo "${PORTS[*]}")" > "$APP/.env.instances"

sudo tee /etc/systemd/system/meumix@.service >/dev/null <<UNIT
[Unit]
Description=MeuMix (Next.js, porta %i)
After=network-online.target

[Service]
User=$USER
WorkingDirectory=$APP
Environment=NODE_ENV=production
Environment=PORT=%i
EnvironmentFile=-$APP/.env.version
EnvironmentFile=-$APP/.env.instances
ExecStart=/usr/bin/npx next start -p %i -H 127.0.0.1
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT
# Instalação antiga (um serviço "meumix" só): sai.
if [[ -f /etc/systemd/system/meumix.service ]]; then
  sudo systemctl disable --now meumix 2>/dev/null || true
  sudo rm -f /etc/systemd/system/meumix.service
fi
sudo systemctl daemon-reload
# Portas que não fazem mais parte (ex.: voltou para 1 processo).
for unit in $(systemctl list-units --all --plain --no-legend 'meumix@*' | awk '{print $1}'); do
  port="${unit#meumix@}"; port="${port%.service}"
  [[ " ${PORTS[*]} " == *" $port "* ]] || sudo systemctl disable --now "$unit" || true
done
for p in "${PORTS[@]}"; do
  sudo systemctl enable "meumix@$p" >/dev/null 2>&1
  sudo systemctl restart "meumix@$p"
done

UPSTREAMS="$(printf '127.0.0.1:%s ' "${PORTS[@]}")"
sudo tee /etc/caddy/Caddyfile >/dev/null <<CADDY
$HOST {
  encode zstd gzip
  reverse_proxy $UPSTREAMS{
    lb_policy least_conn
    lb_try_duration 15s
    lb_try_interval 250ms
  }
}
CADDY
sudo systemctl reload caddy

say "9/9 Rotinas (as mesmas que a Vercel e o cron-job.org faziam)"
SECRET="$(grep '^CRON_SECRET=' "$ENV" | cut -d= -f2-)"
CURL="curl -fsS -m 120 -H 'Authorization: Bearer $SECRET'"
( { crontab -l 2>/dev/null || true; } | { grep -v meumix-cron || true; }
  echo "*/5 * * * * $CURL https://$HOST/api/cron/avisos >/dev/null 2>&1 # meumix-cron"
  echo "17 6 * * * $CURL https://$HOST/api/cron/retencao >/dev/null 2>&1 # meumix-cron"
  echo "27 6 * * * $CURL https://$HOST/api/cron/insignias >/dev/null 2>&1 # meumix-cron"
) | crontab -

for _ in $(seq 1 30); do curl -fsS -o /dev/null "http://127.0.0.1:$PORT/api/time" 2>/dev/null && break; sleep 2; done
if curl -fsS -o /dev/null "http://127.0.0.1:$PORT/api/time"; then
  say "Pronto! Site: https://$HOST"
  echo "Falta: no Supabase → Authentication → URL Configuration, coloque https://$HOST como Site URL"
  echo "e adicione https://$HOST/** em Redirect URLs. Desligue o aviso no cron-job.org (agora roda aqui)."
else
  echo "O site não respondeu. Veja: sudo journalctl -u meumix@$PORT -n 50"
fi
