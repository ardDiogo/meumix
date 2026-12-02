-- P-07: isolamento das ligas (0065). Rodado por scripts/test-league-isolation.sh.
-- Duas ligas com dados nas 21 tabelas; confere o que cada papel lê.
\set ON_ERROR_STOP 1
\pset tuples_only on
\pset format unaligned

begin;
insert into auth.users (id, email, raw_user_meta_data) values
  ('00000000-0000-4000-8000-0000000000a1', 'm1@teste.local', '{"display_name":"Membro1"}'),
  ('00000000-0000-4000-8000-0000000000a2', 'm2@teste.local', '{"display_name":"Membro2"}'),
  ('00000000-0000-4000-8000-0000000000a3', 'ex@teste.local', '{"display_name":"ExMembro"}'),
  ('00000000-0000-4000-8000-0000000000a4', 'adm@teste.local', '{"display_name":"Admin"}');
update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a4';

insert into public.communities (id, slug, name) values
  ('00000000-0000-4000-8000-00000000000a', 'liga-1', 'Liga 1'),
  ('00000000-0000-4000-8000-00000000000b', 'liga-2', 'Liga 2');
insert into public.league_members (league_id, user_id, active) values
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000a1', true),
  ('00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-0000000000a3', false),
  ('00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-0000000000a2', true);

-- Uma linha por liga em cada tabela (L = liga 1, M = liga 2).
create temp table fx (k text primary key, v uuid);
insert into fx values
  ('L', '00000000-0000-4000-8000-00000000000a'), ('M', '00000000-0000-4000-8000-00000000000b'),
  ('m1', '00000000-0000-4000-8000-0000000000a1'), ('m2', '00000000-0000-4000-8000-0000000000a2'),
  ('matchL', gen_random_uuid()), ('matchM', gen_random_uuid()),
  ('schL', gen_random_uuid()), ('schM', gen_random_uuid()),
  ('roundL', gen_random_uuid()), ('roundM', gen_random_uuid()),
  ('recL', gen_random_uuid()), ('recM', gen_random_uuid()), ('badge', gen_random_uuid());

do $$
declare
  L uuid := (select v from fx where k = 'L'); M uuid := (select v from fx where k = 'M');
  m1 uuid := (select v from fx where k = 'm1'); m2 uuid := (select v from fx where k = 'm2');
  badge uuid := (select v from fx where k = 'badge');
  lg uuid; mt uuid; sc uuid; rd uuid; rc uuid; who uuid; side text;
begin
  insert into public.badges (id, name) values (badge, 'Teste');
  foreach side in array array['L', 'M'] loop
    lg := case side when 'L' then L else M end;
    who := case side when 'L' then m1 else m2 end;
    mt := (select v from fx where k = 'match' || side);
    sc := (select v from fx where k = 'sch' || side);
    rd := (select v from fx where k = 'round' || side);
    rc := (select v from fx where k = 'rec' || side);
    insert into public.mix_matches (id, event_date, platform, league_id) values (mt, '2026-11-24', 'gc', lg);
    insert into public.player_match_records (id, match_id, user_id, player_name, team) values (rc, mt, who, 'x', 'A');
    insert into public.match_gc_maps (match_id, map_order, map_id, data) values (mt, 1, 'de_dust2', '{}');
    insert into public.league_elo_history (record_id, league_id, match_id, user_id, event_date, elo_before, elo_after, level_before, level_after)
      values (rc, lg, mt, who, '2026-11-24', 100, 110, 1, 1);
    insert into public.elo_change_logs (user_id, old_elo, new_elo, old_level, new_level, reason, league_id, match_id)
      values (who, 100, 110, 1, 1, 'mix', lg, mt);
    insert into public.player_badges (user_id, badge_id, league_id) values (who, badge, lg);
    insert into public.badge_progress (user_id, badge_id, current, target, league_id) values (who, badge, 1, 2, lg);
    insert into public.clips (user_id, match_id, clip_id, title) values (who, mt, 'clip' || side || 'abcdef', 'c');
    insert into public.mix_schedules (id, community_id, recurrence_kind, weekday, event_time, registration_opens_at)
      values (sc, lg, 'weekly', 1, '22:00', '20:00');
    insert into public.mix_registrations (schedule_id, event_date, user_id) values (sc, '2026-12-01', who);
    insert into public.map_votes (schedule_id, event_date, user_id, map_id) values (sc, '2026-12-01', who, 'de_dust2');
    insert into public.captain_votes (schedule_id, event_date, voter_id, candidate_id) values (sc, '2026-12-01', who, '00000000-0000-4000-8000-0000000000a4');
    insert into public.mix_draft_state (schedule_id, event_date, captain_a, captain_b)
      values (sc, '2026-12-01', who, (select id from public.profiles where id <> who limit 1));
    insert into public.mix_draft_reviews (schedule_id, event_date) values (sc, '2026-12-01');
    insert into public.mix_team_suggestions (schedule_id, event_date, team_a, team_b) values (sc, '2026-12-01', array[who], array[who]);
    insert into public.mix_team_suggestion_votes (schedule_id, event_date, user_id, agree) values (sc, '2026-12-01', who, true);
    insert into public.mix_cancellations (schedule_id, event_date, user_id, registered_at) values (sc, '2026-12-01', who, now());
    insert into public.mix_skips (schedule_id, event_date) values (sc, '2026-12-01');
    insert into public.map_tiebreaker_rounds (id, schedule_id, event_date, round_number, candidate_maps, slots)
      values (rd, sc, '2026-12-01', 1, array['de_dust2'], 1);
    insert into public.map_tiebreaker_votes (round_id, user_id, maps) values (rd, who, array['de_dust2']);
  end loop;
  -- Insígnia manual (vale em todas as ligas) e clipe sem mix (do membro 2).
  insert into public.badges (id, name) values ('00000000-0000-4000-8000-0000000000b2', 'Manual');
  insert into public.player_badges (user_id, badge_id, league_id) values (m1, '00000000-0000-4000-8000-0000000000b2', null);
  insert into public.clips (user_id, match_id, clip_id, title) values (m2, null, 'semmixabcdef', 'sem mix');
end $$;

-- Quantas linhas um papel lê numa tabela.
create function pg_temp.seen(t text, as_role text, uid uuid) returns int language plpgsql as $$
declare n int;
begin
  -- Como no Supabase: o visitante tem JWT com role anon e sem sub.
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', as_role)::text, true);
  execute format('set local role %I', as_role);
  execute format('select count(*) from public.%I', t) into n;
  reset role;
  return n;
end $$;

do $$
declare
  t text;
  m1 uuid := '00000000-0000-4000-8000-0000000000a1'; m2 uuid := '00000000-0000-4000-8000-0000000000a2';
  ex uuid := '00000000-0000-4000-8000-0000000000a3'; adm uuid := '00000000-0000-4000-8000-0000000000a4';
  tables text[] := array['mix_matches', 'league_elo_history', 'elo_change_logs', 'badge_progress', 'player_match_records',
    'match_gc_maps', 'mix_schedules', 'mix_registrations', 'map_votes', 'captain_votes', 'mix_draft_state',
    'mix_draft_reviews', 'mix_team_suggestions', 'mix_team_suggestion_votes', 'mix_cancellations', 'mix_skips',
    'map_tiebreaker_rounds', 'map_tiebreaker_votes'];
  got int;
begin
  -- 18 tabelas com uma linha por liga: membro lê 1 (a da sua liga), ex-membro e visitante 0, admin 2.
  foreach t in array tables loop
    if pg_temp.seen(t, 'authenticated', m1) <> 1 then raise exception 'FALHOU %: membro da liga 1 leu % linhas (esperado 1)', t, pg_temp.seen(t, 'authenticated', m1); end if;
    if pg_temp.seen(t, 'authenticated', m2) <> 1 then raise exception 'FALHOU %: membro da liga 2 leu % linhas (esperado 1)', t, pg_temp.seen(t, 'authenticated', m2); end if;
    if pg_temp.seen(t, 'authenticated', ex) <> 0 then raise exception 'FALHOU %: ex-membro (inativo) leu dados', t; end if;
    if pg_temp.seen(t, 'anon', null) <> 0 then raise exception 'FALHOU %: visitante sem login leu dados', t; end if;
    if pg_temp.seen(t, 'authenticated', adm) <> 2 then raise exception 'FALHOU %: admin leu % linhas (esperado 2)', t, pg_temp.seen(t, 'authenticated', adm); end if;
  end loop;
  -- Que linha o membro 1 lê: a da liga 1, nunca a da 2.
  perform set_config('request.jwt.claims', json_build_object('sub', m1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  if exists (select 1 from public.mix_matches where league_id = '00000000-0000-4000-8000-00000000000b') then
    reset role; raise exception 'FALHOU: membro da liga 1 leu mix da liga 2';
  end if;
  reset role;
  raise notice 'ok  P-07 18 tabelas: membro só a própria liga; ex-membro, visitante: nada; admin: tudo';

  -- league_members: a própria linha (mesmo inativo) e as da liga em que joga.
  if pg_temp.seen('league_members', 'authenticated', m1) <> 2 then raise exception 'FALHOU league_members: membro 1'; end if;
  if pg_temp.seen('league_members', 'authenticated', m2) <> 1 then raise exception 'FALHOU league_members: membro 2'; end if;
  if pg_temp.seen('league_members', 'authenticated', ex) <> 1 then raise exception 'FALHOU league_members: ex-membro deve ler só a própria linha'; end if;
  if pg_temp.seen('league_members', 'anon', null) <> 0 then raise exception 'FALHOU league_members: visitante'; end if;
  if pg_temp.seen('league_members', 'authenticated', adm) <> 3 then raise exception 'FALHOU league_members: admin'; end if;
  raise notice 'ok  P-07 league_members: própria linha + liga em que joga (sem recursão)';

  -- player_badges: a da liga + a manual (liga nula) para logados.
  if pg_temp.seen('player_badges', 'authenticated', m1) <> 2 then raise exception 'FALHOU player_badges: membro 1'; end if;
  if pg_temp.seen('player_badges', 'authenticated', ex) <> 1 then raise exception 'FALHOU player_badges: manual para logado'; end if;
  if pg_temp.seen('player_badges', 'anon', null) <> 0 then raise exception 'FALHOU player_badges: visitante'; end if;
  if pg_temp.seen('player_badges', 'authenticated', adm) <> 3 then raise exception 'FALHOU player_badges: admin'; end if;
  raise notice 'ok  P-07 player_badges: liga do membro + manuais só para logados';

  -- clips: do mix da liga; sem mix, só o dono e o admin.
  if pg_temp.seen('clips', 'authenticated', m1) <> 1 then raise exception 'FALHOU clips: membro 1 (não vê o clipe sem mix do outro)'; end if;
  if pg_temp.seen('clips', 'authenticated', m2) <> 2 then raise exception 'FALHOU clips: membro 2 (liga + o próprio sem mix)'; end if;
  if pg_temp.seen('clips', 'anon', null) <> 0 then raise exception 'FALHOU clips: visitante'; end if;
  if pg_temp.seen('clips', 'authenticated', adm) <> 3 then raise exception 'FALHOU clips: admin'; end if;
  raise notice 'ok  P-07 clips: da liga; sem mix só o dono e o admin';
end $$;

-- Médias (0066, player_averages): security invoker, então segue as mesmas regras de leitura.
do $$
declare
  m1 uuid := (select v from fx where k = 'm1'); m2 uuid := (select v from fx where k = 'm2');
  outro uuid := gen_random_uuid(); n int;
begin
  perform set_config('request.jwt.claims', json_build_object('sub', m1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into n from public.player_averages(array[m1, m2], outro);
  reset role;
  if n <> 1 then raise exception 'FALHOU player_averages: membro 1 recebeu % jogadores (esperado só ele, da liga 1)', n; end if;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
  select count(*) into n from public.player_averages(array[m1, m2], outro);
  reset role;
  if n <> 0 then raise exception 'FALHOU player_averages: visitante recebeu dados'; end if;
  raise notice 'ok  0066 player_averages: só dados que quem chama pode ler';
end $$;

-- Papel admin protegido: o jogador não se promove.
do $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-4000-8000-0000000000a1', 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin
    update public.profiles set role = 'admin' where id = '00000000-0000-4000-8000-0000000000a1';
    reset role;
    if (select role from public.profiles where id = '00000000-0000-4000-8000-0000000000a1') = 'admin' then
      raise exception 'FALHOU: jogador virou admin';
    end if;
  exception when insufficient_privilege then reset role;
  end;
  raise notice 'ok  P-07 papel admin: jogador não consegue se promover';
end $$;

-- Funções de checagem: não expõem nada além de sim/não; a cópia das políticas é privada.
do $$
declare n int;
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
  begin
    select count(*) into n from public.rls_policy_backup_0065;
    reset role; raise exception 'FALHOU: visitante leu a cópia das políticas';
  exception when insufficient_privilege then reset role;
  end;
  raise notice 'ok  P-07 cópia das políticas: privada';
end $$;
rollback;
\echo 'Isolamento das ligas: todos os testes passaram.'
