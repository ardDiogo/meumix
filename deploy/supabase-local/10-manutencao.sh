#!/usr/bin/env bash
# Liga/desliga a página "em manutenção" do site oficial (para a virada ou o plano B).
#   bash deploy/supabase-local/10-manutencao.sh on [SEU_IP]   # SEU_IP continua vendo o site
#   bash deploy/supabase-local/10-manutencao.sh off
#   bash deploy/supabase-local/10-manutencao.sh status
#
# Como funciona: guarda o /etc/caddy/sites/meumix.caddy atual e põe no lugar uma cópia com
# uma regra na frente: quem não for SEU_IP recebe a página de manutenção (503). O "off" volta o
# arquivo guardado, exatamente como era. Confere a configuração antes de recarregar; se algo
# estiver errado, não muda nada. Pausa a atualização automática enquanto está ligado (ela
# regeneraria o arquivo do Caddy) e despausa no "off" se foi este script que pausou.
source "$(dirname "$0")/00-config.sh"
SITE=/etc/caddy/sites/meumix.caddy
SAVED=/etc/caddy/sites/.meumix.caddy.antes-manutencao   # fora do "import sites/*.caddy"
FLAG=/opt/meumix/.auto-update-off
OURFLAG=/opt/meumix/.auto-update-off.manutencao

reload_or_restore() {
  if caddy validate --adapter caddyfile --config /etc/caddy/Caddyfile >/dev/null 2>"$WORK/caddy.err"; then
    sudo systemctl reload caddy
    return 0
  fi
  cat "$WORK/caddy.err"
  return 1
}

case "${1:-status}" in
on)
  [[ -f "$SITE" ]] || die "não achei $SITE"
  [[ -f "$SAVED" ]] && die "a manutenção já está ligada (status: bash $0 status)"
  MY_IP="${2:-}"
  if [[ -n "$MY_IP" && ! "$MY_IP" =~ ^[0-9a-fA-F.:/]+$ ]]; then die "IP inválido: $MY_IP"; fi
  [[ -z "$MY_IP" ]] && warn "sem SEU_IP: ninguém vê o site (nem você) até o off"
  confirm "Ligar a página de manutenção em $(head -c 200 "$SITE" | sed -n 's/^\([^ #][^ ]*\) {.*/\1/p' | head -1)?" || exit 0
  # Atualização automática: pausa (se ainda não estava pausada).
  if [[ ! -f "$FLAG" ]]; then touch "$FLAG" "$OURFLAG"; ok "atualização automática pausada"; fi
  # O site passa pelo Cloudflare (proxy laranja): o Caddy vê o IP do Cloudflare, e o IP real
  # vem no cabeçalho Cf-Connecting-Ip. Basta um dos dois bater para você ver o site.
  MATCH="@fora {\n      not remote_ip $MY_IP\n      not header Cf-Connecting-Ip $MY_IP\n    }"
  [[ -z "$MY_IP" ]] && MATCH="@fora path *"
  NEW=$(mktemp)
  # Envolve o corpo do site num "route" (executa na ordem escrita) com a manutenção na frente.
  awk -v match_line="$MATCH" '
    { lines[++n] = $0 }
    END {
      # Primeira linha "HOST {" (sem recuo) abre o site; a última "}" sem recuo o fecha.
      for (i = 1; i <= n; i++) if (lines[i] ~ /\{[[:space:]]*$/ && lines[i] !~ /^[[:space:]#]/) { first = i; break }
      for (i = n; i >= 1; i--) if (lines[i] ~ /^\}[[:space:]]*$/) { last = i; break }
      if (!first || !last || last <= first) exit 1
      for (i = 1; i <= n; i++) {
        if (i == last) print "  }"
        print lines[i]
        if (i == first) {
          print "  route {"
          print "    " match_line
          print "    header @fora Content-Type \"text/html; charset=utf-8\""
          print "    header @fora Retry-After 900"
          print "    respond @fora \"<!doctype html><meta name=viewport content=\x27width=device-width\x27><title>MeuMix em manutenção</title><body style=\x27font-family:system-ui;background:#0b0d10;color:#e8eaed;display:grid;place-items:center;min-height:90vh;text-align:center\x27><div><h1>MeuMix em manutenção</h1><p>Estamos melhorando o site. Volta em alguns minutos.</p></div>\" 503"
        }
      }
    }
  ' "$SITE" >"$NEW" || die "não reconheci o formato de $SITE (nada mudou)"
  grep -q "route {" "$NEW" || die "não consegui montar a configuração de manutenção (nada mudou)"
  sudo cp -p "$SITE" "$SAVED"
  sudo install -m 644 "$NEW" "$SITE" && rm -f "$NEW"
  if reload_or_restore; then
    ok "manutenção LIGADA${MY_IP:+ (o IP $MY_IP continua vendo o site)}"
  else
    sudo mv "$SAVED" "$SITE"
    [[ -f "$OURFLAG" ]] && rm -f "$FLAG" "$OURFLAG"
    die "configuração inválida; voltei o arquivo original (nada mudou)"
  fi
  ;;
off)
  [[ -f "$SAVED" ]] || die "a manutenção não está ligada"
  sudo mv "$SAVED" "$SITE"
  reload_or_restore || die "o Caddy não validou o arquivo original (cole a mensagem acima)"
  ok "manutenção DESLIGADA (arquivo original de volta)"
  if [[ -f "$OURFLAG" ]]; then rm -f "$FLAG" "$OURFLAG"; ok "atualização automática despausada"; fi
  ;;
status)
  if [[ -f "$SAVED" ]]; then echo "Manutenção: LIGADA"; else echo "Manutenção: desligada"; fi
  if [[ -f "$FLAG" ]]; then echo "Atualização automática: pausada"; else echo "Atualização automática: ativa"; fi
  curl -s -o /dev/null -w "Site (de fora): %{http_code}\n" -m 10 https://meumix.app.br/api/version || true
  ;;
*) die "uso: bash $0 on [SEU_IP] | off | status" ;;
esac
