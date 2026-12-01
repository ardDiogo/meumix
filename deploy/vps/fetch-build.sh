#!/usr/bin/env bash
# Baixa o site já compilado pelo GitHub (.github/workflows/vps-build.yml) para a versão em que
# o repositório está (git HEAD) e troca a pasta .next. A VPS de 1 GB não precisa compilar.
# Uso: bash deploy/vps/fetch-build.sh   (dentro de /opt/meumix)
set -euo pipefail
cd "$(dirname "$0")/../.."
BASE="https://github.com/ardDiogo/meumix/releases/download/vps-build"
WANT="$(git rev-parse HEAD)"

# O GitHub leva uns 3–5 min para compilar depois do push: espera até 20 min.
for i in $(seq 1 40); do
  GOT="$(curl -fsSL "$BASE/meumix-next.sha?t=$(date +%s)" 2>/dev/null | tr -d '[:space:]' || true)"
  [[ "$GOT" == "$WANT" ]] && break
  NOW="${GOT:-nenhum}"
  echo "Esperando o GitHub compilar ${WANT:0:7} (pronto agora: ${NOW:0:7})... $i/40"
  sleep 30
done
[[ "$GOT" == "$WANT" ]] || { echo "O build de ${WANT:0:7} não ficou pronto. Veja a aba Actions no GitHub."; exit 1; }

rm -rf .next.new && mkdir .next.new
curl -fsSL "$BASE/meumix-next.tar.gz" | tar -xz -C .next.new --strip-components=1
[[ "$(cat .next.new/MEUMIX_COMMIT)" == "$WANT" ]] || { echo "Build baixado não é ${WANT:0:7}; tente de novo."; exit 1; }
rm -rf .next.old
[[ -d .next ]] && mv .next .next.old
mv .next.new .next
rm -rf .next.old
echo "Build ${WANT:0:7} instalado."
