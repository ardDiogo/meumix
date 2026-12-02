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
      if (range) rows = rows.slice(range[0], range[1] + 1);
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
