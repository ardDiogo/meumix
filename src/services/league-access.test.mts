/**
 * Acesso às ligas (regressão): só o super admin vê todas; admins da plataforma e das ligas
 * só veem as ligas em que são membros. Rodar com `npm run test:acesso-ligas`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

let session: any = null;
let memberOf: string[] = [];
const rows = [
  { id: "L1", slug: "lanterna", name: "Mix da Lanterna", weekday: 1, sort_order: 1 },
  { id: "L2", slug: "jantinha", name: "Mix do Jantinha", weekday: 2, sort_order: 2 },
];

mock.module(url("services/cached-reads.ts"), {
  namedExports: {
    cachedLeagues: async () => ({ membersTable: true, rows }),
    cachedMemberLeagueIds: async () => memberOf,
  },
});
mock.module(url("services/auth.ts"), { namedExports: { getSession: async () => session } });
mock.module(url("lib/supabase/server.ts"), { namedExports: { createSupabaseServerClient: async () => null } });
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => null } });
mock.module(url("services/league-today.ts"), { namedExports: { leagueIdsWithMixToday: async () => new Set() } });
mock.module("next/headers", { namedExports: { cookies: async () => ({ get: () => undefined }) } });

const { visibleLeagues } = await import(url("services/league.ts"));
const user = (over: any) => ({
  id: "u1",
  email: "x@y",
  displayName: "X",
  role: "user",
  isSuperAdmin: false,
  communityRole: null,
  ...over,
});
const slugs = async () => (await visibleLeagues()).map((l: any) => l.slug);

test("super admin vê todas as ligas, mesmo sem ser membro", async () => {
  session = user({ isSuperAdmin: true, role: "admin" });
  memberOf = [];
  assert.deepEqual(await slugs(), ["lanterna", "jantinha"]);
});

test("admin da plataforma só vê as ligas em que é membro", async () => {
  session = user({ role: "admin" });
  memberOf = ["L1"];
  assert.deepEqual(await slugs(), ["lanterna"]);
});

test("admin de liga e jogador só veem as ligas em que são membros", async () => {
  session = user({ communityRole: "admin" });
  memberOf = ["L2"];
  assert.deepEqual(await slugs(), ["jantinha"]);
  session = user({});
  memberOf = [];
  assert.deepEqual(await slugs(), []);
});

const { canManageMixes } = await import(url("lib/auth/permissions.ts"));

test("admin de uma liga administra só ela; super admin, todas", () => {
  // communityRole = papel na liga do seletor (a liga do mix).
  assert.equal(canManageMixes(user({ communityRole: "admin" })), true);
  assert.equal(canManageMixes(user({ communityRole: "player" })), false);
  assert.equal(canManageMixes(user({ role: "admin", communityRole: "player" })), false);
  assert.equal(canManageMixes(user({ isSuperAdmin: true, communityRole: "player" })), true);
  assert.equal(canManageMixes(user({ isSuperAdmin: true, communityRole: null })), true);
  assert.equal(canManageMixes(null), false);
});
