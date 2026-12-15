-- MeuMix — "Desempenho no mix" com a média dos mixes ANTERIORES (a mesma do Coringa).
-- Só uma função de leitura: nenhum dado é alterado. Pode ser executado mais de uma vez.
-- Rollback: supabase/rollback/0069_player_averages_before_rollback.sql
--
-- Igual à player_averages (0066), mas só com os mixes que vieram ANTES de p_match, na mesma
-- ordem do Coringa (src/lib/coringa.ts): data do mix, depois finalized_at, depois id; de
-- todas as ligas. Assim a média é a "esperada" no dia do mix e não muda com mixes futuros.
-- Sem esta função o site faz a mesma conta no servidor (mais lento).
create or replace function public.player_averages_before(p_users uuid[], p_match uuid)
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
  with cur as (
    select m.event_date, coalesce(m.finalized_at, '-infinity'::timestamptz) as f, m.id
      from public.mix_matches m
     where m.id = p_match
  ),
  prev as (
    select m.id
      from public.mix_matches m, cur
     where (m.event_date, coalesce(m.finalized_at, '-infinity'::timestamptz), m.id) < (cur.event_date, cur.f, cur.id)
  ),
  rec as (
    select r.user_id,
           count(*) as mixes,
           coalesce(sum(coalesce(r.kills, 0)), 0)::bigint as kills,
           coalesce(sum(coalesce(r.deaths, 0)), 0)::bigint as deaths,
           avg(r.adr::double precision) as adr,
           avg(coalesce(r.first_kills, 0)::double precision) as fk,
           avg(r.kast::double precision) as kast
      from public.player_match_records r
     where r.user_id = any (p_users)
       and r.match_id in (select id from prev)
     group by r.user_id
  ),
  maps as (
    select g.data,
           coalesce(
             nullif(case when jsonb_typeof(g.data -> 'rounds') = 'array' then jsonb_array_length(g.data -> 'rounds') end, 0),
             coalesce((g.data ->> 'scoreA')::double precision, 0) + coalesce((g.data ->> 'scoreB')::double precision, 0)
           ) as n
      from public.match_gc_maps g
     where g.match_id in (select id from prev)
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

revoke all on function public.player_averages_before(uuid[], uuid) from public;
grant execute on function public.player_averages_before(uuid[], uuid) to anon, authenticated, service_role;
