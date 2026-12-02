-- MeuMix — desempenho das consultas (docs/desempenho.md). Só índices e uma função de
-- leitura: nenhum dado é alterado. Pode ser executado mais de uma vez.
-- Rollback: supabase/rollback/0066_query_performance_rollback.sql

-- Medido com scripts/perf-db.sh (~3 anos de dados). Um índice por liga e data no histórico
-- de ELO foi testado e descartado: com poucas ligas o Postgres prefere ler a tabela e ordenar.
--
-- 1. Relatório do mix (página do mix, card, crônica) lê o histórico de ELO pelo mix: sem
--    índice, varria a tabela inteira (uma linha por jogador e mix, cresce sem parar).
create index if not exists league_elo_history_match_idx on public.league_elo_history (match_id);

-- 2. Saídas da lista do mix: lidas a cada atualização da lista em dia de mix, pelo mix.
create index if not exists mix_cancellations_occurrence_idx on public.mix_cancellations (schedule_id, event_date);

-- 3. Médias de cada jogador em todos os mixes, menos um ("superou a si mesmo": dashboard,
--    página do mix, card). Antes o site baixava TODOS os mapas da GC (JSON completo, de
--    todas as ligas) só para tirar médias de 10 jogadores; agora o banco soma e devolve
--    uma linha por jogador. Mesma conta do código (src/services/match-report.ts):
--    - partidas, kills e mortes somados; ADR e KAST: média dos preenchidos; FK: média de todos;
--    - GC: rating e Swing ponderados pelos rounds de cada mapa (rounds = quantidade de
--      rounds importados; sem eles, placar A + B), só de quem tem rating.
-- security invoker: lê com as permissões de quem chama (as mesmas regras de leitura de antes).
create or replace function public.player_averages(p_users uuid[], p_exclude uuid)
returns table (
  user_id uuid,
  mixes bigint,
  kills bigint,
  deaths bigint,
  adr double precision,
  fk double precision,
  kast double precision,
  gc_rating double precision,
  gc_swing double precision,
  gc_rounds double precision
)
language sql stable security invoker set search_path = public as $$
  with rec as (
    select r.user_id,
           count(*) as mixes,
           coalesce(sum(coalesce(r.kills, 0)), 0)::bigint as kills,
           coalesce(sum(coalesce(r.deaths, 0)), 0)::bigint as deaths,
           avg(r.adr::double precision) as adr,
           avg(coalesce(r.first_kills, 0)::double precision) as fk,
           avg(r.kast::double precision) as kast
      from public.player_match_records r
     where r.user_id = any (p_users)
       and r.match_id <> p_exclude
     group by r.user_id
  ),
  maps as (
    select g.data,
           coalesce(
             nullif(case when jsonb_typeof(g.data -> 'rounds') = 'array' then jsonb_array_length(g.data -> 'rounds') end, 0),
             coalesce((g.data ->> 'scoreA')::double precision, 0) + coalesce((g.data ->> 'scoreB')::double precision, 0)
           ) as n
      from public.match_gc_maps g
     where g.match_id <> p_exclude
  ),
  gc as (
    select p ->> 'userId' as uid,
           sum((p ->> 'rating')::double precision * m.n) as rating,
           sum(coalesce((p ->> 'swing')::double precision, 0) * m.n) as swing,
           sum(m.n) as rounds
      from maps m
      cross join lateral jsonb_array_elements(
        case when jsonb_typeof(m.data -> 'players') = 'array' then m.data -> 'players' else '[]'::jsonb end
      ) as p
     where m.n > 0
       and (p ->> 'userId') = any (p_users::text[])
       and (p ->> 'rating') is not null
     group by 1
  )
  select rec.user_id, rec.mixes, rec.kills, rec.deaths, rec.adr, rec.fk, rec.kast,
         gc.rating, gc.swing, gc.rounds
    from rec
    left join gc on gc.uid = rec.user_id::text
$$;

revoke all on function public.player_averages(uuid[], uuid) from public;
grant execute on function public.player_averages(uuid[], uuid) to anon, authenticated, service_role;
