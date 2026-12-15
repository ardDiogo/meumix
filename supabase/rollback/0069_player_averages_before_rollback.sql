-- Desfaz a 0069_player_averages_before.sql (só uma função de leitura; nenhum dado muda).
-- O site continua funcionando sem a função: calcula a média dos mixes anteriores no servidor.
drop function if exists public.player_averages_before(uuid[], uuid);
