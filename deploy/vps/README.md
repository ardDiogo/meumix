# MeuMix numa VPS

Para quando a hospedagem na Vercel não estiver disponível. Testado para Ubuntu 24.04 x86/64 (Google Cloud e2-micro, 1 GB + swap de 4 GB) e serve também para a Oracle Cloud ARM.

A VPS de 1 GB não compila o site: o GitHub compila (Actions → "Build da VPS", a cada push na branch principal) e publica o resultado na release `vps-build`; a VPS só baixa (`fetch-build.sh`).

1. No GitHub → Settings → Secrets and variables → Actions → **Variables**, cadastre (todos públicos):
   `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` e `MEUMIX_HOST` (ex.: `meumix.app.br`).
2. Crie a VPS com IP público e libere TCP 80 e 443 (Google Cloud: marque "Permitir HTTP/HTTPS" na criação; Oracle: Subnet → Security List → Ingress Rules).
3. Domínio: registro A de `MEUMIX_HOST` apontando para o IP da VPS (sem domínio, use `IP-COM-HIFENS.sslip.io`).
4. Por SSH: `MEUMIX_HOST=meumix.app.br bash setup.sh`. O script pede uma Deploy key (só leitura) no GitHub e as variáveis (modelo em `env.example`).
5. No Supabase → Authentication → URL Configuration: Site URL = `https://MEUMIX_HOST`, e `https://MEUMIX_HOST/**` em Redirect URLs.
6. Desligue o aviso no cron-job.org: as rotinas passam a rodar na própria VPS (crontab).

Atualizar depois de um merge (espera o GitHub compilar, ~5 min): `bash /opt/meumix/deploy/vps/update.sh`.
Trocar de VPS: na antiga, `cat /opt/meumix/.env.production.local`; na nova, cole o conteúdo em `~/meumix.env` (o setup usa ele, com as mesmas chaves VAPID) e rode o setup; depois mude o registro A e, quando o domínio já abrir a nova, desligue a antiga.
VPS que só dá acesso como root (ex.: Hostinger): crie um usuário antes (`adduser NOME && usermod -aG sudo NOME`, depois `su - NOME`).
Processos: um por núcleo (até 2) quando a máquina tem 2+ núcleos e 3+ GB; o Caddy divide os acessos e o `update.sh` reinicia um de cada vez (sem queda). Cada processo tem o seu cache de dados e avisa os outros ao apagá-lo (`/api/interno/cache`, só da própria máquina, com o `CRON_SECRET`). Voltar a um processo: `MEUMIX_INSTANCES=1 MEUMIX_HOST=meumix.app.br bash setup.sh`. Logs: `sudo journalctl -u meumix@3000 -f`.
