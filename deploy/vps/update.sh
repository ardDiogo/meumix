#!/usr/bin/env bash
# Atualiza o MeuMix na VPS com a versão nova do GitHub: bash /opt/meumix/deploy/vps/update.sh
# O site é compilado pelo GitHub (Actions → "Build da VPS"); aqui só baixa e reinicia (~1 min).
# Para compilar aqui mesmo (lento com 1 GB): MEUMIX_BUILD_LOCAL=1 bash deploy/vps/update.sh
set -euo pipefail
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
sudo systemctl restart meumix
for _ in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1:3000/api/time 2>/dev/null && break; sleep 2; done
curl -fsS -o /dev/null http://127.0.0.1:3000/api/time && echo "Atualizado: $(git log --oneline -1)"
