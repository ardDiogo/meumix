#!/usr/bin/env bash
# Etapa 6 — teste de carga no site de ENSAIO (Supabase local): 10, 30 e 50 acessos simultâneos.
#   bash deploy/supabase-local/06-carga.sh 2>&1 | tee ~/ensaio-supabase/06-carga.txt
#
# Logado (recomendado): no navegador, entre no site de ensaio, abra as ferramentas (F12) →
# Application/Armazenamento → Cookies → copie nome=valor dos cookies "sb-..." e salve numa linha
# em ~/ensaio-supabase/cookie-teste.txt no formato: nome1=valor1; nome2=valor2
# (é a sua sessão no ENSAIO; o arquivo é apagado pelo 99-remover.sh.)
#
# Para comparação, mede também o site OFICIAL com só 5 acessos (leve, para não pesar nele).
# Para se a mediana passar de 5 s.
source "$(dirname "$0")/00-config.sh"
HERE="$(cd "$(dirname "$0")" && pwd)"
COOKIE="$WORK/cookie-teste.txt"
[[ -f "$COOKIE" ]] && chmod 600 "$COOKIE" && echo "Com sessão (cookie-teste.txt)" || echo "Sem sessão: páginas públicas"

say "Site OFICIAL (nuvem), só 5 simultâneos, páginas públicas"
PAGINAS="/,/login,/termos" node "$HERE/carga.mjs" "http://127.0.0.1:3000" 5

say "Site de ENSAIO (Supabase local)"
for n in 10 30 50; do
  OUT=$(node "$HERE/carga.mjs" "http://127.0.0.1:$TESTE_PORT" "$n" "$COOKIE")
  echo "$OUT"
  MED=$(echo "$OUT" | sed -n 's/.*mediana \([0-9]*\) ms.*/\1/p')
  ((MED > 5000)) && { warn "mediana acima de 5 s: parei aqui"; break; }
  sleep 5
done

say "Uso da máquina agora"
free -h | sed -n 2p | awk '{print "Memória: " $3 " de " $2}'
echo "Carga (1/5/15 min): $(cut -d' ' -f1-3 /proc/loadavg)"
docker stats --no-stream --format '  {{.Name}}: CPU {{.CPUPerc}} · memória {{.MemUsage}}' | sort
