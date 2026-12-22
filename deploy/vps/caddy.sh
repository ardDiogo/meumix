#!/usr/bin/env bash
# Configuração do Caddy só do MeuMix (https + divisão entre os processos do site).
# A VPS pode ter outros sites (ex.: ArdBoost): este script NUNCA reescreve o Caddyfile
# principal com outros sites dentro. O MeuMix fica em /etc/caddy/sites/meumix.caddy e o
# Caddyfile principal só ganha a linha "import sites/*.caddy".
#
# O setup.sh chama este script; numa VPS já instalada basta rodar de novo:
#   MEUMIX_HOST=meumix.app.br bash /opt/meumix/deploy/vps/caddy.sh
#
# Arquivos do build (/_next/static/...: JavaScript, CSS, fontes) saem direto do disco pelo
# Caddy, sem passar pelo Node: o Node fica livre para as páginas. Esses arquivos têm o hash
# no nome (nunca mudam), então vão com cache de 1 ano, igual ao que o Next já mandava.
# Se o arquivo não estiver no disco (ex.: no meio de uma atualização), o pedido segue para o
# Next como antes. Desligar: MEUMIX_STATIC_DIRECT=0 bash deploy/vps/caddy.sh
set -euo pipefail
APP="${MEUMIX_APP:-/opt/meumix}"
MAIN=/etc/caddy/Caddyfile
SITES=/etc/caddy/sites
SITE="$SITES/meumix.caddy"
IMPORT="import sites/*.caddy"

HOST="${MEUMIX_HOST:-}"
[[ -n "$HOST" ]] || { echo "Informe o domínio: MEUMIX_HOST=meumix.app.br bash $0"; exit 1; }
PORTS="$(sed -n 's/^MEUMIX_PORTS=//p' "$APP/.env.instances" 2>/dev/null)"
PORTS="${PORTS:-3000}"
UPSTREAMS="$(for p in ${PORTS//,/ }; do printf '127.0.0.1:%s ' "$p"; done)"

# X-MM-Chegada: hora (ms) em que o pedido chegou aqui, antes da fila do site. Decide a ordem da
# lista de inscritos (src/lib/arrival.ts). Sempre substitui o valor que vier de fora.
PROXY="reverse_proxy $UPSTREAMS{
      lb_policy least_conn
      lb_try_duration 15s
      lb_try_interval 250ms
      header_up X-MM-Chegada {time.now.unix_ms}
    }"

if [[ "${MEUMIX_STATIC_DIRECT:-1}" == "1" ]]; then
  # O Caddy procura /_next/static/X em $APP/.caddy-root/_next/static/X; _next aponta para a
  # pasta .next (o link segue a troca de pasta que o fetch-build.sh faz).
  mkdir -p "$APP/.caddy-root"
  ln -sfn "$APP/.next" "$APP/.caddy-root/_next"
  if ! sudo -u caddy test -r "$APP/.next/BUILD_ID"; then
    echo "Aviso: o Caddy não consegue ler $APP/.next (permissões); os arquivos seguem pelo Next."
  fi
  BODY="@static path /_next/static/*
  handle @static {
    root * $APP/.caddy-root
    @ondisk file
    handle @ondisk {
      header Cache-Control \"public, max-age=31536000, immutable\"
      file_server
    }
    handle {
      $PROXY
    }
  }
  handle {
    $PROXY
  }"
else
  BODY="$PROXY"
fi

NEW_SITE="$(mktemp)"
cat >"$NEW_SITE" <<CADDY
# MeuMix — gerado por /opt/meumix/deploy/vps/caddy.sh (não edite: rode o script de novo).
$HOST {
  encode zstd gzip
  $BODY
}
CADDY

# Caddyfile principal: só acrescenta o import. Se ainda tiver o bloco antigo do MeuMix
# (instalações feitas pelo setup.sh antigo), tira só esse bloco; o resto fica como está.
NEW_MAIN="$(mktemp)"
if [[ -f "$MAIN" ]]; then
  awk -v host="$HOST" '
    # Pula o bloco que começa com "HOST {" no início da linha, contando as chaves.
    skip == 0 && $0 ~ "^" host "[[:space:]]*\\{" { skip = 1; depth = 0 }
    skip == 1 {
      depth += gsub(/\{/, "{") - gsub(/\}/, "}")
      if (depth <= 0) skip = 2
      next
    }
    { print }
  ' "$MAIN" >"$NEW_MAIN"
fi
grep -qxF "$IMPORT" "$NEW_MAIN" || printf '%s\n' "$IMPORT" >>"$NEW_MAIN"

# Confere tudo junto (com os outros sites) antes de trocar; se algo falhar, nada muda.
sudo mkdir -p "$SITES"
STAMP="$(date +%Y%m%d-%H%M%S)"
[[ -f "$MAIN" ]] && sudo cp -p "$MAIN" "$MAIN.bak-$STAMP"
[[ -f "$SITE" ]] && sudo cp -p "$SITE" "$SITE.bak-$STAMP.old"
sudo install -m 644 "$NEW_SITE" "$SITE"
sudo install -m 644 "$NEW_MAIN" "$MAIN"
rm -f "$NEW_SITE" "$NEW_MAIN"
if ! caddy validate --adapter caddyfile --config "$MAIN" >/dev/null 2>/tmp/meumix-caddy.err; then
  echo "Configuração inválida; voltando ao que estava:"
  cat /tmp/meumix-caddy.err
  [[ -f "$MAIN.bak-$STAMP" ]] && sudo cp -p "$MAIN.bak-$STAMP" "$MAIN"
  if [[ -f "$SITE.bak-$STAMP.old" ]]; then sudo cp -p "$SITE.bak-$STAMP.old" "$SITE"; else sudo rm -f "$SITE"; fi
  exit 1
fi
sudo systemctl reload caddy
echo "Caddy: https://$HOST → portas $PORTS (arquivos do build direto do disco: ${MEUMIX_STATIC_DIRECT:-1})"
echo "Cópia do Caddyfile anterior: $MAIN.bak-$STAMP"
