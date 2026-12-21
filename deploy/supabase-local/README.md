# Supabase na própria VPS — ensaio em paralelo (quarta, 23/12)

**Objetivo de quarta:** montar o Supabase (Postgres, login, API e tempo real) dentro da VPS, copiar o banco da nuvem, provar que os dados ficam idênticos, testar o site em cima dele e medir a carga. Tudo isso **em paralelo**, sem trocar nada no site oficial.

**O que NÃO acontece na quarta**

- O site oficial (`meumix.app.br`, `/opt/meumix`, `meumix@3000/3001`) continua usando o Supabase da nuvem, sem nenhuma mudança.
- Nenhuma variável de ambiente, chave, DNS ou configuração do Supabase da nuvem é alterada.
- A nuvem só é **lida**: a cópia do banco e a comparação rodam em modo só leitura.
- A virada fica para outro dia, só se o ensaio passar e você decidir (veja "Depois da quarta").

Tudo do ensaio fica isolado:

| Peça | Onde fica |
|---|---|
| Supabase local | `/opt/supabase-local` (Docker, portas só em `127.0.0.1`) |
| Cópia do site | `/opt/meumix-teste`, porta 3100 |
| Endereços | `api-teste.IP.sslip.io` e `teste.IP.sslip.io` (sem mexer no DNS), num arquivo separado do Caddy |
| Dumps e relatórios | `~/ensaio-supabase` |

Para desfazer tudo: `bash deploy/supabase-local/99-remover.sh`.

## Antes de quarta (checklist)

1. **Horário sem mix.** Confira se não há mix na quarta no horário do ensaio. A compilação e a cópia pesam a VPS e, por alguns minutos, o banco da nuvem. Reserve ~3 horas.
2. **Endereço do banco da nuvem.** Fica em Supabase → botão **Connect** → **Session pooler**: `postgresql://postgres.xxxx:SENHA@aws-...pooler.supabase.com:5432/postgres`.
   - Se não souber a senha do banco, dá para redefinir em Database → Settings → Reset database password. O site não usa essa senha (ele usa as chaves da API), então redefinir não afeta nada.
   - A senha nunca vai para o chat: os scripts pedem na hora, sem mostrar na tela e sem salvar.
3. **Versão do Postgres da nuvem.** Em Settings → Infrastructure, anote a versão (ex.: 15.x ou 17.x). O script 03 mostra as duas versões lado a lado.
4. **Acesso SSH à VPS** com o seu usuário (o mesmo do `setup.sh`).
5. **Scripts na VPS.** Depois de publicados, chegam sozinhos em `/opt/meumix/deploy/supabase-local/` pela atualização automática. Para conferir: `ls /opt/meumix/deploy/supabase-local`.

## Quarta: passo a passo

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

## Depois da quarta: a virada (outro dia, com a sua decisão)

Só se o ensaio passar. Resumo do que muda, para planejarmos com calma:

1. **Endereço definitivo:** registro A `api.meumix.app.br` → IP da VPS (você faz no DNS). O Caddy publica só `/auth`, `/rest` e `/realtime`.
2. **Chave do login (JWT).** Se o projeto da nuvem ainda tiver o "Legacy JWT secret", usar o mesmo no Supabase local mantém todo mundo logado na virada. Se não der, cada pessoa entra de novo uma vez.
3. **E-mail do login** (confirmação e recuperação de senha): um serviço gratuito (Brevo ou Resend) configurado no Supabase local.
4. **Variáveis (você troca, eu não mexo):**
   - Variables do GitHub (`NEXT_PUBLIC_SUPABASE_URL` e a chave pública), que entram na compilação.
   - `/opt/meumix/.env.production.local` (URL e chaves).
5. **Janela de manutenção (~15–30 min, sem mix):**
   1. O site mostra "em manutenção".
   2. Cópia final da nuvem (etapas 3 e 4 de novo).
   3. Troca das variáveis.
   4. Compilação e site de volta.
6. **Plano B por 2 semanas:** o projeto da nuvem fica intacto. Voltar é trocar as variáveis de volta (perde-se só o que foi gravado depois da virada).
7. **Rotina:**
   - Backup diário com o `07-backup.sh` no cron, mais uma cópia fora da VPS (ex.: Cloudflare R2 gratuito, com o `rclone`).
   - Atualização mensal das imagens do Supabase.
   - Monitoramento de "site no ar".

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
| `99-remover.sh` | Desfaz todo o ensaio | remove o ensaio |
