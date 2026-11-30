/**
 * P-07 no servidor (regressão): card do resultado, /api/historico e a leitura do
 * /confirmar pelo link pessoal. Rodar com `npm run test:p07`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

const L1 = { id: "L1", slug: "lanterna", name: "Lanterna", weekday: 1 };
const L2 = { id: "L2", slug: "jantinha", name: "Jantinha", weekday: 2 };
let session: any = null;
let visible: any[] = [];
const filters: string[] = [];
const getMixCalls: string[] = [];

function client(kind: string) {
  return {
    kind,
    from(table: string) {
      const q: any = {
        select: () => q,
        order: () => q,
        limit: () => q,
        gte: () => q,
        lte: () => q,
        eq: (c: string, v: unknown) => (filters.push(`${table}.${c}=${v}`), q),
        in: (c: string, v: unknown[]) => (filters.push(`${table}.${c} in ${(v as string[]).join(",")}`), q),
        then: (res: (v: unknown) => void) => res({ data: [], error: null }),
      };
      return q;
    },
  };
}
process.env.MEUMIX_DATA_SOURCE = "";
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://exemplo.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "x";
mock.module(url("lib/supabase/server.ts"), {
  namedExports: { createSupabaseServerClient: async () => client("usuario") },
});
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => client("servidor") } });
mock.module(url("services/auth.ts"), { namedExports: { getSession: async () => session } });
mock.module(url("services/league.ts"), {
  namedExports: {
    listLeagues: async () => [L1, L2],
    visibleLeagues: async () => visible,
    leagueOfMatch: async (id: string) => (id === "mix-jantinha" ? L2 : id === "mix-lanterna" ? L1 : null),
  },
});
mock.module(url("services/index.ts"), {
  namedExports: {
    getDataSource: () => ({
      kind: "supabase",
      getMix: async (id: string) => (getMixCalls.push(id), null),
    }),
  },
});
mock.module(url("services/match-report.ts"), {
  namedExports: { getMatchReport: async () => null, playerAverages: async () => new Map() },
});
mock.module(url("services/gc-maps.ts"), { namedExports: { getGcMaps: async () => [] } });

const historico = await import(url("app/api/historico/route.ts"));
const card = await import(url("app/api/mixes/[id]/card/route.tsx"));
const { readClient, withLinkedViewerReads } = await import(url("services/read-client.ts"));

const ctx = (id: string) => ({ params: Promise.resolve({ id }) }) as any;

test("/api/historico: visitante sem login recebe 401, sem cache compartilhado e sem CORS aberto", async () => {
  session = null;
  const r = await historico.GET(new Request("https://meumix.app/api/historico"));
  assert.equal(r.status, 401);
  assert.equal(r.headers.get("cache-control"), "private, no-store");
  assert.equal(r.headers.get("access-control-allow-origin"), null);
});

test("/api/historico: logado só consulta as ligas que pode ver", async () => {
  session = { id: "u1" };
  visible = [L1];
  filters.length = 0;
  const r = await historico.GET(new Request("https://meumix.app/api/historico"));
  assert.equal(r.status, 200);
  assert.ok(filters.includes("mix_matches.league_id in L1"), filters.join(" | "));
  assert.ok(!filters.some((f) => f.includes("L2")));
});

test("/api/historico: logado sem nenhuma liga recebe lista vazia sem consultar", async () => {
  session = { id: "u9" };
  visible = [];
  filters.length = 0;
  const r = await historico.GET(new Request("https://meumix.app/api/historico"));
  assert.deepEqual(await r.json(), { total: 0, mixes: [] });
  assert.ok(!filters.some((f) => f.startsWith("mix_matches")));
});

test("card: visitante sem login não recebe nada (nem chega a ler o mix)", async () => {
  session = null;
  getMixCalls.length = 0;
  const r = await card.GET(new Request("https://meumix.app/api/mixes/mix-jantinha/card"), ctx("mix-jantinha"));
  assert.equal(r.status, 404);
  assert.equal(getMixCalls.length, 0);
});

test("card: logado de outra liga não recebe nada, mesmo com o id certo do mix", async () => {
  session = { id: "u1" };
  visible = [L1];
  getMixCalls.length = 0;
  const r = await card.GET(new Request("https://meumix.app/api/mixes/mix-jantinha/card"), ctx("mix-jantinha"));
  assert.equal(r.status, 404);
  assert.equal(getMixCalls.length, 0);
});

test("card: membro da liga do mix passa da checagem (o mix é lido)", async () => {
  session = { id: "u1" };
  visible = [L1];
  getMixCalls.length = 0;
  await card.GET(new Request("https://meumix.app/api/mixes/mix-lanterna/card"), ctx("mix-lanterna"));
  assert.deepEqual(getMixCalls, ["mix-lanterna"]);
});

test("/confirmar: só dentro do link pessoal validado a leitura vai pelo servidor", async () => {
  assert.equal(((await readClient()) as any).kind, "usuario");
  assert.equal(((await withLinkedViewerReads(() => readClient())) as any).kind, "servidor");
  assert.equal(((await readClient()) as any).kind, "usuario", "fora dela volta ao cliente do usuário");
});
