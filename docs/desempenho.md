# Desempenho: cache de dados entre requisições

Código: `src/lib/shared-cache.ts` (mecanismo) e `src/services/cached-reads.ts` (as leituras).

## O que fica no cache

| Dado                                                              | Tempo máximo | Apagado quando                                            |
| ----------------------------------------------------------------- | ------------ | --------------------------------------------------------- |
| Mixes finalizados da liga (placar, mapas, linhas de cada jogador) | 2 min        | Qualquer ação que grava histórico/ELO/perfis/ligas/níveis |
| Histórico de ELO da liga                                          | 2 min        | Idem                                                      |
| Membros da liga com o ELO                                         | 2 min        | Idem                                                      |
| Ligas de cada pessoa                                              | 2 min        | Idem                                                      |
| Nomes, fotos e Steam dos perfis                                   | 2 min        | Idem, e quando o cron baixa uma foto da Steam             |
| Lista de ligas                                                    | 10 min       | Idem                                                      |
| Faixas de nível                                                   | 10 min       | Idem                                                      |

"Apagado quando": as ações em `admin/`, `admin/finalizar`, `mixes/`, `liga/`, `configuracoes/` e
`jogadores/[id]` importam o `revalidatePath` de `@/lib/shared-cache`, que apaga todo o cache além
do que o `revalidatePath` do Next já faz. O tempo máximo é a rede de segurança para gravações
feitas fora do site (SQL no painel do Supabase, gatilhos do banco).

## O que NÃO fica no cache

Inscrições, votos, PICK, desempate, bolão, sessão/login, painel de admin, dados pessoais, a aba
"Geral" do perfil e o mix aberto pelo endereço. Continuam lendo com o cliente do usuário.

## Segurança

As leituras do cache usam a chave do servidor, então só recebem o id de uma liga que a pessoa
pode ver: `leagueScope()`/`getCurrentLeague()` só devolvem ligas visíveis (membro ativo ou admin
da plataforma), e as abas do perfil e a página do mix validam a liga antes. Teste:
`npm run test:cache-dados` (uma liga não aparece na outra).

## Desligar

`MEUMIX_SHARED_CACHE=0` no `.env.production.local` da VPS e `sudo systemctl restart meumix@3000 meumix@3001`:
todas as leituras voltam ao caminho antigo, sem novo deploy.

## Auditoria das consultas (dez/2026)

Medido num Postgres descartável com ~3 anos de dados (`npm run test:banco-desempenho`:
2 ligas, 120 jogadores, 600 mixes, 6.000 linhas de estatística e de ELO, 15.000 palpites,
1.800 mapas da GC, 3.600 insígnias). `bash scripts/perf-db.sh --explain` mostra os planos.

### Limite de 1000 linhas do Supabase

O Supabase devolve no máximo 1000 linhas por consulta, sem erro. `.limit(5000)`/`.limit(20000)`
não passam disso. Toda leitura que pode crescer usa `allPages` (páginas com ordem estável pela
chave) ou `inChunks` (filtro `in` em lotes que ficam abaixo de 1000), de `src/services/db-batch.ts`.
Teste: `npm run test:lotes` (banco falso que corta em 1000 como o Supabase).

### Índices (migração 0066)

- `league_elo_history (match_id)`: o relatório do mix lia a tabela inteira.
- `mix_cancellations (schedule_id, event_date)`: lida a cada atualização da lista do mix.
- Testado e descartado: `league_elo_history (league_id, event_date, user_id)` (com poucas
  ligas o Postgres prefere ler e ordenar; o índice não era usado).

### Função `player_averages` (migração 0066)

As médias de "superou a si mesmo" (dashboard, página do mix, card) são somadas no banco.
`security invoker`: segue as regras de leitura de quem chama (teste em
`supabase/tests/league_isolation.sql`). Sem a função, o site faz a mesma conta no servidor.
`src/services/player-averages.test.mts` confere, em 40 mixes, que a função dá o mesmo
resultado da conta em JavaScript.
