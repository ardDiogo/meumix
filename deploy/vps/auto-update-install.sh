#!/usr/bin/env bash
# Liga a atualização automática do MeuMix (rodar uma vez, como root ou com sudo):
#   sudo bash /opt/meumix/deploy/vps/auto-update-install.sh
# Desligar de vez:  sudo bash /opt/meumix/deploy/vps/auto-update-install.sh --remove
# Pausar sem desinstalar: touch /opt/meumix/.auto-update-off (apague o arquivo para voltar)
#
# - cron do dono de /opt/meumix: a cada 2 min roda o auto-update.sh;
# - sudo sem senha SÓ para reiniciar os processos do site (systemctl restart meumix@...),
#   que é o que o update.sh precisa. Nada mais muda nas permissões.
set -euo pipefail
[[ "$(id -u)" == 0 ]] || { echo "Rode com sudo: sudo bash $0"; exit 1; }
APP=/opt/meumix
OWNER="$(stat -c %U "$APP")"
SUDOERS=/etc/sudoers.d/meumix-auto-update
TAG="# meumix-auto-update"

if [[ "${1:-}" == "--remove" ]]; then
  rm -f "$SUDOERS"
  (crontab -u "$OWNER" -l 2>/dev/null || true) | { grep -v "$TAG" || true; } | crontab -u "$OWNER" -
  echo "Atualização automática desligada."
  exit 0
fi

TMP="$(mktemp)"
cat >"$TMP" <<EOF
# MeuMix: o update.sh automático reinicia os processos do site sem pedir senha.
$OWNER ALL=(root) NOPASSWD: /usr/bin/systemctl restart meumix@*, /usr/bin/systemctl restart meumix
EOF
visudo -cf "$TMP" >/dev/null
install -m 440 "$TMP" "$SUDOERS"
rm -f "$TMP"

LINE="*/2 * * * * bash $APP/deploy/vps/auto-update.sh >> $APP/.auto-update.log 2>&1 $TAG"
( (crontab -u "$OWNER" -l 2>/dev/null || true) | { grep -v "$TAG" || true; }; echo "$LINE" ) | crontab -u "$OWNER" -
rm -f "$APP/.auto-update-off"
echo "Atualização automática ligada para $OWNER (a cada 2 min)."
echo "Acompanhar: tail -f $APP/.auto-update.log"
