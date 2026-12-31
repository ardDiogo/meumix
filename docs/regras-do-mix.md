# Mix CS — Regras e Lógica Completa do Sistema

Documento de referência de como cada etapa do mix funciona: o que é armazenado, quais regras valem, o que reage em tempo real e quais temporizadores existem.

> O andamento da implementação de cada item está em [`roadmap.md`](./roadmap.md).

## Visão geral do fluxo

```text
Mix agendado → Abertura (horário do servidor) → Inscrições (10 classificados + reservas)
 → Votações (capitães / mapas)
 → Pedra-Papel-Tesoura entre capitães → Escolha dos times (1-2-2-2-1)
 → Desempate de mapas (se houver) → Partida → Finalização (prints GC ou Faceit)
 → Cálculo de ELO → Histórico e Ranking
```

---

## 1) Ciclo de vida do mix e horário

- Cada mix tem data do evento, **horário de liberação**, tipo de recorrência (semanal na segunda-feira ou personalizado) e status: `agendado → aberto → fechado/finalizado`.
- Somente admin cria, altera ou exclui mixes. Na recorrência semanal, a próxima segunda é calculada automaticamente.
- A tela principal mostra o próximo mix agendado/aberto e se atualiza em tempo real quando o admin altera algo.
- **A abertura usa o relógio do servidor, nunca o do celular/PC.** O app mede a diferença entre o relógio local e o do servidor (compensando o tempo de ida e volta da rede). Enquanto não sincroniza, o botão fica bloqueado.
- Ressincroniza a cada 5 minutos e sempre que o jogador volta para a aba.
- A contagem regressiva atualiza a cada 1 segundo com o horário corrigido.

## 2) Inscrições e fila

**Regra de classificação**

- Os **10 primeiros** inscritos (pela ordem exata de chegada no servidor) são **classificados**; do 11º em diante são **reserva**.
- Se alguém cancela, a lista é reordenada automaticamente e o primeiro reserva sobe para classificado.
- Jogador **suspenso por faltas** fica atrás de todos os outros (ver "Faltas e suspensão" abaixo).

**Validações no servidor a cada inscrição**

1. Se já está inscrito → responde sucesso (não duplica).
2. **Punição ativa** → bloqueia até `horário de liberação + atraso da punição`, informando os segundos restantes. Punição vencida pela data de expiração é desativada automaticamente.
3. **Cedo demais** → recusada se faltar mais de 1 segundo para a abertura.
4. Dois cliques simultâneos → o banco impede duplicidade e responde como "já inscrito".
5. Toda tentativa é registrada em log de auditoria (cedo demais, bloqueado por punição, já inscrito, sucesso, erro).

**Proteção contra falhas (fila de nova tentativa)**

- Se a internet ou o servidor falhar, a inscrição não é perdida: entra numa fila salva no aparelho e o jogador vê "Processando...".
- Até **10 tentativas** com espera crescente: 1s, 1s, 2s, 2s, 3s, 3s, 5s, 5s, 10s, 10s.
- Tenta novamente ao reconectar, ao voltar para a aba e a cada 5s como reserva.
- Erros de regra (punição, cedo demais definitivo) não são repetidos indefinidamente.
- Se a punição falhar por erro do banco, a inscrição **não é bloqueada** (prefere-se deixar entrar a travar todos).

**Preparação para o horário de abertura (invisível ao jogador)**

- Renova a sessão de login a cada 5 min; nos últimos 2 min, a cada 5s; garante uma renovação final nos últimos 10s.
- "Acorda" o servidor de inscrição com pings nos últimos 30s antes de abrir (~a cada 10s) e a cada 45s com o mix aberto, para evitar lentidão de 2–10s no primeiro clique.

**Titulares primeiro (por liga)**

- O admin marca os **titulares** de cada liga (estrela na aba Comunidade → Jogadores cadastrados).
- Cada liga tem um **atraso para quem não é titular** (aba Comunidade, no quadro da liga): desligado, 30 min, 1h … 8h.
- Com o atraso ligado, os titulares se inscrevem na abertura (ex.: 8h) e os demais só depois do atraso (ex.: 12h); a ordem de chegada vale dentro de cada grupo. Uma punição de atraso soma com esse atraso.
- O aviso no celular "inscrições abrem" sai para os titulares antes da abertura e para os outros antes do horário deles.

**Faltas e suspensão (automático, por liga)**

- **Saída tardia = 1 falta:** um dos **classificados** cancela a inscrição faltando **menos de 3h** para o mix. Reserva que sai não leva falta; sair antes das 3h também não. O aviso "Deseja sair do mix?" mostra o alerta e quantas faltas a pessoa já tem.
- **Não comparecer = 2 faltas:** o admin remove o jogador com **"Não compareceu"** (o "Só remover" não gera falta). É suspensão direta.
- Uma falta por mix: sair e voltar várias vezes no mesmo mix conta 1; "não compareceu" substitui a saída tardia do mesmo mix.
- Cada falta vale **60 dias**. Com **2 faltas** na mesma liga (Lanterna e Jantinha são separados), o jogador fica **suspenso nos 2 próximos mixes da liga** — contam os mixes que acontecem (finalizados) depois do mix da falta.
- **Suspenso entra só como reserva:** pode se inscrever, mas fica atrás de todos os não suspensos (só joga se faltar gente). Na lista aparece o selo "Suspenso".
- Ao fim da suspensão, as faltas que a geraram **zeram**.
- Admin da liga (Admin → Jogadores → Faltas e suspensões) pode **perdoar uma falta** e **encerrar uma suspensão**; tudo fica no log.
- Em Admin → Configurações → Punições ficam as regras cadastradas (automáticas ou manuais); "Saída tardia" e "Não compareceu" podem ser ligadas e desligadas.
- O jogador recebe aviso no celular da falta e da suspensão. A regra vale a partir da migração 0053 (saídas antigas não contam).

## 3) Votação de mapas

- **Quantidade de mapas por mix:** o admin escolhe de 2 a 10 ao criar o mix (e pode trocar na lista "Mixes ativos"); padrão 4. Mixes fixos que já existiam: terça com 3, os outros com 4 (migração 0076).
- Cada jogador escolhe **exatamente a quantidade de mapas do mix** (ex.: 4 na segunda, 3 na terça) dentre os mapas ativos configurados pelo admin. Pode trocar o voto (substitui o anterior). Entram os mais votados até essa quantidade.
- Só contam votos dos **classificados**.
- Entram na rotação os **mais votados até a quantidade do mix** (ex.: os 3 mais votados na terça).
- **Ordem da série (Mapa 1, 2, 3…):** do mais votado para o menos votado; empate em votos, vem antes o mapa que chegou primeiro àquele número de votos (o horário do último voto que recebeu). A finalização já vem nessa ordem.
- **Os mapas se definem antes do PICK**: com a lista fechada, ficam definidos quando todos os classificados votaram, ou antes, quando os votos que faltam já não mudam os mais votados (mesmo indo todos para os rivais). Enquanto isso o quadro "Mapas do mix" mostra "Aguardando votos (x/10)".
- O admin pode **encerrar a votação de mapas** com os votos atuais (alguém não votou). Encerrada (ou com desempate aberto), a votação de mapas não aceita mais votos.

**Desempate de mapas** (pode ser desligado no admin) — entre os capitães (migração 0059)

- Roda antes do PICK, com a lista fechada e todos votando (ou com a votação encerrada pelo admin), quando a última vaga dos mapas do mix está empatada.
- **Só os 2 capitães escolhem**: cada um marca quantos mapas faltam (1, 2…) entre os empatados. A escolha de um só aparece depois que os dois escolheram. Os capitães recebem aviso no celular.
- **Mapa escolhido pelos dois entra.** Nas vagas que sobram (discordância), entra a escolha de **quem perder o pedra-papel-tesoura**; quem ganha o PPT escolhe primeiro no PICK. Sem limite de tempo.
- O PPT pode acontecer enquanto os capitães escolhem; o **PICK só começa com os mapas definidos**.
- O admin pode forçar o fechamento: vale o que os dois concordaram e a escolha de quem votou; o que faltar é sorteado.
- Sem a migração 0059, vale o desempate antigo (os 10 votam; empate de novo → round 2 → sorteio).
- A votação principal não é reaberta.

## 4) Votação de capitães

- Cada classificado vota em **até 2 jogadores**; não pode votar em si mesmo; só pode votar em classificados. Cada par voto/votado é único.
- Os **2 mais votados** viram capitães.
- **Quando começa a escolha dos times (PPT e PICK):** com a lista fechada (10 classificados), quando os **capitães e os mapas estão decididos**: todos os classificados votaram, ou os votos que faltam já não mudam os 2 capitães nem os mapas do mix. Empate nos mapas com todos votando: o desempate acontece antes. Reservas não votam e não contam. A checagem roda a cada voto (capitães, mapas, desempate) e também ao abrir o mix. O admin ainda pode iniciar a seleção à mão.
- **Bloqueio de voto tardio:** assim que a disputa de capitães (pedra-papel-tesoura) começa, o banco recusa novos votos. A tela também verifica antes de enviar e pula direto para a votação de mapas.
- Se o resultado já está matematicamente garantido, a etapa pode avançar antes.

## 5) Pedra, Papel ou Tesoura

- Os dois capitães escolhem e clicam "Estou Pronto". Ninguém vê a jogada do outro antes de ambos confirmarem.
- Regras: Pedra vence Tesoura, Tesoura vence Papel, Papel vence Pedra.
- **Empate:** fica salvo no banco (aparece o aviso "o round anterior empatou com X", mesmo recarregando a página), e após **3 segundos** as escolhas são zeradas para jogar de novo.
- **Vitória:** o vencedor escolhe primeiro; cada capitão já entra como 1º jogador do seu time e começa a escolha.
- Há trava contra processamento duplicado do resultado.
- Todos (jogadores e espectadores) acompanham em tempo real.

## 6) Escolha dos times

- Ordem de escolha: **1 – 2 – 2 – 2 – 1** (vencedor do PPT pega 1, depois alterna 2 a 2, e o último jogador vai para o outro capitão). 5 turnos, 10 jogadores.
- A última escolha é automática: quando sobra um jogador só (depois do 4º turno), ele vai direto para o time da vez, sem o capitão precisar clicar. O aviso "5. … pickou …" sai do mesmo jeito.
- Antes de confirmar cada escolha, o app **relê o estado atual no banco** e confirma que ainda é a vez daquele capitão e que o jogador está livre (evita erros com cliques simultâneos).
- A ordem em que cada jogador foi escolhido fica registrada e é exibida.
- Ao fim do 5º turno, a escolha é marcada como concluída (e dispara a checagem de desempate de mapas).
- **Admin:** pode reiniciar só a escolha (mantém os votos de capitão) ou tudo. Ações ficam em log.

### Mudanças na lista com o time tirado

- **Reserva entra ou sai:** nada muda (o time fica travado).
- **Durante a escolha:** se sai alguém já escolhido, o PICK recomeça (sem novo pedra, papel ou tesoura); se sai alguém ainda não escolhido, o reserva que sobe entra no grupo de quem pode ser escolhido.
- **Time tirado:** se um dos classificados sai, o 1º reserva entra **no lugar dele, no mesmo time**, e os **2 capitães** respondem: **Manter o time** (precisa dos dois) ou **Tirar novamente** (basta um: o PICK recomeça **sem novo pedra, papel ou tesoura**, com os mesmos capitães e quem venceu o pedra, papel ou tesoura escolhendo primeiro de novo; os palpites do bolão são zerados). Os capitães recebem aviso no celular.
- Sem reserva na hora, a vaga fica aberta; quem entrar depois ocupa a vaga e a pergunta volta para os capitães.
- **Admin muda os times arrastando:** com o time tirado (e antes de finalizar), o super admin ou o admin da liga pode abrir **Editar times** no menu da seleção e arrastar jogadores de um time para o outro (ou soltar em cima de alguém para trocar os dois; o botão ⇄ faz o mesmo sem arrastar). O capitão fica fixo e os times precisam ter o mesmo tamanho. Ao salvar, vale na hora: os palpites do bolão são zerados (o bolão reabre e avisa), uma troca pendente para os capitães deixa de valer e fica no histórico quem mudou de lado.
- Se quem sai é um capitão, **o outro capitão continua** e entra no lugar o jogador de **maior nível** do time de quem saiu (com o reserva que subiu, se os times já foram tirados; sem time ainda, o de maior nível entre os classificados). Empate no nível: maior ELO; depois, quem se inscreveu primeiro. O capitão novo fica com o lado e, se era de quem saiu, com a vitória no pedra, papel ou tesoura. **Time já tirado:** o time fica, o reserva entra no lugar e os 2 capitães respondem **Manter o time** ou **Tirar novamente** (o PICK recomeça sem novo pedra, papel ou tesoura). **Escolha em andamento:** o PICK recomeça, com quem venceu o pedra, papel ou tesoura escolhendo primeiro. **Antes do PICK:** recomeça do pedra, papel ou tesoura. Se saem os dois capitães, a dupla nova sai dos votos.
- Guardado em `mix_draft_reviews` (migração `0050_draft_review.sql`).

## 7) Proposta de times para os capitães e probabilidade de vitória

**Proposta de times para os capitães** (pode ser ligada/desligada no admin)

A antiga sugestão de times votada pelos 10 (aceita com 80%) foi removida: a decisão sobre times prontos é só dos capitães.

- Depois da votação de capitães (com os mapas definidos), antes do pedra, papel ou tesoura.
- Testa as **70 divisões** com cada capitão de um lado e escolhe a de chance de vitória mais perto de **50% × 50%** (a mesma probabilidade de vitória abaixo, sem mudança na fórmula).
- Só os 2 capitães respondem, **sem prazo**: os dois aceitando, os times da proposta ficam (sem PPT e sem PICK); um recusando, segue o pedra, papel ou tesoura normal.
- Os capitães recebem o aviso no celular; os outros 8 veem a proposta e quem já aceitou.
- Para os capitães que ainda não responderam, a proposta fica no topo da página (a janela de votação não abre por cima), com o time de cada um primeiro, o ELO médio dos dois times e um atalho para o simulador.
- Quando um capitão aceita, o outro recebe um aviso no celular ("falta só você") e vê isso em destaque. Se continuar sem responder, recebe **um** lembrete depois de uns 5 minutos (sem prazo). Recusar pede confirmação.
- Se um capitão sumir, o admin troca o capitão e a proposta é refeita para a dupla nova. Se a lista mudar antes do PPT, a proposta também é refeita.
- Com a proposta aceita não há perdedor do PPT: no desempate de mapas com discordância entre os capitães, o admin fecha o round.

**Probabilidade de vitória**

- Calculada quando os dois times estão completos, combinando ELO, taxa de vitória (ajustada para quem tem menos de 30 jogos), taxa de MVP, penalidade de lanterna, experiência, ADR e KAST. Mostrada em %.

## 8) Lembrete obrigatório de votação

- Janela em etapas: **Capitães → Mapas → Concluído** (pula as que não se aplicam), sempre nessa ordem.
- Quando há 10 classificados, a janela **não pode ser fechada** até o jogador terminar as votações pendentes.
- **Em sequência**: primeiro os capitães, depois os mapas (o servidor recusa o voto de mapas antes do de capitães, enquanto a disputa não começou).
- **Site bloqueado até votar**: classificado de um mix com a lista fechada que ainda não votou vê, em qualquer página, a tela "Hora de votar!" com o botão "Votar agora" (leva ao Dashboard, onde abre a janela de votação).
- **Sair do mix só depois de votar**: com a lista fechada, o classificado que ainda não votou não consegue cancelar a inscrição. A janela de votação avisa isso ("Não vai poder jogar? Conclua as votações primeiro.") e, na etapa "Concluído", mostra o atalho "Não vou poder jogar: sair do mix", que abre a mesma confirmação de saída (com o aviso de falta a menos de 3h).

## 9) Finalização do mix e ELO

**Plataformas**

- **Gamers Club:** o admin envia os prints do placar; a inteligência artificial lê coluna por coluna (K, A, D, DIFF, ADR, KDR, KAST, S, FA, MK, FK, RP, DROP).
  - DIFF é sempre recalculado como K − D; valores negativos impossíveis são zerados.
  - Nicks parecidos entre prints são unificados, mas nunca se juntam dois nomes que aparecem no mesmo print.
  - Times são reconhecidos por terem 3+ jogadores em comum, mesmo que o nome do time mude.
  - Se o serviço principal de leitura estiver sobrecarregado, troca na hora para o serviço alternativo.
- **Faceit:** o admin informa o link/ID da partida; os dados vêm direto da Faceit (K, A, D, DIFF, ADR, KDR, HS, MVP). Jogadores são identificados pelo ID Faceit, não pelo nick.

**Cálculo de ELO**

- Cada jogador do placar é vinculado ao perfil (pelo ID Faceit, ou por semelhança de nome ≥70%). O admin pode marcar "Não calcular".
- O ELO de cada liga soma o **RP do MeuMix** de cada mix (migrações 0056/0057; escala dobrada na 0058), não o RP da GC (que pode vir congelado ou dobrado):
  - **RP = resultado + desempenho**.
  - **Resultado** = 40 × (S − E): S = 1 vitória, 0,5 empate, 0 derrota (pelos mapas da série); E = chance de vitória pelo ELO médio dos times (Elo clássico, escala 400). Times parelhos: +20 / −20 (até ±40); ganhar de time mais forte vale mais.
  - **Desempenho** = 30 × (PTS − média da PTS do mix) ÷ média, de −20 a +20 (mix sem estatísticas: 0).
  - A força dos times usa o ELO de antes do mix; ELO limitado a 0–1600; "Não calcular" não muda o ELO.
  - O ELO da liga é sempre recalculado do histórico inteiro (ao finalizar, excluir, mudar a data ou vincular convidado), a partir do ELO inicial do nível GC + ajuste do admin.
  - O RP da GC continua gravado e aparece na planilha (coluna "RP GC") só como informação.
- O nível é recalculado pelo ELO.
- **MVP:** maior PTS = (K×3) + (A×1,5) + (FK×2) + (ADR×0,2) − (morte trocada×0,5) − (morte não trocada×1,5); sem os dados de trade da GC, toda morte ×1,5 (migração 0060). Morte trocada = um colega matou quem te matou, na hora (a morte de quem abre o round). A mesma pontuação ordena a tabela do mix (MVP primeiro, lanterna por último) e entra no desempenho do ELO.
- **Lanterna:** menor K + ADR/100 + KDR×10.
- Vitórias/derrotas, kills, mortes, FK, DIFF somam; ADR e KAST viram médias ponderadas.

**Níveis**

| Nível | ELO                                     |
| ----- | --------------------------------------- |
| 1     | 0–99                                    |
| 2     | 100–219                                 |
| 3     | 220–349                                 |
| 4     | 350–499                                 |
| 5     | 500–659                                 |
| 6     | 660–829                                 |
| 7     | 830–1009                                |
| 8     | 1010–1209                               |
| 9     | 1210–1459                               |
| 10    | 1460–1600 (teto, sem acúmulo ilimitado) |

- **ELO inicial no cadastro** a partir do nível GC (0–20): GC 0–7 vai de 0 a 100; GC 8–20 vai de 100 a 1210; com teto.

**Estatísticas e ranking**

- Cada partida gera um registro por jogador; o banco recalcula automaticamente os totais do perfil a cada inclusão/edição/exclusão.
- O ranking agrupa por jogador (não por nick), então trocar de nick não duplica.
- Com filtro de datas, os números são recalculados só com as partidas do período.
- O mix finalizado vai para o histórico com o badge da plataforma.

## 10) Cargos e administração

- **Master** (acesso total) > **Admin** (operacional) > **Usuário**. Todo novo cadastro entra como usuário.
- **Reset de senha:** admin/master redefinem para a senha padrão; só master pode resetar a senha de outro master.
- **Punições:** só master cria/edita. Atraso de 30s a 1h na abertura, permanente ou com data de expiração (desativa sozinha). Na lista de jogadores aparece um ícone piscando com o motivo.
- **Insígnias:** criar/atribuir só admin/master; todos visualizam.
- **Chaves de funcionalidades:** proposta de times para os capitães, música de fundo, desempate de mapas.
- **Música de fundo:** toca em loop após o primeiro toque/clique do visitante (exigência dos navegadores); desligar no admin para a música até em abas abertas.
- **Logs de auditoria:** inscrições, ações de admin no mix, insígnias, mudanças de cargo, alterações de ELO.

## 11) Tempo real e temporizadores

**Atualizam sozinhos, sem recarregar a página:** mix atual, inscrições/cancelamentos/votos, votos de capitão, pedra-papel-tesoura, escolha dos times, proposta de times e respostas dos capitães, desempate de mapas, chaves de funcionalidades. A página **não recarrega** ao trocar de aba (evita perder o que está na tela).

| Temporizador                          | Frequência                                         |
| ------------------------------------- | -------------------------------------------------- |
| Contagem regressiva do mix            | 1s                                                 |
| Checagem de abertura                  | 1s                                                 |
| Contagem de punição                   | 1s                                                 |
| Sincronização com relógio do servidor | 5 min + ao voltar à aba                            |
| Renovação do login                    | 5 min; 5s nos últimos 2 min; final nos últimos 10s |
| "Acordar" servidor de inscrição       | ~10s nos 30s finais; 45s com mix aberto            |
| Fila de nova tentativa                | 1s a 10s, até 10 tentativas, reserva a cada 5s     |
| Reset após empate no PPT              | 3s                                                 |
| Leitura das chaves de funcionalidade  | 10s + tempo real                                   |

## 12) O que fica armazenado

| Informação                           | Conteúdo                                                                                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Perfis                               | nick, ELO, nível, ID Faceit, estatísticas acumuladas                                                                                                    |
| Cargos                               | master / admin / usuário                                                                                                                                |
| Mixes                                | data, horário de liberação, status                                                                                                                      |
| Inscrições                           | jogador, ordem, classificado/reserva, dispositivo                                                                                                       |
| Cancelamentos                        | quem saiu: por conta própria ou removido por admin, com horário de inscrição e de saída (aparece no fim da lista de inscritos; zera ao reiniciar o mix) |
| Votos de mapas / mapas disponíveis   | a quantidade de mapas do mix por jogador (2 a 10; padrão 4); lista configurável                                                                         |
| Desempate de mapas                   | rounds e votos                                                                                                                                          |
| Votos de capitão                     | até 2 por jogador                                                                                                                                       |
| Estado da escolha                    | PPT, vencedor, vez, times                                                                                                                               |
| Proposta de times                    | times propostos e respostas dos capitães                                                                                                                |
| Histórico e partidas                 | resultado final e estatísticas por jogador                                                                                                              |
| Punições                             | atraso, motivo, expiração                                                                                                                               |
| Níveis / Insígnias / Funcionalidades | configurações do admin                                                                                                                                  |
| Logs                                 | auditoria de todas as ações sensíveis                                                                                                                   |
