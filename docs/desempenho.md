# Desempenho: cache de dados entre requisições

Código: `src/lib/shared-cache.ts` (mecanismo) e `src/services/cached-reads.ts` (as leituras).

## O que fica no cache

| Dado | Tempo máximo | Apagado quando |
|---|---|---|
| Mixes finalizados da liga (placar, mapas, linhas de cada jogador) | 2 min | Qualquer ação que grava histórico/ELO/perfis/ligas/níveis |
| Histórico de ELO da liga | 2 min | Idem |
| Membros da liga com o ELO | 2 min | Idem |
| Ligas de cada pessoa | 2 min | Idem |
| Nomes, fotos e Steam dos perfis | 2 min | Idem, e quando o cron baixa uma foto da Steam |
| Lista de ligas | 10 min | Idem |
| Faixas de nível | 10 min | Idem |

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

`MEUMIX_SHARED_CACHE=0` no `.env.production.local` da VPS e `sudo systemctl restart meumix`:
todas as leituras voltam ao caminho antigo, sem novo deploy.
