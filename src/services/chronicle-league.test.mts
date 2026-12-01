/**
 * Crônica na liga do mix (regressão): gerada fora da renderização (ao finalizar ou no
 * botão), o ranking usa a liga do mix, não a do seletor do topo de quem finalizou.
 * Rodar com `npm run test:cronica-liga`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

const LEAGUES = [
  // Sem dia da semana: o seletor prefere a liga com mix no dia, e o teste não pode depender da data.
  { id: "L1", slug: "lanterna", name: "Mix da Lanterna", weekday: null, sort_order: 1 },
  { id: "L2", slug: "jantinha", name: "Mix do Jantinha", weekday: null, sort_order: 2 },
];
// O admin está com a Lanterna no topo; o mix finalizado é do Jantinha.
let cookieLeague = "lanterna";
const MATCH = { id: "m-jantinha", league_id: "L2" };

function from(table: string) {
  const q: any = {
    select: () => q,
    order: () => q,
    eq: () => q,
    in: () => q,
    maybeSingle: () => Promise.resolve({ data: table === "mix_matches" ? MATCH : null, error: null }),
    then: (res: (v: unknown) => void) =>
      res({ data: table === "communities" ? LEAGUES : [], error: null, count: table === "league_members" ? 1 : null }),
  };
  return q;
}
const client = { from };
mock.module(url("lib/supabase/server.ts"), { namedExports: { createSupabaseServerClient: async () => client } });
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => client } });
mock.module("next/headers", {
  namedExports: {
    cookies: async () => ({
      get: (n: string) => (n === "meumix_liga" || n.includes("liga") ? { value: cookieLeague } : undefined),
    }),
  },
});
mock.module(url("services/auth.ts"), {
  namedExports: { getSession: async () => ({ id: "admin", role: "admin", isSuperAdmin: true }) },
});
mock.module(url("services/league-today.ts"), { namedExports: { leagueIdsWithMixToday: async () => new Set() } });
mock.module(url("services/levels.ts"), { namedExports: { getLevels: async () => [] } });
mock.module(url("services/avatars.ts"), { namedExports: { profileAvatars: async () => new Map() } });

const league = await import(url("services/league.ts"));

test("fora da renderização, setRequestLeague não tem efeito (por isso a crônica errava)", async () => {
  const before = await league.leagueScope();
  league.setRequestLeague("jantinha");
  const after = await league.leagueScope();
  assert.equal((after as any)?.slug, (before as any)?.slug);
});

test("withLeague força a liga só dentro da função, também fora da renderização", async () => {
  assert.equal(((await league.leagueScope()) as any)?.slug, "lanterna");
  const inside = await league.withLeague("jantinha", async () => ((await league.leagueScope()) as any)?.slug);
  assert.equal(inside, "jantinha");
  assert.equal(((await league.leagueScope()) as any)?.slug, "lanterna", "fora dela, volta à liga do topo");
});

test("execuções em paralelo não se misturam", async () => {
  const slow = (slug: string, ms: number) =>
    league.withLeague(slug, async () => {
      await new Promise((r) => setTimeout(r, ms));
      return ((await league.leagueScope()) as any)?.slug;
    });
  assert.deepEqual(await Promise.all([slow("jantinha", 30), slow("lanterna", 10)]), ["jantinha", "lanterna"]);
});

test("liga do mix finalizado", async () => {
  assert.equal((await league.leagueOfMatch("m-jantinha"))?.slug, "jantinha");
});

// A crônica de ponta a ponta: o ranking que ela lê é o da liga do mix.
mock.module(url("services/queries.ts"), {
  namedExports: {
    getRanking: async () => {
      const scope = (await league.leagueScope()) as any;
      return { rows: [{ player: { nickname: `líder da ${scope?.slug}` }, elo: 1000 }], total: 1 };
    },
  },
});
mock.module(url("services/index.ts"), {
  namedExports: {
    getDataSource: () => ({
      getMix: async () => ({
        id: "m-jantinha",
        status: "finished",
        scheduledAt: "2026-11-24T23:00:00Z",
        teams: [{ name: "Time A" }, { name: "Time B" }],
        maps: [],
      }),
    }),
  },
});
mock.module(url("services/match-report.ts"), {
  namedExports: {
    getMatchReport: async () => ({
      rows: [
        {
          userId: null,
          name: "x",
          team: "A",
          k: 1,
          a: 0,
          d: 1,
          adr: 0,
          fk: 0,
          rp: null,
          isMvp: true,
          isLanterna: false,
        },
      ],
    }),
  },
});
mock.module(url("services/bolao.ts"), { namedExports: { bolaoForMatch: async () => null } });
mock.module(url("services/ai-vision.ts"), {
  namedExports: { textJson: async () => null, visionConfigured: () => false },
});

test("crônica gerada com a Lanterna no topo usa o ranking do Jantinha (liga do mix)", async () => {
  cookieLeague = "lanterna";
  const { chronicleInput } = await import(url("services/chronicle.ts"));
  const input = await chronicleInput("m-jantinha");
  assert.equal(input?.leader?.name, "líder da jantinha");
});
