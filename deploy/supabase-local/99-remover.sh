#!/usr/bin/env bash
# Desfaz o ensaio: tira o site de ensaio, o endereço no Caddy, o Supabase local e as cópias do
# banco (que têm dados reais). O site oficial não é tocado. O Docker continua instalado.
#   bash deploy/supabase-local/99-remover.sh
source "$(dirname "$0")/00-config.sh"

echo "Vai remover: serviço meumix-teste, $CADDY_TESTE, Supabase local ($SB_DIR), $TESTE_DIR e $WORK."
confirm "Remover o ensaio?" || exit 0

say "Site de ensaio"
sudo systemctl stop meumix-teste 2>/dev/null && ok "parado" || echo "  não estava rodando"

say "Caddy (só o arquivo do ensaio)"
if [[ -f "$CADDY_TESTE" ]]; then
  sudo mv "$CADDY_TESTE" "$WORK/meumix-teste.caddy.removido" 2>/dev/null || sudo rm -f "$CADDY_TESTE"
  if caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>&1; then
    sudo systemctl reload caddy && ok "recarregado (site oficial igual)"
  else
    warn "o Caddy não validou sem o arquivo do ensaio; não recarreguei (o site oficial segue como estava). Cole: caddy validate --config /etc/caddy/Caddyfile"
  fi
fi

say "Supabase local"
if [[ -d "$SB_DOCKER" ]]; then
  (cd "$SB_DOCKER" && docker compose down -v --remove-orphans) || true
fi
sudo rm -rf "$SB_DIR" && ok "removido (com o banco local)"

say "Cópia do site e arquivos do ensaio (dumps com dados reais)"
sudo rm -rf "$TESTE_DIR" "$WORK" && ok "removidos"

if [[ -d "$BACKUP_DIR" ]] && confirm "Apagar também os backups de ensaio em $BACKUP_DIR?"; then
  sudo rm -rf "$BACKUP_DIR" && ok "backups apagados"
fi
if confirm "Liberar o espaço das imagens do Docker (~3-5 GB)?"; then
  docker image prune -af >/dev/null && ok "imagens removidas"
fi
echo
echo "Ensaio removido. O site oficial e o Supabase da nuvem seguem exatamente como estavam."
