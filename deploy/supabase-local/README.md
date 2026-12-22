# Supabase na própria VPS — ensaio em paralelo e virada

**Objetivo do ensaio:** montar o Supabase (Postgres, login, API e tempo real) dentro da VPS, copiar o banco da nuvem, provar que os dados ficam idênticos, testar o site em cima dele e medir a carga. Tudo isso **em paralelo**, sem trocar nada no site oficial.

**O que NÃO acontece no ensaio**

- O site oficial (`meumix.app.br`, `/opt/meumix`, `meumix@3000/3001`) continua usando o Supabase da nuvem, sem nenhuma mudança.
- Nenhuma variável de ambiente, chave, DNS ou configuração do Supabase da nuvem é alterada.
- A nuvem só é **lida**: a cópia do banco e a comparação rodam em modo só leitura.
- A virada fica para outro dia, só se o ensaio passar e você decidir (veja "A virada").

Tudo do ensaio fica isolado:

| Peça | Onde fica |
|---|---|
| Supabase local | `/opt/supabase-local` (Docker, portas só em `127.0.0.1`) |
| Cópia do site | `/opt/meumix-teste`, porta 3100 |
| Endereços | `api-teste.IP.sslip.io` e `teste.IP.sslip.io` (sem mexer no DNS), num arquivo separado do Caddy |
| Dumps e relatórios | `~/ensaio-supabase` |

Para desfazer tudo: `bash deploy/supabase-local/99-remover.sh`.

## Antes do ensaio (checklist)

1. **Horário sem mix.** Confira se não há mix no dia do ensaio, no horário. A compilação e a cópia pesam a VPS e, por alguns minutos, o banco da nuvem. Reserve ~3 horas.
2. **Senha do banco da nuvem.** Supabase → Project Settings → Database (se não souber, use **Reset database password**; prefira só letras e números). O script pede só a senha e monta o endereço do pooler (`postgres.<projeto>@aws-0-us-east-2.pooler.supabase.com:5432`). Outro servidor: `export CLOUD_DB_HOST=...` antes.
   - Se não souber a senha do banco, dá para redefinir em Database → Settings → Reset database password. O site não usa essa senha (ele usa as chaves da API), então redefinir não afeta nada.
   - A senha nunca vai para o chat: os scripts pedem na hora, sem mostrar na tela e sem salvar.
3. **Versão do Postgres da nuvem.** Em Settings → Infrastructure, anote a versão (ex.: 15.x ou 17.x). O script 03 mostra as duas versões lado a lado.
4. **Acesso SSH à VPS** com o seu usuário (o mesmo do `setup.sh`).
5. **Scripts na VPS.** Depois de publicados, chegam sozinhos em `/opt/meumix/deploy/supabase-local/` pela atualização automática. Para conferir: `ls /opt/meumix/deploy/supabase-local`.

## Ensaio: passo a passo

Rode a partir de `/opt/meumix`, depois de criar a pasta dos relatórios: `cd /opt/meumix && mkdir -p ~/ensaio-supabase`. Cada script mostra o que vai fazer e pede confirmação antes de mudar algo. **Depois de cada etapa, cole a saída** (o `tee` grava em `~/ensaio-supabase/`); eu confiro antes da próxima.

| # | Etapa | Comando | Tempo | Passou se... |
|---|---|---|---|---|
| 1 | Diagnóstico (só lê) | `bash deploy/supabase-local/01-diagnostico.sh \| tee ~/ensaio-supabase/01.txt` | 2 min | 10+ GB livres, portas livres, site oficial respondendo |
| 2 | Instalar o Supabase local | `bash deploy/supabase-local/02-instalar-supabase.sh 2>&1 \| tee ~/ensaio-supabase/02.txt` | 15–30 min | auth e rest respondendo, `realtime.send` existe, portas só em 127.0.0.1 |
| — | Sair e entrar de novo no SSH | (para o seu usuário usar o Docker sem sudo) | 1 min | |
| 3 | Copiar o banco da nuvem | `bash deploy/supabase-local/03-copiar-banco.sh 2>&1 \| tee ~/ensaio-supabase/03.txt` | 10–30 min | "dados gravados", 0071 aplicada |
| 4 | Comparar nuvem × local | `bash deploy/supabase-local/04-comparar.sh 2>&1 \| tee ~/ensaio-supabase/04.txt` | 5–10 min | **IDÊNTICOS** (ou só tabelas mexidas por quem usou o site no meio) |
| 5 | Site de ensaio | `bash deploy/supabase-local/05-site-teste.sh 2>&1 \| tee ~/ensaio-supabase/05.txt` | 15–20 min | site abre com senha; roteiro abaixo ok |
| 6 | Carga 10/30/50 | `bash deploy/supabase-local/06-carga.sh 2>&1 \| tee ~/ensaio-supabase/06.txt` | 5 min | 0 erros, mediana com 50 simultâneos abaixo de ~1,5 s |
| 7 | Backup e restauração | `bash deploy/supabase-local/07-backup.sh 2>&1 \| tee ~/ensaio-supabase/07.txt` | 5 min | "restauração confere" |

### Roteiro da etapa 5 (no navegador, em `https://teste.IP.sslip.io`)

Entre com o usuário `ensaio` e a senha que você escolheu. Depois entre com a sua conta do MeuMix normal: as contas foram copiadas, com as mesmas senhas.

Compare lado a lado com o site oficial:

- [ ] **Login** funciona, com o seu nome e o seu papel (admin/super admin) certos.
- [ ] **Rankings:** top 10 igual ao oficial, com o mesmo ELO, vitórias e derrotas.
- [ ] **Perfil** de 3 jogadores: ELO, histórico e insígnias iguais.
- [ ] **Um mix antigo:** placar, times e crônica iguais.
- [ ] **Bolão:** ranking igual.
- [ ] **Painel do próximo mix:** mesma data, mesma lista e mesmo estado.
- [ ] **Tempo real:** abra o painel do mix de ensaio em dois aparelhos, mude algo como admin num deles (um mapa, ligar/desligar a música) e veja o outro atualizar sozinho em 1–3 s.
- [ ] **Velocidade:** navegue entre as páginas e compare com o oficial (o esperado é o ensaio ser mais rápido).

Avisos do ensaio:

- **Escritas ficam só no ensaio.** O que você gravar no site de ensaio (uma inscrição, por exemplo) fica só no banco local e não vai para o oficial. Nada de push, e-mail ou serviço externo sai do ensaio.
- **Cadastro de conta nova e "esqueci a senha" não funcionam no ensaio** (estão desligados). É de propósito.

## Critérios para seguir para a virada

Todos precisam passar:

1. Etapa 4 com os dados idênticos.
2. Roteiro da etapa 5 todo igual ao oficial.
3. Carga com 0 erros, e a máquina com folga de memória com tudo rodando.
4. Backup restaurado com as mesmas contagens.

Se qualquer um falhar, a gente analisa, corrige e repete. Ou desiste e remove tudo com o `99-remover.sh`; o site oficial nem percebe.

## Problemas conhecidos que o ensaio revela

- **"column ... of relation auth.xxx does not exist" na etapa 3.** O login local está numa versão mais antiga que a da nuvem. Solução: atualizar a imagem `supabase/gotrue` no `docker-compose.yml` local e repetir a etapa 3 (ela oferece recomeçar do zero).
- **Porta ocupada na etapa 2.** Outro programa da VPS usa a porta. O diagnóstico mostra qual, e a gente muda a porta do Supabase local no `.env` dele.
- **O tempo real não atualiza no ensaio.** Ver `docker logs supabase-realtime --tail 50` e a política da 0071 (o script 03 reaplica).

## A virada (outro dia, com a sua decisão)

Só se o ensaio passar. Roteiro guiado em `11-virada.sh`: cada passo confere o anterior e espera você.

**Antes (dias antes, sem pressa):**

1. **DNS:** registro A `api.meumix.app.br` → IP da VPS. O script confere antes de começar.
2. **E-mail do login:** crie uma conta grátis (Brevo ou Resend) e preencha na VPS, em `/opt/supabase-local/docker/.env`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_ADMIN_EMAIL` e `SMTP_SENDER_NAME`. Você edita direto na VPS, nunca pelo chat.
3. **Modelos de e-mail em português:** automáticos. A virada copia `supabase/email-templates` (os mesmos da nuvem), o Caddy da API serve a pasta em `/email-templates/` e o login usa os modelos e assuntos de lá (`docker-compose.emails.yml`).
4. **Chave do login:** veja em Supabase → Settings → JWT Keys se existe o "Legacy JWT secret". O script pede o valor na hora (sem mostrar na tela). Com ele, todo mundo continua logado; sem ele, cada pessoa entra de novo uma vez.

**No dia (~20–30 min de site em manutenção, sem mix):**

```bash
bash deploy/supabase-local/11-virada.sh 2>&1 | tee ~/ensaio-supabase/11-virada.txt
```

1. Liga a manutenção. O seu IP continua vendo o site, para testar.
2. Aplica a configuração definitiva no Supabase local: endereços, cadastro ligado e a chave do login.
3. Desliga o site de ensaio.
4. Publica `https://api.meumix.app.br` (só `/auth`, `/rest` e `/realtime`).
5. Faz a cópia final da nuvem.
6. Compara. Só segue se der **IDÊNTICOS**.
7. **Você troca as variáveis.** O script mostra exatamente quais e confere:
   - `/opt/meumix/.env.production.local` (o anterior fica guardado para o plano B);
   - as Variables do GitHub.
8. Compila o site na própria VPS e reinicia.
9. Você testa (login, painel, rankings, tempo real) e decide reabrir.

**Plano B, a qualquer momento:**

```bash
bash deploy/supabase-local/12-voltar-nuvem.sh
```

O plano B:
1. Liga a manutenção.
2. Faz um backup da VPS.
3. Você volta as variáveis.
4. O site é compilado de novo e reabre na nuvem.

Atenção: o que foi gravado na VPS depois da virada não volta sozinho para a nuvem (fica no backup).

O projeto gratuito da nuvem pausa depois de 7 dias sem uso. Se precisar voltar depois disso, retome o projeto no painel (Restore) antes.

**Depois da virada:**

```bash
bash deploy/supabase-local/13-backup-diario.sh
```

Agenda o backup diário (04:17) com restauração de teste. Para ter também uma cópia fora da VPS, configure o `rclone` (Cloudflare R2 gratuito); as instruções estão no topo do script.

**Manutenção avulsa:**

- `bash deploy/supabase-local/10-manutencao.sh on SEU_IP` liga a manutenção. Ela pausa a atualização automática enquanto está ligada.
- `off` desliga e volta o arquivo original do Caddy, exatamente como era.
- `status` mostra o estado atual.

## Arquivos

| Arquivo | O que faz | Muda algo? |
|---|---|---|
| `00-config.sh` | Configuração comum (lido pelos outros) | — |
| `01-diagnostico.sh` | Máquina, disco, portas, Docker, Caddy, latência até a nuvem | não |
| `02-instalar-supabase.sh` | Docker, Supabase oficial, segredos novos, portas só locais | instala (isolado) |
| `03-copiar-banco.sh` | Copia da nuvem (só leitura) para o local, reaplica a 0071 | só o banco local |
| `04-comparar.sh` | Contagem e hash de cada tabela, nuvem × local | não |
| `05-site-teste.sh` | Cópia do site no Supabase local, com senha, Caddy separado | adiciona o ensaio |
| `carga.mjs`, `06-carga.sh` | 10/30/50 simultâneos no ensaio; 5 no oficial (leve) | não |
| `07-backup.sh` | Backup e restauração de teste | só arquivos de backup |
| `10-manutencao.sh` | Página de manutenção (on/off/status), com o seu IP liberado | Caddy do site (volta exato no off) |
| `11-virada.sh` | Virada guiada para o Supabase da VPS | sim (com a sua confirmação a cada passo) |
| `12-voltar-nuvem.sh` | Plano B: volta para a nuvem | sim (com a sua confirmação) |
| `13-backup-diario.sh` | Backup diário no cron e cópia fora da VPS | cron |
| `99-remover.sh` | Desfaz todo o ensaio | remove o ensaio |
