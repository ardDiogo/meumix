/**
 * Fase 1b: o atraso de inscrição de quem não é titular, lido só com o necessário, dá
 * exatamente o mesmo resultado da regra completa (starterRule). Rodar com `npm run test:titulares`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

let tables: Record<string, Record<string, unknown>[]> = {};
let failTable: string | null = null;
let queries = 0;

/** Cliente falso: select de colunas (coluna que não existe = erro, como o PostgREST), eq e maybeSingle. */
function client() {
  return {
    from(table: string) {
      let cols = "*";
      const filters: [string, unknown][] = [];
      const run = () => {
        queries++;
        if (failTable === table) return { data: null, error: { message: "falha" } };
        const rows = (tables[table] ?? []).filter((r) => filters.every(([c, v]) => r[c] === v));
        if (cols !== "*") {
          const wanted = cols.split(",").map((c) => c.trim());
          for (const r of rows) {
            const missing = wanted.find((c) => !(c in r));
            if (missing) return { data: null, error: { message: `column ${missing} does not exist` } };
          }
          return { data: rows.map((r) => Object.fromEntries(wanted.map((c) => [c, r[c]]))), error: null };
        }
        return { data: rows, error: null };
      };
      const q: any = {
        select: (c: string) => ((cols = c), q),
        eq: (c: string, v: unknown) => (filters.push([c, v]), q),
        maybeSingle: async () => {
          const r = run();
          return r.error ? r : { data: (r.data as unknown[])[0] ?? null, error: null };
        },
        then: (res: (v: unknown) => void) => res(run()),
      };
      return q;
    },
  };
}

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://exemplo.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "x";
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => client() } });
const { starterRule, starterDelaySeconds } = await import(url("services/starters.ts"));

/** A regra de antes (starterDelaySeconds sobre starterRule). */
async function before(leagueId: string | null, userId: string | null) {
  if (!userId) return 0;
  const rule = await starterRule(leagueId);
  return rule.delayMinutes > 0 && !rule.starters.has(userId) ? rule.delayMinutes * 60 : 0;
}

const DELAYS: (number | null | "sem coluna")[] = [0, 5, 15, null, "sem coluna"];
const MEMBERS: (Record<string, unknown> | null)[] = [
  null,
  { starter: true, active: true },
  { starter: true, active: false },
  { starter: true, active: null },
  { starter: false, active: true },
  { starter: null, active: true },
];

test("mesmo atraso que a regra completa em todas as combinações", async () => {
  let cases = 0;
  for (const delay of DELAYS) {
    for (const member of MEMBERS) {
      for (const fail of [null, "communities", "league_members"]) {
        const league: Record<string, unknown> = { id: "L1", slug: "liga" };
        if (delay !== "sem coluna") league.non_starter_delay_minutes = delay;
        tables = {
          communities: [league, { id: "L2", slug: "outra", non_starter_delay_minutes: 30 }],
          league_members: [
            { league_id: "L1", user_id: "outro", starter: true, active: true },
            { league_id: "L2", user_id: "u1", starter: true, active: true },
            ...(member ? [{ league_id: "L1", user_id: "u1", ...member }] : []),
          ],
        };
        failTable = fail;
        for (const [l, u] of [
          ["L1", "u1"],
          ["L1", null],
          [null, "u1"],
          ["L9", "u1"],
        ] as const) {
          const label = JSON.stringify({ delay, member, fail, l, u });
          assert.equal(await starterDelaySeconds(l, u), await before(l, u), label);
          cases++;
        }
      }
    }
  }
  assert.ok(cases > 300);
});

test("liga sem atraso: uma consulta só e sem ler os membros", async () => {
  tables = {
    communities: [{ id: "L1", non_starter_delay_minutes: 0 }],
    league_members: [{ league_id: "L1", user_id: "u1", starter: false, active: true }],
  };
  failTable = null;
  queries = 0;
  assert.equal(await starterDelaySeconds("L1", "u1"), 0);
  assert.equal(queries, 1);
});
