#!/usr/bin/env bash
# Etapa 1 — diagnóstico da VPS. SÓ LÊ: não instala, não muda nada.
#   bash deploy/supabase-local/01-diagnostico.sh | tee ~/ensaio-supabase/01-diagnostico.txt
# Cole a saída para conferirmos antes da etapa 2.
source "$(dirname "$0")/00-config.sh"

say "Máquina"
echo "Sistema: $(. /etc/os-release && echo "$PRETTY_NAME") · núcleos: $(nproc)"
free -h | sed -n 1,3p
echo
echo "Carga (1/5/15 min): $(cut -d' ' -f1-3 /proc/loadavg)"

say "Disco (o Supabase local precisa de ~10 GB livres: imagens + banco + backups)"
df -h / /opt /var 2>/dev/null | awk 'NR==1 || !seen[$1]++'
FREE_GB=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
((FREE_GB >= 10)) && ok "$FREE_GB GB livres" || warn "só $FREE_GB GB livres em / (precisa de 10+)"

say "Site atual (não será tocado)"
systemctl list-units --plain --no-legend 'meumix@*' 2>/dev/null || true
for p in 3000 3001; do
  code=$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$p/api/version" || true)
  [[ "$code" == 200 ]] && ok "porta $p responde" || echo "  porta $p: $code"
done

say "Portas em uso (o ensaio usa 8000, 8443, 5432, 6543 e $TESTE_PORT, só na própria máquina)"
for p in 8000 8443 5432 6543 4000 9999 "$TESTE_PORT"; do
  if [[ "$(ss -ltn "sport = :$p")" == *LISTEN* ]]; then echo "  $p: OCUPADA ($(ss -ltnp "sport = :$p" 2>/dev/null | awk 'NR==2{print $NF}'))"; else echo "  $p: livre"; fi
done

say "Outros programas na VPS (ardclicklist, ardboost...): o ensaio não pode encostar neles"
echo "  Portas abertas e quem usa (as do ensaio precisam estar fora desta lista):"
sudo ss -ltnpH 2>/dev/null | awk '{split($6,a,"\""); printf "    %-22s %s\n", $4, a[2]}' | sort -u
echo "  Serviços rodando com 'ard' ou 'node' no nome:"
systemctl list-units --type=service --state=running --plain --no-legend 2>/dev/null | awk '{print $1}' | grep -Ei 'ard|node|pm2|meumix' | sed 's/^/    /' || echo "    (nenhum)"
command -v pm2 >/dev/null && { echo "  pm2:"; pm2 ls 2>/dev/null | sed 's/^/    /'; }
echo "  Firewall:"; sudo ufw status 2>/dev/null | head -3 | sed 's/^/    /' || echo "    (ufw não instalado)"

say "Docker"
if type -P docker >/dev/null; then
  docker --version
  docker compose version 2>/dev/null || warn "falta o plugin docker compose"
  docker ps --format '  {{.Names}} ({{.Image}})' 2>/dev/null || warn "seu usuário ainda não usa o docker sem sudo"
else
  echo "  não instalado (a etapa 2 instala)"
fi

say "Caddy"
caddy version 2>/dev/null || warn "Caddy não encontrado"
ls /etc/caddy/sites/ 2>/dev/null | sed 's/^/  /'

say "Endereços que o ensaio vai usar (sem mexer no DNS)"
echo "  IP da VPS: $VPS_IP"
echo "  API do Supabase local: https://$API_HOST"
echo "  Site de ensaio:        https://$SITE_HOST (com senha)"
getent hosts "$API_HOST" >/dev/null && ok "sslip.io resolve" || warn "sslip.io não resolveu daqui"

say "Latência até o Supabase da nuvem (Ohio): cada consulta do site paga esse tempo hoje"
CLOUD_URL="$(sed -n 's/^NEXT_PUBLIC_SUPABASE_URL=//p' /opt/meumix/.env.production.local 2>/dev/null | tr -d '"' | head -1)"
if [[ -n "$CLOUD_URL" ]]; then
  for _ in 1 2 3; do
    curl -s -o /dev/null -m 10 -w '  ida e volta: %{time_total}s\n' "$CLOUD_URL/auth/v1/health" || true
  done
else
  echo "  (endereço público do Supabase não encontrado em /opt/meumix/.env.production.local)"
fi

echo
echo "Fim do diagnóstico. Nada foi alterado."
