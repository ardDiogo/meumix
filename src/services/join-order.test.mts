/**
 * Ordem da lista de inscritos = hora de CHEGADA no servidor (src/app/(app)/inscricoes/actions.ts →
 * joinMix). Quem clicou primeiro fica na frente mesmo que a gravação de outro termine antes.
 * Rodar com `npm run test:ordem-chegada`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { communityToday } from "../lib/mix-schedule.ts";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const DATE = communityToday(new Date());
const schedule = {
  id: "s1",
  recurrence_kind: "once",
  weekday: null,
  event_date: DATE,
  event_time: "23:59:00",
  registration_opens_at: "00:00:00",
  max_players: 10,
  active: true,
  created_by: "adm",
  created_at: "2026-01-01T00:00:00Z",
  community_id: null,
};

let registrations: Record<string, any>[] = [];
/** Quanto a gravação de cada jogador demora (simula o banco lento para um e rápido para outro). */
let insertDelay: Record<string, number> = {};
/** Quanto a leitura da sessão de cada jogador demora (antes de qualquer regra). */
let sessionDelay: Record<string, number> = {};

function from(table: string) {
  let row: Record<string, any> | null = null;
  const filters: ((r: any) => boolean)[] = [];
  const q: any = {
    select: () => q,
    insert: (r: Record<string, any>) => ((row = r), q),
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    order: () => q,
    maybeSingle: () => q,
    async then(res: (v: unknown) => void) {
      if (table === "mix_schedules") return res({ data: schedule, error: null });
      if (table !== "mix_registrations") return res({ data: null, error: null });
      if (row) {
        await sleep(insertDelay[row.user_id] ?? 0);
        // Sem `created_at` informado, o banco usaria a hora em que a gravação acontece.
        const saved = { id: `r-${row.user_id}`, created_at: new Date().toISOString(), ...row, reserve_only: false };
        registrations.push(saved);
        return res({ data: saved, error: null });
      }
      return res({ data: registrations.find((r) => filters.every((f) => f(r))) ?? null, error: null });
    },
  };
  return q;
}
const db = { from, rpc: async () => ({ data: null, error: null }) };
const noop = () => {};
const anoop = async () => {};

let callUser = "";
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => db } });
mock.module(url("services/auth.ts"), {
  namedExports: {
    getSession: async () => {
      const id = callUser;
      await sleep(sessionDelay[id] ?? 0);
      return { id };
    },
  },
});
mock.module(url("services/confirm-links.ts"), { namedExports: { confirmLinkUser: async () => null } });
mock.module(url("services/league.ts"), {
  namedExports: { canJoinScheduleLeague: async () => ({ ok: true }), canManageLeagueOf: async () => true },
});
let penalties = new Map<string, any>();
mock.module(url("services/penalties.ts"), { namedExports: { activePenalties: async () => penalties } });
mock.module(url("services/starters.ts"), { namedExports: { starterDelaySeconds: async () => 0 } });
mock.module(url("services/audit.ts"), { namedExports: { audit: anoop } });
mock.module(url("services/strikes.ts"), { namedExports: { addStrike: anoop, notifyStrike: anoop } });
mock.module(url("services/draft-review.ts"), { namedExports: { reconcileTeams: async () => null } });
mock.module(url("services/features.ts"), { namedExports: { getFeatures: async () => ({}) } });
mock.module(url("services/vote-gate.ts"), { namedExports: { pendingVoteIn: async () => null } });
mock.module(url("services/tiebreaker.ts"), { namedExports: { detectTiebreaker: async () => null } });
mock.module(url("services/notify.ts"), {
  namedExports: {
    notifyCaptains: anoop,
    notifyDraftReview: anoop,
    notifyRepick: anoop,
    notifyTiebreaker: anoop,
    notifyVoteCall: anoop,
  },
});
const toSchedule = (row: any) => ({
  id: row.id,
  recurrence: { kind: "once", date: row.event_date },
  eventTime: row.event_time.slice(0, 5),
  registrationOpensAt: row.registration_opens_at.slice(0, 5),
  maxPlayers: row.max_players,
  active: row.active,
  createdBy: row.created_by,
  createdAt: row.created_at,
});
mock.module(url("services/mix-events.ts"), { namedExports: { toSchedule, startDraftIfReady: anoop } });
mock.module("next/headers", { namedExports: { headers: async () => new Headers() } });
mock.module("next/server", { namedExports: { after: noop } });
mock.module("next/cache", {
  namedExports: { unstable_cache: (fn: any) => fn, revalidateTag: noop, revalidatePath: noop },
});

const { joinMix } = await import(url("app/(app)/inscricoes/actions.ts"));

/** Dispara a inscrição de `id` (a sessão é lida logo no começo da chamada). */
function join(id: string) {
  callUser = id;
  return joinMix("s1", DATE, "desktop", Date.now());
}
/** Lista na ordem usada pelo site e pelo banco (`order by created_at, id`). */
const list = () =>
  [...registrations]
    .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))
    .map((r) => r.user_id);

test("quem chegou primeiro fica na frente, mesmo gravando depois", async () => {
  registrations = [];
  insertDelay = { snk: 80, koder: 0 };
  sessionDelay = {};
  const a = join("snk"); // chega primeiro, mas a gravação demora
  await sleep(15);
  const b = join("koder"); // chega depois e grava rápido
  const [ra, rb] = await Promise.all([a, b]);
  assert.equal(ra.ok, true);
  assert.equal(rb.ok, true);
  // A gravação de koder terminou antes…
  assert.deepEqual(
    registrations.map((r) => r.user_id),
    ["koder", "snk"],
  );
  // …mas a lista segue a chegada.
  assert.deepEqual(list(), ["snk", "koder"]);
});

test("a hora gravada é a da chegada, antes até de ler a sessão", async () => {
  registrations = [];
  insertDelay = {};
  sessionDelay = { tm: 60, shacaw: 0 };
  const a = join("tm"); // chega primeiro, sessão lenta
  await sleep(15);
  const b = join("shacaw");
  await Promise.all([a, b]);
  assert.deepEqual(list(), ["tm", "shacaw"]);
  const tm = registrations.find((r) => r.user_id === "tm")!;
  const sh = registrations.find((r) => r.user_id === "shacaw")!;
  assert.ok(Date.parse(sh.created_at) - Date.parse(tm.created_at) >= 10, "diferença ≈ intervalo entre as chegadas");
});

test("sem atraso nenhum, a ordem continua a de chegada", async () => {
  registrations = [];
  insertDelay = {};
  sessionDelay = {};
  for (const id of ["p1", "p2", "p3"]) {
    await join(id);
    await sleep(2);
  }
  assert.deepEqual(list(), ["p1", "p2", "p3"]);
});

test("já inscrito não duplica nem muda a hora", async () => {
  const before = registrations.find((r) => r.user_id === "p1")!.created_at;
  const r = await join("p1");
  assert.equal(r.ok, true);
  assert.match(r.message, /já está inscrito/);
  assert.equal(registrations.filter((x) => x.user_id === "p1").length, 1);
  assert.equal(registrations.find((x) => x.user_id === "p1")!.created_at, before);
});

test("atraso silencioso: sem aviso, a inscrição só demora e entra atrás de quem clicou junto", async () => {
  // Abertura neste minuto (horário de Brasília); o atraso termina ~1,2 s depois de agora.
  const now = Date.now();
  const local = new Date(now - 3 * 3_600_000);
  const hhmm = local.toISOString().slice(11, 16);
  const opensAt = Date.parse(`${DATE}T${hhmm}:00-03:00`);
  const delay = Math.ceil((now - opensAt) / 1000) + 1;
  const saved = schedule.registration_opens_at;
  schedule.registration_opens_at = `${hhmm}:00`;
  registrations = [];
  insertDelay = {};
  sessionDelay = {};
  penalties = new Map([["calado", { id: "p", userId: "calado", delaySeconds: delay, silent: true, reason: "x" }]]);
  try {
    const t0 = Date.now();
    const a = join("calado");
    await sleep(20);
    const b = join("normal");
    const [ra, rb] = await Promise.all([a, b]);
    const took = Date.now() - t0;
    assert.equal(ra.ok, true, ra.message);
    assert.equal(ra.message, "Inscrição confirmada!", "nenhuma menção à punição");
    assert.equal(rb.ok, true);
    assert.ok(took >= opensAt + delay * 1000 - t0 - 50, `segurou até a liberação (${took} ms)`);
    assert.deepEqual(list(), ["normal", "calado"], "entra atrás de quem chegou depois dele");
    const c = registrations.find((r) => r.user_id === "calado")!;
    assert.equal(Date.parse(c.created_at), opensAt + delay * 1000, "hora = liberação silenciosa");

    // Depois da liberação, entra na hora, sem esperar.
    registrations = [];
    const t1 = Date.now();
    await join("calado");
    assert.ok(Date.now() - t1 < 500);
  } finally {
    schedule.registration_opens_at = saved;
    penalties = new Map();
  }
});

test("atraso comum (visível) continua recusando com a mensagem de punição", async () => {
  registrations = [];
  penalties = new Map([["visto", { id: "p", userId: "visto", delaySeconds: 3600 * 30, silent: false, reason: "x" }]]);
  try {
    const r = await join("visto");
    assert.equal(r.ok, false);
    assert.match(r.message, /punição ativa/);
    assert.equal(registrations.length, 0);
  } finally {
    penalties = new Map();
  }
});
