# MeuMix numa VPS

Para quando a hospedagem na Vercel não estiver disponível. Testado para Ubuntu 24.04 x86/64 (Google Cloud e2-micro, 1 GB + swap de 4 GB) e serve também para a Oracle Cloud ARM.

1. Crie a VPS com IP público e libere TCP 80 e 443 (Google Cloud: marque "Permitir HTTP/HTTPS" na criação; Oracle: Subnet → Security List → Ingress Rules).
2. Entre por SSH (`ssh -i chave.key ubuntu@IP`), cole o `setup.sh` num arquivo e rode `bash setup.sh`.
3. O script pede para adicionar uma Deploy key (só leitura) no GitHub e para colar as variáveis (modelo em `env.example`).
4. No Supabase → Authentication → URL Configuration: Site URL = o endereço que o script mostrar, e `https://ENDEREÇO/**` em Redirect URLs.
5. Desligue o aviso no cron-job.org: as rotinas passam a rodar na própria VPS (crontab).

Atualizar depois de um merge: `bash /opt/meumix/deploy/vps/update.sh`.
