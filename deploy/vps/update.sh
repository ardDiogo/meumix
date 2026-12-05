#!/usr/bin/env bash
# Atualiza o MeuMix na VPS com a versão nova do GitHub: bash /opt/meumix/deploy/vps/update.sh
# O site é compilado pelo GitHub (Actions → "Build da VPS"); aqui só baixa e reinicia (~1 min).
# Com mais de um processo, reinicia um de cada vez: o Caddy manda os acessos para o outro
# enquanto isso (sem queda). Para compilar aqui mesmo (lento com 1 GB):
#   MEUMIX_BUILD_LOCAL=1 bash deploy/vps/update.sh
set -euo pipefail
# Tudo entre chaves: o bash lê o arquivo inteiro antes de rodar (o git pull pode trocá-lo).
{
# Rodado como root: roda como o dono da pasta (os arquivos do site são dele; o git recusa
# a pasta de outro usuário). O sudo dos reinícios pode pedir a senha desse usuário.
if [[ "$(id -u)" == 0 ]]; then
  OWNER="$(stat -c %U /opt/meumix)"
  if [[ "$OWNER" != root ]]; then
    echo "Rodando como $OWNER (dono de /opt/meumix)..."
    exec runuser -u "$OWNER" -- bash "$(realpath "$0")" "$@"
  fi
fi
cd /opt/meumix
git pull --ff-only
# Dependências só quando mudam (npm ci leva minutos no disco da VPS).
if [[ "$(sha256sum package-lock.json)" != "$(cat .deps-hash 2>/dev/null)" || ! -d node_modules ]]; then
  npm ci --no-audit --no-fund
  sha256sum package-lock.json > .deps-hash
fi
if [[ "${MEUMIX_BUILD_LOCAL:-}" == "1" ]]; then
  MEUMIX_LOW_MEMORY=1 NODE_OPTIONS=--max-old-space-size=2560 npm run build
else
  bash deploy/vps/fetch-build.sh
fi
echo "VERCEL_GIT_COMMIT_SHA=$(git rev-parse HEAD)" > .env.version

up() { curl -fsS -o /dev/null "http://127.0.0.1:$1/api/time" 2>/dev/null; }
wait_up() { for _ in $(seq 1 45); do up "$1" && return 0; sleep 2; done; return 1; }

if [[ -f /etc/systemd/system/meumix.service ]]; then
  # Instalação antiga (um serviço só).
  sudo systemctl restart meumix
  wait_up 3000 || { echo "O site não voltou. Veja: sudo journalctl -u meumix -n 50"; exit 1; }
else
  PORTS="$(sed -n 's/^MEUMIX_PORTS=//p' .env.instances 2>/dev/null)"
  for p in ${PORTS//,/ }; do
    sudo systemctl restart "meumix@$p"
    wait_up "$p" || { echo "A porta $p não voltou. Veja: sudo journalctl -u meumix@$p -n 50"; exit 1; }
  done
fi
echo "Atualizado: $(git log --oneline -1)"
exit
}
