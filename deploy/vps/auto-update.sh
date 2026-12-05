#!/usr/bin/env bash
# Atualização automática: o cron roda isto a cada 2 min (instalar: auto-update-install.sh).
# Se a branch no GitHub tem um commit novo E o GitHub já terminou de compilar esse commit
# (release vps-build), roda o update.sh (reinicia um processo de cada vez, sem queda).
# Nada novo: sai sem fazer nada. Log: /opt/meumix/.auto-update.log
set -euo pipefail
main() {
  cd /opt/meumix
  exec 9>/tmp/meumix-update.lock
  flock -n 9 || return 0 # outra atualização em andamento
  [[ -f .auto-update-off ]] && return 0 # pausa: touch /opt/meumix/.auto-update-off

  local branch remote live ready
  branch="$(git rev-parse --abbrev-ref HEAD)"
  git fetch -q origin "$branch"
  remote="$(git rev-parse "origin/$branch")"
  # Versão no ar = a que o update.sh instalou por último (não o git: se uma atualização
  # falhar no meio, tenta de novo na próxima vez).
  live="$(sed -n 's/^VERCEL_GIT_COMMIT_SHA=//p' .env.version 2>/dev/null)"
  [[ "$remote" == "$live" ]] && return 0
  ready="$(curl -fsSL "https://github.com/ardDiogo/meumix/releases/download/vps-build/meumix-next.sha?t=$(date +%s)" 2>/dev/null | tr -d '[:space:]' || true)"
  [[ "$ready" == "$remote" ]] || return 0 # o GitHub ainda está compilando

  echo "=== $(date '+%F %T') atualizando ${live:0:7} -> ${remote:0:7}"
  if bash deploy/vps/update.sh; then
    echo "=== $(date '+%F %T') ok"
  else
    echo "=== $(date '+%F %T') FALHOU (tenta de novo em 2 min)"
  fi
  # Guarda só o fim do log.
  if [[ -f .auto-update.log ]] && (($(wc -l <.auto-update.log) > 2000)); then
    tail -n 1000 .auto-update.log >.auto-update.log.tmp && mv .auto-update.log.tmp .auto-update.log
  fi
}
# Tudo dentro de main: o git pull pode trocar este arquivo enquanto ele roda.
main "$@"
exit
