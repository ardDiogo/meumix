/**
 * Limite de requisições (P-03) no servidor: falha aberta sem a migração ou com erro,
 * mensagem e registro no log quando passa do limite. Rodar com `npm run test:limites`.
 */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

let reply: { data: unknown; error: unknown } = { data: true, error: null };
const calls: { key: string; limit: number; window: number }[] = [];
const audits: unknown[] = [];
mock.module(url("lib/supabase/admin.ts"), {
  namedExports: {
    createSupabaseAdminClient: () => ({
      rpc: async (_fn: string, a: { p_key: string; p_limit: number; p_window_seconds: number }) => {
        calls.push({ key: a.p_key, limit: a.p_limit, window: a.p_window_seconds });
        return typeof reply === "function" ? (reply as (k: string) => typeof reply)(a.p_key) : reply;
      },
    }),
  },
});
mock.module(url("services/audit.ts"), { namedExports: { audit: async (e: unknown) => void audits.push(e) } });

const { checkRateLimit, waitText } = await import(url("services/rate-limit.ts"));

test("dentro do limite: segue, contando por usuário e por janela", async () => {
  calls.length = 0;
  reply = { data: true, error: null };
  assert.equal(await checkRateLimit("csrep_ai", "u1"), null);
  assert.deepEqual(calls, [
    { key: "csrep_ai:3600:u1", limit: 5, window: 3600 },
    { key: "csrep_ai:86400:u1", limit: 20, window: 86400 },
  ]);
});

test("sem a migração ou com erro no banco: não limita (falha aberta)", async () => {
  reply = { data: null, error: { code: "PGRST202", message: "function not found" } };
  assert.equal(await checkRateLimit("csrep_ai", "u1"), null);
  assert.equal(await checkRateLimit("clip_add", "u1"), null);
});

test("passou do limite: mensagem e registro no log", async () => {
  audits.length = 0;
  reply = { data: false, error: null };
  const msg = await checkRateLimit("gc_ocr", "admin1");
  assert.match(
    msg!,
    /^Muitas tentativas\. Tente de novo em \d+ minutos?\.$|^Muitas tentativas\. Tente de novo em 1 hora\.$/,
  );
  assert.equal(audits.length, 1);
  assert.deepEqual((audits[0] as { action: string; outcome: string; actorId: string }).action, "security.rate_limited");
  assert.equal((audits[0] as { outcome: string }).outcome, "denied");
});

test("limite do dia: mensagem 'amanhã'", async () => {
  reply = ((key: string) => ({ data: !key.includes(":86400:"), error: null })) as unknown as typeof reply;
  assert.equal(await checkRateLimit("csrep_ai", "u1"), "Muitas tentativas. Tente de novo amanhã.");
});

test("texto da espera", () => {
  assert.equal(waitText(3600, new Date("2026-12-01T10:00:00Z")), "1 hora");
  assert.equal(waitText(3600, new Date("2026-12-01T10:40:00Z")), "20 minutos");
  assert.equal(waitText(3600, new Date("2026-12-01T10:59:30Z")), "1 minuto");
  assert.equal(waitText(86400), "amanhã");
});
