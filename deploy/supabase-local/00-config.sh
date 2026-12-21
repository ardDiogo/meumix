#!/usr/bin/env bash
# Configuração comum do ensaio do Supabase na VPS (lido pelos outros scripts; não rode sozinho).
# Nada aqui toca no site atual (/opt/meumix, meumix@3000/3001, /etc/caddy/sites/meumix.caddy).
set -euo pipefail

SB_DIR="${SB_DIR:-/opt/supabase-local}"        # Supabase local (Docker)
SB_DOCKER="$SB_DIR/docker"                     # pasta docker/ do repositório oficial
SB_REF="${SB_REF:-self-hosted/v0.8.7}"          # versão oficial do self-hosting (testada aqui)
TESTE_DIR="${TESTE_DIR:-/opt/meumix-teste}"    # cópia do site só para o ensaio
TESTE_PORT="${TESTE_PORT:-3100}"               # porta do site de ensaio (só da máquina)
WORK="${WORK:-$HOME/ensaio-supabase}"          # dumps, comparações e relatórios do ensaio
BACKUP_DIR="${BACKUP_DIR:-/var/backups/meumix-db}"
CADDY_TESTE=/etc/caddy/sites/meumix-teste.caddy
DB_CONTAINER=supabase-db

# Endereços de ensaio sem mexer no DNS: sslip.io (api-teste.203-0-113-10.sslip.io → 203.0.113.10).
if [[ -z "${VPS_IP:-}" ]]; then
  VPS_IP="$(curl -fsS4 https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')"
fi
SSLIP="${VPS_IP//./-}.sslip.io"
API_HOST="${API_HOST:-api-teste.$SSLIP}"
SITE_HOST="${SITE_HOST:-teste.$SSLIP}"

mkdir -p "$WORK"

say() { printf '\n\033[1;33m==> %s\033[0m\n' "$*"; }
ok() { printf '\033[1;32m  ok\033[0m %s\n' "$*"; }
warn() { printf '\033[1;31m  atenção:\033[0m %s\n' "$*"; }
die() { printf '\n\033[1;31mPAROU: %s\033[0m\n' "$*" >&2; exit 1; }

# Pergunta sim/não (padrão: não).
confirm() {
  local r
  read -rp "$1 [s/N] " r
  [[ "$r" =~ ^[sS]$ ]]
}

# psql dentro do container do banco local (usuário postgres, senha do .env local).
# Fuso e casas decimais fixos: as comparações com a nuvem usam o texto das linhas.
local_psql() {
  docker exec -i -e PGPASSWORD="$(sb_env POSTGRES_PASSWORD)" -e PGTZ=UTC "$DB_CONTAINER" \
    psql -h 127.0.0.1 -U "${LOCAL_PGUSER:-postgres}" -d postgres -v ON_ERROR_STOP=1 "$@"
}

# Endereço do banco da nuvem: perguntado na hora, fica só na memória deste terminal
# (nunca vai para arquivo, log ou histórico).
ask_cloud_url() {
  if [[ -z "${CLOUD_DB_URL:-}" ]]; then
    echo "Cole o endereço do banco da NUVEM (Supabase → Connect → Session pooler, com a senha)."
    echo "Não aparece na tela e não é salvo em lugar nenhum."
    read -rsp "CLOUD_DB_URL: " CLOUD_DB_URL
    echo
  fi
  [[ "$CLOUD_DB_URL" == postgres* ]] || die "endereço inválido (deve começar com postgresql://)"
  export CLOUD_DB_URL
}

# psql apontando para a nuvem, com o cliente do container local. Os scripts só LEEM da nuvem:
# toda sessão começa com "set default_transaction_read_only = on" (ver cloud_read).
cloud_psql() {
  docker exec -i -e CLOUD_DB_URL -e PGTZ=UTC "$DB_CONTAINER" \
    sh -c 'psql "$CLOUD_DB_URL" -v ON_ERROR_STOP=1 "$@"' psql "$@"
}

# Roda o SQL da entrada padrão na nuvem em modo só leitura.
cloud_read() {
  { echo "set default_transaction_read_only = on; set statement_timeout = '120s';"; cat; } | cloud_psql "$@"
}

# docker sem sudo quando o usuário já está no grupo; senão, com sudo.
docker() {
  if [[ -w /var/run/docker.sock ]]; then command docker "$@"; else sudo --preserve-env=CLOUD_DB_URL docker "$@"; fi
}

# Lê uma variável do .env do Supabase local (sem imprimir).
sb_env() { sed -n "s/^$1=//p" "$SB_DOCKER/.env" | tail -1; }
