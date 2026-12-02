-- Volume de ~3 anos para medir consultas (scripts/perf-db.sh). Nunca rode no banco real.
-- 2 ligas, 120 jogadores, 300 mixes por liga, 10 linhas por mix, 25 palpites por mix,
-- 3 mapas da GC por mix (JSON com 10 jogadores e 24 rounds), insígnias com histórico.
set session_replication_role = replica; -- sem gatilhos nem checagem de chaves (só volume)
set search_path = public, extensions;

insert into communities (id, slug, name, weekday, sort_order)
select ('00000000-0000-0000-0000-00000000000' || g)::uuid, 'liga' || g, 'Liga ' || g, g, g
from generate_series(1, 2) g;

insert into profiles (id, display_name, elo, level)
select md5('p' || g)::uuid, 'Jogador ' || g, 800 + (g * 37) % 900, 1 + g % 10
from generate_series(1, 120) g;

insert into league_members (league_id, user_id, elo, active, role)
select ('00000000-0000-0000-0000-00000000000' || l)::uuid, md5('p' || g)::uuid, 600 + (g * 53 + l) % 900, g % 17 <> 0, 'player'
from generate_series(1, 2) l, generate_series(1, 120) g
where (g + l) % 3 <> 0;

insert into mix_schedules (id, community_id, recurrence_kind, weekday, event_time, registration_opens_at, max_players)
select md5('s' || l)::uuid, ('00000000-0000-0000-0000-00000000000' || l)::uuid, 'weekly', l, '21:00', '08:00', 10
from generate_series(1, 2) l;

-- 300 mixes por liga, um por semana (datas distintas por liga).
insert into mix_matches (id, schedule_id, event_date, platform, maps, league_id, finalized_at)
select md5('m' || l || '-' || i)::uuid, md5('s' || l)::uuid, date '2024-01-01' + (i * 7 + l),
       'gc',
       jsonb_build_array(
         jsonb_build_object('map_id', 'dust2', 'score_a', 13, 'score_b', (i * 3) % 12),
         jsonb_build_object('map_id', 'mirage', 'score_a', (i * 5) % 12, 'score_b', 13),
         jsonb_build_object('map_id', 'inferno', 'score_a', 13, 'score_b', (i * 7) % 12)),
       ('00000000-0000-0000-0000-00000000000' || l)::uuid,
       (date '2024-01-01' + (i * 7 + l))::timestamptz + interval '23 hours'
from generate_series(1, 2) l, generate_series(1, 300) i;

-- 10 jogadores por mix (os da liga, girando).
insert into player_match_records (match_id, user_id, player_name, team, kills, deaths, assists, first_kills, adr, kast,
                                  wins, losses, is_mvp, is_lanterna, calculate_elo, elo_before, elo_after)
select md5('m' || l || '-' || i)::uuid, md5('p' || (1 + (i * 7 + k * 11 + l) % 120))::uuid,
       'Jogador ' || (1 + (i * 7 + k * 11 + l) % 120), case when k < 5 then 'A' else 'B' end,
       10 + (i + k) % 25, 10 + (i * k) % 20, (i + 2 * k) % 10, (i + k) % 6,
       60 + (i * k) % 50, 50 + (i + k * 3) % 40,
       case when k < 5 then 2 else 1 end, case when k < 5 then 1 else 2 end,
       k = 0, k = 9, true, 1000, 1000 + (i % 7) - 3
from generate_series(1, 2) l, generate_series(1, 300) i, generate_series(0, 9) k;

insert into league_elo_history (record_id, league_id, match_id, user_id, event_date, elo_before, elo_after, level_before, level_after)
select r.id, m.league_id, r.match_id, r.user_id, m.event_date, 1000, 1000 + ((abs(hashtext(r.id::text)) % 41) - 20), 5, 5
from player_match_records r join mix_matches m on m.id = r.match_id;

insert into mix_draft_state (schedule_id, event_date, status, captain_a, captain_b)
select m.schedule_id, m.event_date, 'completed',
       (select user_id from player_match_records where match_id = m.id and team = 'A' order by user_id limit 1),
       (select user_id from player_match_records where match_id = m.id and team = 'B' order by user_id limit 1)
from mix_matches m;

-- 25 palpites por mix (15.000).
insert into mix_predictions (schedule_id, event_date, user_id, winner_captain, maps_won, maps_lost, mvp_id, lanterna_id)
select m.schedule_id, m.event_date, md5('p' || (1 + (q * 13 + extract(doy from m.event_date)::int) % 120))::uuid,
       case when q % 2 = 0 then d.captain_a else d.captain_b end, 2, q % 2, d.captain_a, d.captain_b
from mix_matches m join mix_draft_state d on d.schedule_id = m.schedule_id and d.event_date = m.event_date,
     generate_series(0, 24) q
on conflict do nothing;

-- 3 mapas da GC por mix, com JSON parecido com o importado (10 jogadores, 24 rounds).
insert into match_gc_maps (match_id, map_order, map_id, data)
select m.id, o, (array['dust2', 'mirage', 'inferno'])[o],
       jsonb_build_object(
         'scoreA', 13, 'scoreB', 11,
         'players', (select jsonb_agg(jsonb_build_object(
                        'userId', r.user_id, 'nick', r.player_name, 'team', r.team, 'rating', 0.8 + (r.kills % 10) / 20.0,
                        'swing', ((r.kills % 7) - 3) / 100.0, 'k', r.kills, 'd', r.deaths, 'a', r.assists,
                        'adr', r.adr, 'kast', r.kast, 'hs', r.kills / 2, 'fa', r.first_kills,
                        'multi', jsonb_build_array(5, 3, 1, 0, 0),
                        'entries', jsonb_build_object('duels', 6, 'won', 3, 'lost', 3),
                        'trades', jsonb_build_object('made', 2, 'traded', 1),
                        'clutch', jsonb_build_object('situations', 2, 'won', r.kills % 2, 'v1Won', 0, 'v1Total', 1, 'vnWon', 0, 'vnTotal', 1)))
                     from player_match_records r where r.match_id = m.id),
         'rounds', (select jsonb_agg(jsonb_build_object('n', n, 'ct', case when n <= 12 then 'A' else 'B' end,
                                                        'w', case when n % 3 = 0 then 'B' else 'A' end,
                                                        'kills', jsonb_build_array(jsonb_build_object('t', 12.5, 'k', 'x', 'v', 'y'))))
                    from generate_series(1, 24) n))
from mix_matches m, generate_series(1, 3) o;

insert into badges (id, name, icon, color, kind)
select md5('b' || g)::uuid, 'Insignia ' || g, 'trophy', '#FF6A00', 'permanent' from generate_series(1, 30) g;

-- 3.600 conquistas (metade encerradas), por liga.
insert into player_badges (user_id, badge_id, source, source_ref, scope, league_id, created_at, deactivated_at)
select md5('p' || (1 + g % 120))::uuid, md5('b' || (1 + g % 30))::uuid, 'auto', 'ref' || g, '',
       ('00000000-0000-0000-0000-00000000000' || (1 + g % 2))::uuid,
       now() - (g || ' hours')::interval, case when g % 2 = 0 then now() - (g || ' minutes')::interval end
from generate_series(1, 3600) g
on conflict do nothing;

-- Casos de borda das médias: mapa sem rounds importados (vale o placar), jogador sem
-- rating, convidado (sem userId) e mapa sem a lista de jogadores.
update match_gc_maps set data = jsonb_set(data, '{rounds}', '[]'::jsonb) where map_order = 2 and (hashtext(match_id::text) % 5) = 0;
update match_gc_maps set data = jsonb_set(data, '{players,0,rating}', 'null'::jsonb) where map_order = 3 and (hashtext(match_id::text) % 4) = 0;
update match_gc_maps set data = jsonb_set(data, '{players,1,userId}', 'null'::jsonb) where map_order = 1 and (hashtext(match_id::text) % 6) = 0;
update match_gc_maps set data = data - 'players' where map_order = 1 and (hashtext(match_id::text) % 9) = 0;
update player_match_records set adr = null where (hashtext(id::text) % 7) = 0;
update player_match_records set kast = null where (hashtext(id::text) % 5) = 0;

reset session_replication_role;
analyze;
