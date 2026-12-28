/**
 * Suspensão manual (super admin, src/app/(app)/admin/actions.ts → createManualSuspension):
 * suspende 1 ou 2 mixes na liga, passa para reserva as inscrições abertas da liga e só o
 * super admin consegue encerrar (endSuspension recusa admins de liga quando não há faltas).
 * Rodar com `npm run test:suspensao-manual`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

let T: Record<string, Record<string, any>[]> = {};
let nextId = 100;
function from(table: string) {
  const filters: ((r: any) => boolean)[] = [];
  let op: "select" | "update" | "delete" | "insert" = "select";
  let patch: Record<string, unknown> = {};
  let single = false;
  let head = false;
  let order: [string, boolean] | null = null;
  let limit = Infinity;
  const q: any = {
    select: (_c?: string, o?: { head?: boolean }) => ((head = !!o?.head), q),
    insert: (p: Record<string, unknown>) => ((op = "insert"), (patch = p), q),
    update: (p: Record<string, unknown>) => ((op = "update"), (patch = p), q),
    delete: () => ((op = "delete"), q),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), q),
    gt: (c: string, v: any) => (filters.push((r) => r[c] > v), q),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
    in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q),
    order: (c: string, o?: { ascending?: boolean }) => ((order = [c, o?.ascending !== false]), q),
    limit: (n: number) => ((limit = n), q),
    maybeSingle: () => ((single = true), q),
    single: () => ((single = true), q),
    then(res: (v: unknown) => void) {
      const rows = (T[table] ??= []);
      if (op === "insert") {
        const row = { id: nextId++, ended_at: null, created_at: "2026-12-28T12:00:00Z", ...patch };
        rows.push(row);
        return res({ data: row, error: null });
      }
      let hit = rows.filter((r) => filters.every((f) => f(r)));
      if (order) {
        const [c, asc] = order;
        hit = [...hit].sort((a, b) => (a[c] < b[c] ? -1 : a[c] > b[c] ? 1 : 0) * (asc ? 1 : -1));
      }
      hit = hit.slice(0, limit);
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      if (op === "delete") T[table] = rows.filter((r) => !hit.includes(r));
      res({ data: head ? null : single ? (hit[0] ?? null) : hit, count: hit.length, error: null });
    },
  };
  return q;
}
const db = {
  from,
  auth: { admin: {} },
  rpc: async (fn: string, args: any) => {
    if (fn === "league_of_schedule") return { data: args.p_schedule.startsWith("L1") ? "L1" : "L2", error: null };
    if (fn === "active_suspensions")
      return {
        data: (T.mix_suspensions ?? [])
          .filter((s) => !s.ended_at && (!args.p_users || args.p_users.includes(s.user_id)))
          .map((s) => ({ ...s, served: 0 })),
        error: null,
      };
    return { data: null, error: null };
  },
};
// As ligas vêm do cache compartilhado (unstable_cache simulado abaixo lê direto do banco falso).
process.env.NEXT_RUNTIME = "nodejs";
let session: any = { id: "boss", isSuperAdmin: true };
const audits: any[] = [];
const pushes: any[] = [];
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => db } });
mock.module(url("services/auth.ts"), { namedExports: { getSession: async () => session } });
mock.module(url("services/audit.ts"), { namedExports: { audit: async (a: any) => audits.push(a) } });
mock.module(url("services/push.ts"), {
  namedExports: {
    sendPush: async (t: any, m: any) => (pushes.push({ t, m }), 1),
    pushConfigured: () => false,
    vapidPublicKey: () => null,
  },
});
mock.module("next/cache", {
  namedExports: { unstable_cache: (fn: any) => fn, revalidateTag: () => {}, revalidatePath: () => {} },
});

const { createManualSuspension, endSuspension } = await import(url("app/(app)/admin/actions.ts"));
const { communityToday } = await import(url("lib/mix-schedule.ts"));

const form = (o: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) f.set(k, v);
  return f;
};
const ok = { user_id: "u1", league_id: "L1", mixes: "2", reason: "comportamento" };
const FUTURE = "2099-01-05";
const reset = () => {
  T = {
    communities: [
      { id: "L1", slug: "lanterna", name: "Lanterna", weekday: 1, sort_order: 1 },
      { id: "L2", slug: "jantinha", name: "Jantinha", weekday: 2, sort_order: 2 },
    ],
    league_members: [
      { league_id: "L1", user_id: "u1", role: "player", active: true },
      { league_id: "L1", user_id: "adm", role: "admin", active: true },
      { league_id: "L2", user_id: "u1", role: "player", active: true },
    ],
    mix_suspensions: [],
    mix_strikes: [],
    mix_matches: [{ id: "m0", league_id: "L1", schedule_id: "L1-s", event_date: "2026-12-21" }],
    mix_registrations: [
      { id: 1, user_id: "u1", schedule_id: "L1-s", event_date: FUTURE, reserve_only: false },
      { id: 2, user_id: "u1", schedule_id: "L2-s", event_date: FUTURE, reserve_only: false },
    ],
  };
  audits.length = 0;
  pushes.length = 0;
  session = { id: "boss", isSuperAdmin: true };
};

test("só o super admin suspende", async () => {
  reset();
  session = { id: "adm", isSuperAdmin: false };
  const r = await createManualSuspension({ status: "idle" }, form(ok));
  assert.equal(r.status, "error");
  assert.equal(T.mix_suspensions!.length, 0);
});

test("valida 1 ou 2 mixes, motivo e membro da liga", async () => {
  reset();
  for (const bad of [{ mixes: "3" }, { mixes: "0" }, { reason: "" }, { user_id: "x" }, { league_id: "" }]) {
    const r = await createManualSuspension({ status: "idle" }, form({ ...ok, ...bad }));
    assert.equal(r.status, "error", JSON.stringify(bad));
  }
  assert.equal(T.mix_suspensions!.length, 0);
});

test("suspende: 2 mixes na liga, inscrição aberta da liga vira reserva, avisa e audita", async () => {
  reset();
  const r = await createManualSuspension({ status: "idle" }, form(ok));
  assert.equal(r.status, "saved");
  const s = T.mix_suspensions![0]!;
  assert.equal(s.user_id, "u1");
  assert.equal(s.league_id, "L1");
  assert.equal(s.mixes, 2);
  const y = new Date(`${communityToday(new Date())}T00:00:00Z`);
  y.setUTCDate(y.getUTCDate() - 1);
  assert.equal(s.from_date, y.toISOString().slice(0, 10), "conta a partir de hoje (o mix de hoje ainda conta)");
  assert.equal(T.mix_registrations!.find((x) => x.id === 1)!.reserve_only, true);
  assert.equal(T.mix_registrations!.find((x) => x.id === 2)!.reserve_only, false, "outra liga não muda");
  assert.equal(audits[0].action, "admin.suspension_manual");
  assert.deepEqual(pushes[0].t.userIds, ["u1"]);
});

test("1 mix; mix de hoje já jogado não conta", async () => {
  reset();
  const today = communityToday(new Date());
  T.mix_matches!.push({ id: "m1", league_id: "L1", schedule_id: "L1-s", event_date: today });
  const r = await createManualSuspension({ status: "idle" }, form({ ...ok, mixes: "1" }));
  assert.equal(r.status, "saved");
  assert.equal(T.mix_suspensions![0]!.mixes, 1);
  assert.equal(T.mix_suspensions![0]!.from_date, today);
});

test("já suspenso na liga: recusa", async () => {
  reset();
  await createManualSuspension({ status: "idle" }, form(ok));
  const r = await createManualSuspension({ status: "idle" }, form(ok));
  assert.equal(r.status, "error");
  assert.equal(T.mix_suspensions!.length, 1);
});

test("admin da liga não encerra suspensão manual; super admin encerra", async () => {
  reset();
  await createManualSuspension({ status: "idle" }, form(ok));
  const id = T.mix_suspensions![0]!.id;
  session = { id: "adm", isSuperAdmin: false };
  const r = await endSuspension(id);
  assert.equal(r.ok, false);
  assert.equal(T.mix_suspensions![0]!.ended_at, null, "nada mudou");
  session = { id: "boss", isSuperAdmin: true };
  const r2 = await endSuspension(id);
  assert.equal(r2.ok, true);
  assert.ok(T.mix_suspensions![0]!.ended_at);
  assert.equal(T.mix_registrations!.find((x) => x.id === 1)!.reserve_only, false, "volta à ordem normal");
});

test("suspensão por faltas: admin da liga continua podendo encerrar", async () => {
  reset();
  T.mix_suspensions!.push({ id: 9, user_id: "u1", league_id: "L1", from_date: "2026-12-21", mixes: 2, ended_at: null });
  T.mix_strikes!.push({ id: 1, user_id: "u1", league_id: "L1", points: 2, suspension_id: 9 });
  session = { id: "adm", isSuperAdmin: false };
  const r = await endSuspension(9);
  assert.equal(r.ok, true, r.message);
});
