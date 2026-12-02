/**
 * Cache por requisição da fonte de dados do Supabase (regressão): fora da renderização
 * (ação, rota, cron) cada chamada busca de novo e respeita a liga; dentro dela, a mesma
 * busca roda uma vez por liga. Rodar com `npm run test:cache`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import * as React from "react";

const ROOT = new URL("../../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

// Supabase falso: registra cada consulta (tabela + filtros) e devolve linhas fixas.
const log: string[] = [];
const TABLES: Record<string, Record<string, unknown>[]> = {
  mix_matches: [
    { id: "m1", league_id: "L1", event_date: "2026-11-24", maps: [], finalized_at: "x", schedule_id: null, team_a_name: null, team_b_name: null },
    { id: "m2", league_id: "L2", event_date: "2026-11-25", maps: [], finalized_at: "x", schedule_id: null, team_a_name: null, team_b_name: null },
  ],
  player_match_records: [
    { match_id: "m1", user_id: "u1", player_name: "a", team: "A", kills: 1, deaths: 1, assists: 0, first_kills: 0, adr: null, kast: null, is_mvp: false },
    { match_id: "m2", user_id: "u1", player_name: "a", team: "A", kills: 2, deaths: 1, assists: 0, first_kills: 0, adr: null, kast: null, is_mvp: false },
  ],
  profiles: [{ id: "u1", display_name: "a", elo: 999 }],
  league_members: [
    { league_id: "L1", user_id: "u1", elo: 100, active: true },
    { league_id: "L2", user_id: "u1", elo: 200, active: true },
  ],
};
function from(table: string) {
  const filters: [string, string, unknown][] = [];
  let range: [number, number] | null = null;
  const q: any = {
    select: () => q,
    order: () => q,
    limit: () => q,
    range: (a: number, b: number) => ((range = [a, b]), q),
    eq: (c: string, v: unknown) => (filters.push(["eq", c, v]), q),
    in: (c: string, v: unknown[]) => (filters.push(["in", c, v]), q),
    maybeSingle: () => q,
    then(res: (v: unknown) => void) {
      log.push(`${table}${filters.filter((f) => f[0] === "eq").map((f) => ` ${f[1]}=${f[2]}`).join("")}`);
      let rows = TABLES[table] ?? [];
      for (const [op, c, v] of filters)
        rows = rows.filter((r) => (op === "eq" ? r[c] === v : (v as unknown[]).includes(r[c])));
      if (range) rows = rows.slice(range[0], range[1] + 1);
      res({ data: rows, error: null });
    },
  };
  return q;
}
let currentScope: unknown = null;
mock.module(url("lib/supabase/server.ts"), { namedExports: { createSupabaseServerClient: async () => ({ from }) } });
mock.module(url("services/league.ts"), { namedExports: { leagueScope: async () => currentScope } });
mock.module(url("services/auth.ts"), { namedExports: { getSession: async () => null } });
mock.module(url("services/avatars.ts"), { namedExports: { profileAvatars: async () => new Map() } });

const { supabaseDataSource: ds } = await import(url("services/supabase/supabase-data-source.ts"));
const L1 = { id: "L1", slug: "a", name: "A", weekday: null };
const L2 = { id: "L2", slug: "b", name: "B", weekday: null };

// Simula a renderização de uma página (o dispatcher que o React instala por requisição).
const internals = (React as any).__SERVER_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
async function inRequest<T>(fn: () => Promise<T>) {
  const caches = new Map();
  internals.A = { getCacheForType: (f: () => unknown) => (caches.has(f) ? caches.get(f) : (caches.set(f, f()), caches.get(f))), cacheSignal: () => null };
  try { return await fn(); } finally { internals.A = null; }
}

test("fora da renderização (ação, rota, cron): filtra pela liga e não memoriza", async () => {
  assert.equal(internals.A ?? null, null);
  currentScope = L1;
  log.length = 0;
  assert.deepEqual((await ds.listMixes()).map((m: any) => m.id), ["m1"]);
  assert.deepEqual([...(await ds.getElos()).entries()], [["u1", 100]]);
  currentScope = L2;
  assert.deepEqual((await ds.listMixes()).map((m: any) => m.id), ["m2"]);
  assert.deepEqual([...(await ds.getElos()).entries()], [["u1", 200]]);
  assert.ok(log.includes("mix_matches league_id=L1") && log.includes("mix_matches league_id=L2"));
});

test("na renderização: repete a busca só uma vez por liga, e troca de liga busca de novo", async () => {
  log.length = 0;
  await inRequest(async () => {
    currentScope = L1;
    const a = await ds.listMixes();
    const b = await ds.listMixes({ status: "finished" });
    assert.equal(a, b, "mesmo resultado reaproveitado");
    await ds.getElos();
    await ds.getElos();
    await ds.listPlayers();
    await ds.listPlayers();
    currentScope = L2; // como setRequestLeagueOfMatch na página do mix
    assert.deepEqual((await ds.listMixes()).map((m: any) => m.id), ["m2"]);
    assert.deepEqual([...(await ds.getElos()).entries()], [["u1", 200]]);
    currentScope = "all";
    assert.deepEqual((await ds.listMixes()).map((m: any) => m.id).sort(), ["m1", "m2"]);
    assert.equal((await ds.getElos()).size, 0);
  });
  const count = (p: string) => log.filter((l) => l === p).length;
  assert.equal(count("mix_matches league_id=L1"), 1);
  assert.equal(count("mix_matches league_id=L2"), 1);
  assert.equal(count("mix_matches"), 1); // "all"
  assert.equal(count("league_members league_id=L1"), 1);
  assert.equal(count("profiles"), 2); // nomes (1) + lista de jogadores (1)
});

test("requisições diferentes (outro usuário/outra liga) não compartilham resultado", async () => {
  currentScope = L1;
  const a = await inRequest(() => ds.listMixes());
  const b = await inRequest(() => ds.listMixes());
  assert.notEqual(a, b);
});

test("mix pelo id: aparece em qualquer liga", async () => {
  currentScope = L1;
  assert.equal((await ds.getMix("00000000-0000-0000-0000-000000000000")), null);
  TABLES.mix_matches!.push({ ...TABLES.mix_matches![1]!, id: "11111111-1111-1111-1111-111111111111" });
  assert.equal((await inRequest(() => ds.getMix("11111111-1111-1111-1111-111111111111")))?.id, "11111111-1111-1111-1111-111111111111");
});
