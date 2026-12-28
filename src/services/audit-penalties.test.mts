/**
 * Log de auditoria: os atrasos de inscrição (aplicar, remover e a inscrição segurada pelo
 * atraso silencioso) só aparecem para o super admin. Rodar com `npm run test:log-atrasos`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

const LOG = [
  { id: 4, action: "registration.join", outcome: "penalty", detail: { silent: true, held_ms: 5000 } },
  { id: 3, action: "admin.penalty_create", outcome: "success", detail: { silent: true, delay: 5 } },
  { id: 2, action: "admin.penalty_deactivate", outcome: "success", detail: {} },
  { id: 1, action: "registration.join", outcome: "success", detail: { via: "session" } },
].map((r) => ({ actor_id: null, event_date: null, created_at: "2026-12-28T12:00:00Z", ...r }));

const ors: string[] = [];
function from(table: string) {
  const q: any = {
    select: () => q,
    order: () => q,
    range: () => q,
    like: () => q,
    eq: () => q,
    neq: () => q,
    not: () => q,
    or: (f: string) => (ors.push(f), q),
    gte: () => q,
    then: (res: (v: unknown) => void) => res({ data: table === "audit_log" ? LOG : [], error: null }),
  };
  return q;
}
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => ({ from }) } });

const { listAuditLog } = await import(url("services/audit-log.ts"));
const ids = async (o: any) => (await listAuditLog(o))!.rows.map((r: any) => r.id);

test("admin da plataforma não vê atrasos (nem o silencioso)", async () => {
  assert.deepEqual(await ids({}), [1]);
});

test("super admin vê tudo", async () => {
  assert.deepEqual(await ids({ showPenalties: true }), [4, 3, 2, 1]);
});

test("admin de liga: logs só das ligas dele (pelo mix ou pela liga no detalhe)", async () => {
  ors.length = 0;
  await listAuditLog({ leagueScope: { ids: ["L1"], slugs: ["principal"], scheduleIds: ["s1", "s2"] } });
  assert.deepEqual(ors, ["schedule_id.in.(s1,s2),detail->>liga.in.(principal),detail->>league_id.in.(L1)"]);
  // Sem liga nenhuma: nada.
  const r = await listAuditLog({ leagueScope: { ids: [], slugs: [], scheduleIds: [] } });
  assert.deepEqual(r!.rows, []);
});
