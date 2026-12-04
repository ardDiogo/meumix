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
# Guarda os arquivos do build anterior por 7 dias: quem estava com a página aberta (ou o
# processo que ainda não reiniciou) continua achando o JavaScript que pediu. Nomes com hash:
# não sobrescreve nada do build novo.
if [[ -d .next.old/static ]]; then
  cp -rn --preserve=timestamps .next.old/static/. .next/static/ 2>/dev/null || true
  find .next/static -type f -mtime +7 -delete 2>/dev/null || true
  find .next/static -type d -empty -delete 2>/dev/null || true
fi
rm -rf .next.old
echo "Build ${WANT:0:7} instalado."
