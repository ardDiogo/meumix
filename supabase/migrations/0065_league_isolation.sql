-- MeuMix — isolamento das ligas no banco (docs/seguranca, P-07)
-- Executar depois de 0064, e só DEPOIS do deploy do código compatível (card, /confirmar,
-- /api/historico). Pode ser executado mais de uma vez.
--
-- Antes: as 21 tabelas com dados de liga tinham leitura pública (qualquer um, até sem
-- login, lia tudo pela chave pública). Depois: lê quem é membro ATIVO da liga, ou admin
-- da plataforma (profiles.role = 'admin'). O servidor (service_role) continua lendo tudo.
-- O Realtime também respeita estas políticas (quem não é da liga não recebe os avisos dela).
--
-- Rollback: supabase/rollback/0065_league_isolation_rollback.sql (recria exatamente as
-- políticas guardadas em rls_policy_backup_0065 por esta migração).

-- 1. Cópia exata das políticas de leitura atuais (só na primeira execução).
create table if not exists public.rls_policy_backup_0065 (
  tablename text not null,
  policyname text not null,
  permissive text not null,
  roles name[] not null,
  cmd text not null,
  qual text,
  with_check text,
  saved_at timestamptz not null default now(),
  primary key (tablename, policyname)
);
alter table public.rls_policy_backup_0065 enable row level security;
revoke all on public.rls_policy_backup_0065 from anon, authenticated;

insert into public.rls_policy_backup_0065 (tablename, policyname, permissive, roles, cmd, qual, with_check)
select p.tablename, p.policyname, p.permissive, p.roles, p.cmd, p.qual, p.with_check
from pg_policies p
where p.schemaname = 'public'
  and p.cmd in ('SELECT', 'ALL')
  and p.policyname not like 'liga: %'
  and p.tablename in (
    'mix_matches', 'league_elo_history', 'elo_change_logs', 'league_members', 'player_badges', 'badge_progress',
    'player_match_records', 'match_gc_maps', 'clips',
    'mix_schedules', 'mix_registrations', 'map_votes', 'captain_votes', 'mix_draft_state', 'mix_draft_reviews',
    'mix_team_suggestions', 'mix_team_suggestion_votes', 'mix_cancellations', 'mix_skips',
    'map_tiebreaker_rounds', 'map_tiebreaker_votes')
on conflict do nothing;

-- 2. Quem pode ler. security definer: as consultas internas não passam pelo RLS
--    (sem recursão, inclusive na própria league_members). O papel 'admin' só muda pelo
--    servidor: profiles não tem permissão de escrita para anon/authenticated (0023).
create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin');
$$;

create or replace function public.can_read_league(p_league uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select p_league is not null and (select auth.uid()) is not null and (
    exists (select 1 from public.league_members m
             where m.league_id = p_league and m.user_id = (select auth.uid()) and m.active)
    or public.is_platform_admin());
$$;

create or replace function public.can_read_match(p_match uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_read_league((select league_id from public.mix_matches where id = p_match));
$$;

create or replace function public.can_read_schedule(p_schedule uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_read_league((select community_id from public.mix_schedules where id = p_schedule));
$$;

create or replace function public.can_read_tiebreak_round(p_round uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_read_schedule((select schedule_id from public.map_tiebreaker_rounds where id = p_round));
$$;

revoke all on function public.is_platform_admin() from public;
revoke all on function public.can_read_league(uuid) from public;
revoke all on function public.can_read_match(uuid) from public;
revoke all on function public.can_read_schedule(uuid) from public;
revoke all on function public.can_read_tiebreak_round(uuid) from public;
grant execute on function public.is_platform_admin() to anon, authenticated, service_role;
grant execute on function public.can_read_league(uuid) to anon, authenticated, service_role;
grant execute on function public.can_read_match(uuid) to anon, authenticated, service_role;
grant execute on function public.can_read_schedule(uuid) to anon, authenticated, service_role;
grant execute on function public.can_read_tiebreak_round(uuid) to anon, authenticated, service_role;

-- 3. Troca as políticas de leitura (só as guardadas no passo 1) pelas da liga.
do $$
declare r record;
begin
  for r in select tablename, policyname from public.rls_policy_backup_0065 loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Dados da liga (coluna da liga).
drop policy if exists "liga: membros leem" on public.mix_matches;
create policy "liga: membros leem" on public.mix_matches for select using (public.can_read_league(league_id));
drop policy if exists "liga: membros leem" on public.league_elo_history;
create policy "liga: membros leem" on public.league_elo_history for select using (public.can_read_league(league_id));
drop policy if exists "liga: membros leem" on public.elo_change_logs;
create policy "liga: membros leem" on public.elo_change_logs for select using (public.can_read_league(league_id));
-- A própria linha (ex.: saber de quais ligas é) e as da liga em que joga.
drop policy if exists "liga: membros leem" on public.league_members;
create policy "liga: membros leem" on public.league_members for select
  using (user_id = (select auth.uid()) or public.can_read_league(league_id));
-- Insígnias dadas à mão valem em todas as ligas (liga nula): não são dado de liga; só logados.
drop policy if exists "liga: membros leem" on public.player_badges;
create policy "liga: membros leem" on public.player_badges for select
  using (case when league_id is null then (select auth.uid()) is not null else public.can_read_league(league_id) end);
drop policy if exists "liga: membros leem" on public.badge_progress;
create policy "liga: membros leem" on public.badge_progress for select
  using (case when league_id is null then (select auth.uid()) is not null else public.can_read_league(league_id) end);

-- Dados do mix finalizado (pelo mix).
drop policy if exists "liga: membros leem" on public.player_match_records;
create policy "liga: membros leem" on public.player_match_records for select using (public.can_read_match(match_id));
drop policy if exists "liga: membros leem" on public.match_gc_maps;
create policy "liga: membros leem" on public.match_gc_maps for select using (public.can_read_match(match_id));
-- Clipe sem mix: só o dono e os admins da plataforma.
drop policy if exists "liga: membros leem" on public.clips;
create policy "liga: membros leem" on public.clips for select
  using (case when match_id is null then user_id = (select auth.uid()) or public.is_platform_admin()
              else public.can_read_match(match_id) end);

-- Mix em andamento (pela agenda).
drop policy if exists "liga: membros leem" on public.mix_schedules;
create policy "liga: membros leem" on public.mix_schedules for select using (public.can_read_league(community_id));
do $$
declare t text;
begin
  foreach t in array array['mix_registrations', 'map_votes', 'captain_votes', 'mix_draft_state', 'mix_draft_reviews',
                           'mix_team_suggestions', 'mix_team_suggestion_votes', 'mix_cancellations', 'mix_skips',
                           'map_tiebreaker_rounds'] loop
    execute format('drop policy if exists "liga: membros leem" on public.%I', t);
    execute format('create policy "liga: membros leem" on public.%I for select using (public.can_read_schedule(schedule_id))', t);
  end loop;
end $$;
drop policy if exists "liga: membros leem" on public.map_tiebreaker_votes;
create policy "liga: membros leem" on public.map_tiebreaker_votes for select
  using (public.can_read_tiebreak_round(round_id));
