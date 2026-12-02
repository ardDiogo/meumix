-- EXPLAIN ANALYZE das consultas mais pesadas (scripts/perf-db.sh), no volume de perf-seed.sql.
\pset pager off
\set liga '''00000000-0000-0000-0000-000000000001'''
\set mix '''' `echo -n` ''''
select id as mix from mix_matches where league_id = :liga order by event_date desc limit 1 \gset
select array_agg(user_id) as jogadores from player_match_records where match_id = :'mix' \gset

\echo '== 1. Histórico de ELO da liga (cache da liga): league_elo_history por liga'
explain (analyze, buffers, costs off, summary on) select user_id, match_id, event_date, elo_before, elo_after
  from league_elo_history where league_id = :liga order by event_date, user_id limit 1000;

\echo '== 2. Relatório do mix: league_elo_history por mix (match_id)'
explain (analyze, buffers, costs off, summary on) select * from league_elo_history where match_id = :'mix';

\echo '== 3. Mixes da liga: mix_matches por liga'
explain (analyze, buffers, costs off, summary on) select id, schedule_id, event_date, maps, team_a_name, team_b_name, finalized_at
  from mix_matches where league_id = :liga order by event_date desc;

\echo '== 4. Linhas dos mixes: player_match_records por lote de mixes'
explain (analyze, buffers, costs off, summary on) select * from player_match_records
  where match_id in (select id from mix_matches where league_id = :liga order by event_date desc limit 50);

\echo '== 5. Bolão (antes): todos os palpites, de todas as ligas'
explain (analyze, buffers, costs off, summary on) select * from mix_predictions limit 10000;

\echo '== 6. Bolão (depois): palpites só das agendas da liga, em páginas'
explain (analyze, buffers, costs off, summary on) select * from mix_predictions
  where schedule_id in (select schedule_id from mix_schedules where community_id = :liga)
  order by event_date, user_id, schedule_id limit 1000;

\echo '== 7. Médias dos jogadores (antes): todos os mapas da GC, menos o do mix'
explain (analyze, buffers, costs off, summary on) select data from match_gc_maps where match_id <> :'mix';

\echo '== 8. Médias dos jogadores: linhas dos 10 jogadores, menos o mix'
explain (analyze, buffers, costs off, summary on) select user_id, kills, deaths, first_kills, adr, kast
  from player_match_records where user_id = any (:'jogadores') and match_id <> :'mix';

\echo '== 9. Insígnias ativas da liga (página Jogadores)'
explain (analyze, buffers, costs off, summary on) select pb.*, b.* from player_badges pb join badges b on b.id = pb.badge_id
  where pb.deactivated_at is null and (pb.league_id is null or pb.league_id = :liga)
  order by pb.created_at desc, pb.id limit 1000;

\echo '== 10. Crônica: partidas dos 10 jogadores do mix'
explain (analyze, buffers, costs off, summary on) select match_id, user_id, team, is_mvp, is_lanterna
  from player_match_records where user_id = any (:'jogadores') order by match_id, user_id limit 1000;

\echo '== Tamanho do que cada leitura devolve'
select 'gc: todos os mapas (antes, médias)' as leitura, pg_size_pretty(sum(pg_column_size(data))::bigint) from match_gc_maps where match_id <> :'mix'
union all select 'palpites: todos (antes, bolão)', pg_size_pretty(sum(pg_column_size(p.*))::bigint) from mix_predictions p
union all select 'palpites: só da liga (depois)', pg_size_pretty(sum(pg_column_size(p.*))::bigint) from mix_predictions p
  where schedule_id in (select schedule_id from mix_schedules where community_id = :liga);
