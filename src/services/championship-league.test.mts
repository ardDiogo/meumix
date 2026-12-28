/**
 * Campeonato por liga (src/services/championship-league.ts): cada liga vê só os seus
 * campeonatos; de outra liga não abre nem aceita inscrição. Sem a migração 0075: como antes.
 * Rodar com `npm run test:campeonato-liga`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

let T: Record<string, any[]> = {};
let missingColumn = false;
function from(table: string) {
  const filters: ((r: any) => boolean)[] = [];
  const q: any = {
    select: () => q,
    update: () => q,
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q),
    maybeSingle: () => ((q.single = true), q),
    then(res: (v: unknown) => void) {
      if (missingColumn && table === "championships") return res({ data: null, error: { code: "42703" } });
      const hit = (T[table] ?? []).filter((r) => filters.every((f) => f(r)));
      res({ data: q.single ? (hit[0] ?? null) : hit, error: null });
    },
  };
  return q;
}
let session: any = null;
let current: any = null;
let visible: string[] = [];
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => ({ from }) } });
mock.module(url("services/auth.ts"), { namedExports: { getSession: async () => session } });
mock.module(url("services/league.ts"), {
  namedExports: {
    getCurrentLeague: async () => current,
    visibleLeagues: async () => visible.map((id) => ({ id })),
  },
});

const { filterByCurrentLeague, canSeeChampionship, memberOfChampionshipLeague } = await import(
  url("services/championship-league.ts")
);
const admin = { from };
const reset = () => {
  T = {
    championships: [
      { id: "c-lanterna", league_id: "L1" },
      { id: "c-zama", league_id: "Z" },
      { id: "c-antigo", league_id: null },
    ],
    league_members: [
      { league_id: "L1", user_id: "u1", active: true },
      { league_id: "Z", user_id: "u2", active: true },
      { league_id: "L1", user_id: "u3", active: false },
    ],
  };
  missingColumn = false;
};
const list = [{ id: "c-lanterna" }, { id: "c-zama" }, { id: "c-antigo" }];
const ids = (l: { id: string }[]) => l.map((c) => c.id);

test("cada liga vê só os seus campeonatos (e os sem liga)", async () => {
  reset();
  current = { id: "L1" };
  assert.deepEqual(ids(await filterByCurrentLeague(list)), ["c-lanterna", "c-antigo"]);
  current = { id: "Z" };
  assert.deepEqual(ids(await filterByCurrentLeague(list)), ["c-zama", "c-antigo"]);
  current = { id: "none", none: true };
  assert.deepEqual(ids(await filterByCurrentLeague(list)), ["c-antigo"]);
});

test("sem a migração 0075: lista tudo, como antes", async () => {
  reset();
  missingColumn = true;
  current = { id: "Z" };
  assert.deepEqual(ids(await filterByCurrentLeague(list)), ["c-lanterna", "c-zama", "c-antigo"]);
});

test("campeonato de outra liga não abre", async () => {
  reset();
  visible = ["Z"];
  assert.equal(await canSeeChampionship("c-lanterna"), false);
  assert.equal(await canSeeChampionship("c-zama"), true);
  assert.equal(await canSeeChampionship("c-antigo"), true);
});

test("inscrição: só membro ativo da liga (super admin sempre)", async () => {
  reset();
  session = { id: "u1", isSuperAdmin: false };
  assert.equal(await memberOfChampionshipLeague(admin, "c-lanterna"), true);
  assert.equal(await memberOfChampionshipLeague(admin, "c-zama"), false);
  session = { id: "u3", isSuperAdmin: false };
  assert.equal(await memberOfChampionshipLeague(admin, "c-lanterna"), false, "membro removido");
  session = { id: "boss", isSuperAdmin: true };
  assert.equal(await memberOfChampionshipLeague(admin, "c-zama"), true);
  session = null;
  assert.equal(await memberOfChampionshipLeague(admin, "c-antigo"), false);
});
