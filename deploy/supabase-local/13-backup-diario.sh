#!/usr/bin/env bash
# Backup diário do Supabase da VPS (depois da virada): agenda o 07-backup.sh no cron às 04:17
# (backup + restauração de teste + guarda 7) e, se configurado, manda uma cópia para fora da
# VPS com o rclone (ex.: Cloudflare R2 gratuito). Rodar de novo é seguro.
#   bash deploy/supabase-local/13-backup-diario.sh            # instala/atualiza
#   bash deploy/supabase-local/13-backup-diario.sh --remove   # tira do cron
#
# Cópia fora da VPS (recomendado): instale o rclone (sudo apt-get install -y rclone), configure
# um destino com "rclone config" (ex.: nome r2, tipo s3, provedor Cloudflare; as chaves você
# digita lá, na VPS) e crie ~/.config/meumix-backup.env com uma linha:
#   RCLONE_DEST=r2:meumix-backups
source "$(dirname "$0")/00-config.sh"
HERE="$(cd "$(dirname "$0")" && pwd)"
LINE="17 4 * * * bash $HERE/07-backup.sh >>$WORK/backup-diario.log 2>&1 # meumix-backup"

if [[ "${1:-}" == "--remove" ]]; then
  ( crontab -l 2>/dev/null | grep -v meumix-backup || true ) | crontab -
  ok "backup diário removido do cron"
  exit 0
fi
( { crontab -l 2>/dev/null || true; } | { grep -v meumix-backup || true; }; echo "$LINE" ) | crontab -
ok "agendado: todo dia às 04:17 (log: $WORK/backup-diario.log)"
if [[ -f ~/.config/meumix-backup.env ]] && command -v rclone >/dev/null; then
  ok "cópia fora da VPS: $(sed -n 's/^RCLONE_DEST=//p' ~/.config/meumix-backup.env)"
else
  warn "sem cópia fora da VPS ainda (veja o topo deste script). Só na VPS, um problema no disco leva os backups junto."
fi
echo "Rodando um backup agora para conferir..."
bash "$HERE/07-backup.sh"
