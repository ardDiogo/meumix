#!/usr/bin/env bash
# Atualiza o MeuMix na VPS com a versão nova do GitHub: bash /opt/meumix/deploy/vps/update.sh
set -euo pipefail
cd /opt/meumix
git pull --ff-only
echo "VERCEL_GIT_COMMIT_SHA=$(git rev-parse HEAD)" > .env.version
npm ci --no-audit --no-fund
MEUMIX_LOW_MEMORY=1 NODE_OPTIONS=--max-old-space-size=2560 npm run build
sudo systemctl restart meumix
sleep 3
curl -fsS -o /dev/null http://127.0.0.1:3000/api/time && echo "Atualizado: $(git log --oneline -1)"
