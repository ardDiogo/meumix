/**
 * Ranking do bolão (src/services/bolao.ts): conferido em lote (todos os mixes de uma vez)
 * dá o mesmo resultado de conferir mix por mix, só com os mixes da liga e com a posição
 * de antes do último mix. Rodar com `npm run test:bolao-ranking`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

const map = (a: number, b: number) => ({ map_id: "dust2", score_a: a, score_b: b });
const TABLES: Record<string, Record<string, unknown>[]> = {
  mix_matches: [
    // Liga L1: dois mixes com bolão (o de 24/11 é o último). Liga L2: um mix (não conta).
    { id: "m1", league_id: "L1", schedule_id: "s1", event_date: "2026-11-17", maps: [map(13, 5), map(13, 7)] },
    {
      id: "m2",
      league_id: "L1",
      schedule_id: "s1",
      event_date: "2026-11-24",
      maps: [map(5, 13), map(13, 9), map(7, 13)],
    },
    { id: "m3", league_id: "L2", schedule_id: "s2", event_date: "2026-11-25", maps: [map(13, 1), map(13, 2)] },
  ],
  mix_draft_state: [
    { schedule_id: "s1", event_date: "2026-11-17", captain_a: "ca", captain_b: "cb" },
    { schedule_id: "s1", event_date: "2026-11-24", captain_a: "ca", captain_b: "cb" },
    { schedule_id: "s2", event_date: "2026-11-25", captain_a: "ca", captain_b: "cb" },
  ],
  player_match_records: [
    { match_id: "m1", user_id: "ca", team: "A", is_mvp: true, is_lanterna: false },
    { match_id: "m1", user_id: "cb", team: "B", is_mvp: false, is_lanterna: true },
    { match_id: "m2", user_id: "ca", team: "A", is_mvp: false, is_lanterna: true },
    { match_id: "m2", user_id: "cb", team: "B", is_mvp: true, is_lanterna: false },
    { match_id: "m3", user_id: "ca", team: "A", is_mvp: true, is_lanterna: false },
  ],
  mix_predictions: [
    // u1 acerta tudo no m1 (2x0, MVP ca, lanterna cb); u2 erra o vencedor.
    {
      schedule_id: "s1",
      event_date: "2026-11-17",
      user_id: "u1",
      winner_captain: "ca",
      maps_won: 2,
      maps_lost: 0,
      mvp_id: "ca",
      lanterna_id: "cb",
      updated_at: "x",
    },
    {
      schedule_id: "s1",
      event_date: "2026-11-17",
      user_id: "u2",
      winner_captain: "cb",
      maps_won: 2,
      maps_lost: 1,
      mvp_id: "cb",
      lanterna_id: "ca",
      updated_at: "x",
    },
    // m2: B ganha 2x1; u2 acerta tudo, u1 erra tudo.
    {
      schedule_id: "s1",
      event_date: "2026-11-24",
      user_id: "u1",
      winner_captain: "ca",
      maps_won: 2,
      maps_lost: 0,
      mvp_id: "ca",
      lanterna_id: "cb",
      updated_at: "x",
    },
    {
      schedule_id: "s1",
      event_date: "2026-11-24",
      user_id: "u2",
      winner_captain: "cb",
      maps_won: 2,
      maps_lost: 1,
      mvp_id: "cb",
      lanterna_id: "ca",
      updated_at: "x",
    },
    // Outra liga: não pode entrar no ranking da L1.
    {
      schedule_id: "s2",
      event_date: "2026-11-25",
      user_id: "u3",
      winner_captain: "ca",
      maps_won: 2,
      maps_lost: 0,
      mvp_id: "ca",
      lanterna_id: null,
      updated_at: "x",
    },
  ],
  profiles: [
    { id: "u1", display_name: "Um" },
    { id: "u2", display_name: "Dois" },
    { id: "u3", display_name: "Tres" },
  ],
};
const queries: string[] = [];
function from(table: string) {
  const filters: [string, string, unknown][] = [];
  let range: [number, number] | null = null;
  const q: any = {
    select: () => q,
    order: () => q,
    eq: (c: string, v: unknown) => (filters.push(["eq", c, v]), q),
    in: (c: string, v: unknown[]) => (filters.push(["in", c, v]), q),
    match: (o: Record<string, unknown>) => (Object.entries(o).forEach(([c, v]) => filters.push(["eq", c, v])), q),
    range: (a: number, b: number) => ((range = [a, b]), q),
    maybeSingle: () => ((q.single = true), q),
    then(res: (v: unknown) => void) {
      queries.push(table);
      let rows = TABLES[table] ?? [];
      for (const [op, c, v] of filters)
        rows = rows.filter((r) => (op === "eq" ? r[c] === v : (v as unknown[]).includes(r[c])));
      // Como o Supabase: no máximo 1000 linhas por consulta.
      rows = range ? rows.slice(range[0], Math.min(range[1], range[0] + 999) + 1) : rows.slice(0, 1000);
      res({ data: q.single ? (rows[0] ?? null) : rows, error: null });
    },
  };
  return q;
}
let scope: unknown = { id: "L1", slug: "a", name: "A", weekday: null };
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => ({ from }) } });
mock.module(url("services/league.ts"), { namedExports: { leagueScope: async () => scope } });
mock.module(url("services/avatars.ts"), { namedExports: { profileAvatars: async () => new Map() } });

const { getBolaoRanking, bolaoForMatch } = await import(url("services/bolao.ts"));

test("ranking em lote = soma de conferir mix por mix (e só a liga atual)", async () => {
  scope = { id: "L1", slug: "a", name: "A", weekday: null };
  const view = await getBolaoRanking();
  assert.equal(view.mixes, 2);
  assert.deepEqual(view.rows.map((r: any) => r.userId).sort(), ["u1", "u2"], "u3 é de outra liga");
  // Conferindo cada mix pelo caminho de um mix só (bolaoForMatch), a soma tem que bater.
  const per = new Map<string, number>();
  for (const id of ["m1", "m2"]) {
    const r = await bolaoForMatch(id, { withProfiles: false });
    for (const e of r.entries) per.set(e.userId, (per.get(e.userId) ?? 0) + (e.score?.points ?? 0));
  }
  for (const row of view.rows) assert.equal(row.points, per.get(row.userId), `pontos de ${row.userId}`);
  assert.ok(view.rows.find((r: any) => r.userId === "u1").points > 0);
});

test("posição de antes: ranking sem o último mix conferido", async () => {
  scope = { id: "L1", slug: "a", name: "A", weekday: null };
  const view = await getBolaoRanking();
  const r1 = await bolaoForMatch("m1", { withProfiles: false });
  const before = new Map(r1.entries.map((e: any) => [e.userId, e.score?.points ?? 0]));
  for (const p of view.previous) assert.equal(p.points, before.get(p.userId));
});

test("o resultado de todos os mixes vem numa busca só (não uma por mix)", async () => {
  scope = { id: "L1", slug: "a", name: "A", weekday: null };
  queries.length = 0;
  await getBolaoRanking();
  assert.equal(queries.filter((t) => t === "player_match_records").length, 1);
  assert.equal(queries.filter((t) => t === "mix_matches").length, 1);
});

test("volume: 40 mixes e 1.200 palpites (passa do limite de 1000 por consulta) dão o mesmo ranking", async () => {
  // Liga L3: 40 mixes, 10 jogadores por mix, 30 palpites por mix.
  const people = Array.from({ length: 40 }, (_, i) => `v${i}`);
  for (let i = 0; i < 40; i++) {
    const id = `x${String(i).padStart(2, "0")}`;
    const date = `2026-0${1 + (i % 9)}-${String(1 + (i % 27)).padStart(2, "0")}T${i}`;
    const a = people[i % 40]!;
    const b = people[(i + 5) % 40]!;
    TABLES.mix_matches!.push({
      id,
      league_id: "L3",
      schedule_id: "s3",
      event_date: date,
      maps: i % 3 ? [map(13, 4), map(13, 8)] : [map(4, 13), map(13, 2), map(9, 13)],
    });
    TABLES.mix_draft_state!.push({ schedule_id: "s3", event_date: date, captain_a: a, captain_b: b });
    for (let k = 0; k < 10; k++)
      TABLES.player_match_records!.push({
        match_id: id,
        user_id: people[(i + k) % 40],
        team: k < 5 ? "A" : "B",
        is_mvp: k === i % 10,
        is_lanterna: k === (i + 3) % 10,
      });
    for (let q = 0; q < 30; q++)
      TABLES.mix_predictions!.push({
        schedule_id: "s3",
        event_date: date,
        user_id: people[(i * 7 + q) % 40],
        winner_captain: q % 3 === 0 ? b : a,
        maps_won: 2,
        maps_lost: q % 2,
        mvp_id: people[(i + q) % 40],
        lanterna_id: people[(i + q + 1) % 40],
        updated_at: "x",
      });
  }
  for (const p of people) TABLES.profiles!.push({ id: p, display_name: p });
  // Sem duplicatas de palpite (chave: agenda, data, pessoa).
  const seen = new Set<string>();
  TABLES.mix_predictions = TABLES.mix_predictions!.filter((r) => {
    const k = `${r.schedule_id}|${r.event_date}|${r.user_id}`;
    return seen.has(k) ? false : (seen.add(k), true);
  });
  assert.ok(TABLES.mix_predictions.filter((r) => r.schedule_id === "s3").length > 1000);

  scope = { id: "L3", slug: "c", name: "C", weekday: null };
  const view = await getBolaoRanking();
  assert.equal(view.mixes, 40);
  const per = new Map<string, number>();
  for (let i = 0; i < 40; i++) {
    const r = await bolaoForMatch(`x${String(i).padStart(2, "0")}`, { withProfiles: false });
    for (const e of r.entries) per.set(e.userId, (per.get(e.userId) ?? 0) + (e.score?.points ?? 0));
  }
  assert.equal(view.rows.length, per.size, "todos os palpiteiros");
  for (const row of view.rows) assert.equal(row.points, per.get(row.userId), `pontos de ${row.userId}`);
});
