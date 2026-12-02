/**
 * Cache entre requisições (src/lib/shared-cache.ts): o histórico, o ELO e os perfis de
 * uma liga são lidos do banco uma vez e reaproveitados; cada liga tem o seu; gravar algo
 * (revalidatePath das ações) apaga o cache na hora; MEUMIX_SHARED_CACHE=0 volta ao
 * caminho antigo. Rodar com `npm run test:cache-dados`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

// Banco falso: registra cada consulta com quem leu (servidor ou usuário).
const log: string[] = [];
const TABLES: Record<string, Record<string, unknown>[]> = {
  mix_matches: [
    {
      id: "m1",
      league_id: "L1",
      event_date: "2026-11-24",
      maps: [],
      finalized_at: "x",
      schedule_id: null,
      team_a_name: null,
      team_b_name: null,
    },
    {
      id: "m2",
      league_id: "L2",
      event_date: "2026-11-25",
      maps: [],
      finalized_at: "x",
      schedule_id: null,
      team_a_name: null,
      team_b_name: null,
    },
    {
      id: "m3",
      league_id: "L1",
      event_date: "2026-11-20",
      maps: [],
      finalized_at: "x",
      schedule_id: null,
      team_a_name: null,
      team_b_name: null,
    },
  ],
  player_match_records: [
    {
      match_id: "m1",
      user_id: "u1",
      player_name: "a",
      team: "A",
      kills: 1,
      deaths: 1,
      assists: 0,
      first_kills: 0,
      adr: null,
      kast: null,
      is_mvp: false,
      wins: 1,
      losses: 0,
    },
    {
      match_id: "m2",
      user_id: "u1",
      player_name: "a",
      team: "A",
      kills: 2,
      deaths: 1,
      assists: 0,
      first_kills: 0,
      adr: null,
      kast: null,
      is_mvp: false,
      wins: 0,
      losses: 1,
    },
    {
      match_id: "m3",
      user_id: "u2",
      player_name: "b",
      team: "B",
      kills: 3,
      deaths: 1,
      assists: 0,
      first_kills: 0,
      adr: null,
      kast: null,
      is_mvp: false,
      wins: 1,
      losses: 0,
    },
  ],
  profiles: [
    { id: "u1", display_name: "a", created_at: "x", avatar_url: null, steam_id: null, steam_url: null },
    { id: "u2", display_name: "b", created_at: "x", avatar_url: null, steam_id: null, steam_url: null },
  ],
  league_members: [
    { league_id: "L1", user_id: "u1", elo: 100, active: true },
    { league_id: "L1", user_id: "u2", elo: 150, active: false },
    { league_id: "L2", user_id: "u1", elo: 200, active: true },
  ],
  league_elo_history: [
    { league_id: "L1", user_id: "u1", match_id: "m1", event_date: "2026-11-24", elo_before: 90, elo_after: 100 },
    { league_id: "L2", user_id: "u1", match_id: "m2", event_date: "2026-11-25", elo_before: 210, elo_after: 200 },
  ],
};
function fakeDb(who: string) {
  return {
    from(table: string) {
      const filters: [string, string, unknown][] = [];
      let range: [number, number] | null = null;
      const q: any = {
        select: () => q,
        order: () => q,
        limit: () => q,
        range: (a: number, b: number) => ((range = [a, b]), q),
        range: (a: number, b: number) => ((range = [a, b]), q),
        eq: (c: string, v: unknown) => (filters.push(["eq", c, v]), q),
        in: (c: string, v: unknown[]) => (filters.push(["in", c, v]), q),
        maybeSingle: () => q,
        then(res: (v: unknown) => void) {
          log.push(
            `${who} ${table}${filters
              .filter((f) => f[0] === "eq")
              .map((f) => ` ${f[1]}=${f[2]}`)
              .join("")}`,
          );
          let rows = TABLES[table] ?? [];
          for (const [op, c, v] of filters)
            rows = rows.filter((r) => (op === "eq" ? r[c] === v : (v as unknown[]).includes(r[c])));
          if (range) rows = rows.slice(range[0], range[1] + 1);
          res({ data: rows, error: null });
        },
      };
      return q;
    },
  };
}

// next/cache falso: guarda pelo nome + argumentos, apaga por tag (como o Next).
const store = new Map<string, { value: unknown; tags: string[] }>();
const nextCache = {
  unstable_cache:
    (fn: (...a: unknown[]) => Promise<unknown>, keyParts: string[], opts: { tags: string[] }) =>
    async (...args: unknown[]) => {
      const key = `${keyParts.join("|")}:${JSON.stringify(args)}`;
      const hit = store.get(key);
      if (hit) return JSON.parse(JSON.stringify(hit.value));
      const value = await fn(...args);
      store.set(key, { value: JSON.parse(JSON.stringify(value)), tags: opts.tags });
      return value;
    },
  revalidateTag: (tag: string) => {
    for (const [k, v] of store) if (v.tags.includes(tag)) store.delete(k);
  },
  revalidatePath: () => {},
};
mock.module("next/cache", { namedExports: nextCache });

let currentScope: unknown = null;
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => fakeDb("servidor") } });
mock.module(url("lib/supabase/server.ts"), {
  namedExports: { createSupabaseServerClient: async () => fakeDb("usuario") },
});
mock.module(url("services/league.ts"), { namedExports: { leagueScope: async () => currentScope } });
mock.module(url("services/auth.ts"), { namedExports: { getSession: async () => null } });

process.env.NEXT_RUNTIME = "nodejs";
const { supabaseDataSource: ds } = await import(url("services/supabase/supabase-data-source.ts"));
const { invalidateData, revalidatePath } = await import(url("lib/shared-cache.ts"));
const L1 = { id: "L1", slug: "a", name: "A", weekday: null };
const L2 = { id: "L2", slug: "b", name: "B", weekday: null };
const count = (line: string) => log.filter((l) => l === line).length;
const reset = () => {
  log.length = 0;
  store.clear();
};

test("o histórico da liga vem do banco uma vez e depois do cache (várias pessoas, várias páginas)", async () => {
  reset();
  currentScope = L1;
  for (let i = 0; i < 5; i++)
    assert.deepEqual(
      (await ds.listMixes()).map((m: any) => m.id),
      ["m1", "m3"],
    );
  assert.equal(count("servidor mix_matches league_id=L1"), 1);
  assert.equal(count("servidor profiles"), 1, "nomes também vêm do cache");
  assert.ok(!log.some((l) => l.startsWith("usuario mix_matches")), "não leu pelo caminho antigo");
});

test("cada liga tem o seu cache: nada de uma aparece na outra", async () => {
  reset();
  currentScope = L1;
  assert.deepEqual(
    (await ds.listMixes()).map((m: any) => m.id),
    ["m1", "m3"],
  );
  assert.deepEqual([...(await ds.getElos()).entries()], [["u1", 100]], "quem saiu da liga (u2) não aparece");
  currentScope = L2;
  assert.deepEqual(
    (await ds.listMixes()).map((m: any) => m.id),
    ["m2"],
  );
  assert.deepEqual([...(await ds.getElos()).entries()], [["u1", 200]]);
  const h = await ds.getEloHistory("u1");
  assert.deepEqual(
    h.map((e: any) => [e.mixId, e.communityId, e.result]),
    [["m2", "L2", "loss"]],
  );
});

test("filtro por jogador: só os mixes da liga em que ele jogou (igual ao caminho antigo)", async () => {
  reset();
  currentScope = L1;
  assert.deepEqual(
    (await ds.listMixes({ playerId: "u2" })).map((m: any) => m.id),
    ["m3"],
  );
  assert.deepEqual(
    (await ds.listMixes({ playerId: "u1" })).map((m: any) => m.id),
    ["m1"],
  );
  assert.equal(count("servidor mix_matches league_id=L1"), 1, "o filtro usa o mesmo cache");
});

test("gravar algo (revalidatePath das ações) apaga o cache: a próxima leitura vê o dado novo", async () => {
  reset();
  currentScope = L1;
  assert.equal((await ds.listMixes()).length, 2);
  TABLES.mix_matches!.push({ ...TABLES.mix_matches![0]!, id: "m4", event_date: "2026-12-01" });
  assert.equal((await ds.listMixes()).length, 2, "ainda do cache");
  revalidatePath("/", "layout");
  assert.equal((await ds.listMixes()).length, 3, "dado novo depois de gravar");
  TABLES.league_members![0]!.elo = 111;
  invalidateData();
  assert.deepEqual([...(await ds.getElos()).entries()], [["u1", 111]]);
});

test("aba Geral e mix pelo id não usam o cache (continuam com o cliente do usuário)", async () => {
  reset();
  currentScope = "all";
  await ds.listMixes();
  assert.ok(log.includes("usuario mix_matches"));
  assert.ok(!log.some((l) => l.startsWith("servidor mix_matches")));
});

test("MEUMIX_SHARED_CACHE=0: tudo volta ao caminho antigo", async () => {
  reset();
  process.env.MEUMIX_SHARED_CACHE = "0";
  try {
    currentScope = L1;
    assert.equal((await ds.listMixes()).length, 3);
    assert.ok(log.includes("usuario mix_matches league_id=L1"));
    assert.ok(!log.some((l) => l.startsWith("servidor")));
  } finally {
    delete process.env.MEUMIX_SHARED_CACHE;
  }
});

test("vários processos: apagar aqui avisa os outros (e só eles), com a senha", async () => {
  const { peerUrls } = await import(url("lib/shared-cache.ts"));
  assert.deepEqual(peerUrls({ PORT: "3000", MEUMIX_PORTS: "3000, 3001,abc" }), [
    "http://127.0.0.1:3001/api/interno/cache",
  ]);
  assert.deepEqual(peerUrls({ PORT: "3000" }), [], "um processo só: ninguém para avisar");

  const calls: { url: string; auth: string | null }[] = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (async (u: string, init: RequestInit) => {
    calls.push({ url: u, auth: new Headers(init.headers).get("authorization") });
    return new Response("{}");
  }) as typeof fetch;
  Object.assign(process.env, { PORT: "3001", MEUMIX_PORTS: "3000,3001", CRON_SECRET: "s3gredo" });
  try {
    invalidateData();
    assert.deepEqual(calls, [{ url: "http://127.0.0.1:3000/api/interno/cache", auth: "Bearer s3gredo" }]);
    calls.length = 0;
    invalidateData({ propagate: false });
    assert.equal(calls.length, 0, "pedido vindo de outro processo não volta (sem eco)");
  } finally {
    globalThis.fetch = realFetch;
    for (const k of ["PORT", "MEUMIX_PORTS", "CRON_SECRET"]) delete process.env[k];
  }
});

test("rota interna só aceita chamada direta da própria máquina", async () => {
  const { isLoopbackForwardedFor } = await import(url("lib/loopback.ts"));
  assert.equal(isLoopbackForwardedFor("127.0.0.1"), true);
  assert.equal(isLoopbackForwardedFor("::ffff:127.0.0.1"), true);
  assert.equal(isLoopbackForwardedFor("189.1.2.3"), false, "pelo Caddy: IP de quem acessou");
  assert.equal(isLoopbackForwardedFor("127.0.0.1, 189.1.2.3"), false);
  assert.equal(isLoopbackForwardedFor(null), false);
});
