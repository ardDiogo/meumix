/**
 * Excluir falta (super admin, src/app/(app)/admin/actions.ts → deleteStrike): a falta some;
 * se fazia parte de uma suspensão e, sem ela, as outras somam menos de 2, a suspensão é
 * encerrada, as inscrições voltam à ordem normal e as outras faltas voltam a contar.
 * Rodar com `npm run test:excluir-falta`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

let T: Record<string, Record<string, any>[]> = {};
function from(table: string) {
  const filters: ((r: any) => boolean)[] = [];
  let op: "select" | "update" | "delete" = "select";
  let patch: Record<string, unknown> = {};
  let single = false;
  const q: any = {
    select: () => q,
    update: (p: Record<string, unknown>) => ((op = "update"), (patch = p), q),
    delete: () => ((op = "delete"), q),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    neq: (c: string, v: unknown) => (filters.push((r) => r[c] !== v), q),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
    in: (c: string, v: unknown[]) => (filters.push((r) => v.includes(r[c])), q),
    maybeSingle: () => ((single = true), q),
    then(res: (v: unknown) => void) {
      const rows = (T[table] ??= []);
      const hit = rows.filter((r) => filters.every((f) => f(r)));
      if (op === "update") hit.forEach((r) => Object.assign(r, patch));
      if (op === "delete") T[table] = rows.filter((r) => !hit.includes(r));
      res({ data: single ? (hit[0] ?? null) : hit, error: null });
    },
  };
  return q;
}
const db = {
  from,
  rpc: async (fn: string, args: any) =>
    fn === "league_of_schedule"
      ? { data: args.p_schedule.startsWith("L1") ? "L1" : "L2", error: null }
      : { data: null, error: null },
};
let session: any = { id: "boss", isSuperAdmin: true };
const audits: any[] = [];
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => db } });
mock.module(url("services/auth.ts"), { namedExports: { getSession: async () => session } });
mock.module(url("services/audit.ts"), { namedExports: { audit: async (a: any) => audits.push(a) } });
mock.module("next/cache", {
  namedExports: { unstable_cache: (fn: any) => fn, revalidateTag: () => {}, revalidatePath: () => {} },
});

const { deleteStrike } = await import(url("app/(app)/admin/actions.ts"));

const strike = (id: number, points: number, suspension_id: number | null, extra = {}) => ({
  id,
  user_id: "u1",
  league_id: "L1",
  event_date: "2026-12-04",
  kind: points === 2 ? "no_show" : "late_leave",
  points,
  suspension_id,
  pardoned_at: null,
  ...extra,
});
const reset = (strikes: any[]) => {
  T = {
    mix_strikes: strikes,
    mix_suspensions: [{ id: 9, user_id: "u1", league_id: "L1", ended_at: null }],
    mix_registrations: [
      { id: 1, user_id: "u1", schedule_id: "L1-s", reserve_only: true },
      { id: 2, user_id: "u1", schedule_id: "L2-s", reserve_only: true },
    ],
  };
  audits.length = 0;
};

test("só o super admin exclui", async () => {
  reset([strike(1, 1, null)]);
  session = { id: "adm", isSuperAdmin: false };
  const r = await deleteStrike(1);
  assert.equal(r.ok, false);
  assert.equal(T.mix_strikes!.length, 1, "nada mudou");
  session = null;
  assert.equal((await deleteStrike(1)).ok, false);
  session = { id: "boss", isSuperAdmin: true };
});

test("falta solta: some e nada mais muda", async () => {
  reset([strike(1, 1, null), strike(2, 1, null, { user_id: "u2" })]);
  const r = await deleteStrike(1);
  assert.equal(r.ok, true);
  assert.deepEqual(
    T.mix_strikes!.map((s) => s.id),
    [2],
  );
  assert.equal(T.mix_suspensions![0]!.ended_at, null, "suspensão intocada");
  assert.equal(audits[0].action, "admin.strike_delete");
});

test("não compareceu (2 faltas) que virou suspensão: exclui e encerra a suspensão", async () => {
  reset([strike(1, 2, 9)]);
  const r = await deleteStrike(1);
  assert.equal(r.ok, true);
  assert.match(r.message, /suspensão encerrada/);
  assert.equal(T.mix_strikes!.length, 0);
  assert.ok(T.mix_suspensions![0]!.ended_at, "suspensão encerrada");
  assert.equal(T.mix_suspensions![0]!.ended_by, "boss");
  assert.equal(T.mix_registrations!.find((r) => r.id === 1)!.reserve_only, false, "inscrição da liga volta ao normal");
  assert.equal(T.mix_registrations!.find((r) => r.id === 2)!.reserve_only, true, "outra liga não muda");
});

test("duas saídas tardias (1+1): exclui uma, encerra a suspensão e a outra volta a contar", async () => {
  reset([strike(1, 1, 9), strike(2, 1, 9)]);
  await deleteStrike(1);
  assert.ok(T.mix_suspensions![0]!.ended_at);
  assert.equal(T.mix_strikes!.find((s) => s.id === 2)!.suspension_id, null);
});

test("sem a falta excluída ainda há 2: a suspensão continua", async () => {
  reset([strike(1, 1, 9), strike(2, 2, 9)]);
  const r = await deleteStrike(1);
  assert.equal(r.message, "Falta excluída.");
  assert.equal(T.mix_suspensions![0]!.ended_at, null);
  assert.equal(T.mix_strikes!.find((s) => s.id === 2)!.suspension_id, 9);
  assert.equal(T.mix_registrations!.find((r) => r.id === 1)!.reserve_only, true);
});

test("falta inexistente", async () => {
  reset([]);
  assert.equal((await deleteStrike(123)).ok, false);
});
