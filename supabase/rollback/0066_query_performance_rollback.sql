-- Desfaz a 0066_query_performance.sql (só índices e uma função de leitura; nenhum dado muda).
-- O site continua funcionando sem a função: volta a calcular as médias no servidor.
drop function if exists public.player_averages(uuid[], uuid);
drop index if exists public.league_elo_history_match_idx;
drop index if exists public.mix_cancellations_occurrence_idx;
