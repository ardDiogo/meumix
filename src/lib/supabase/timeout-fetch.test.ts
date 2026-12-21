/** Testes do tempo limite das chamadas ao Supabase: `npm run test:tempo-limite`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fetchWithTimeout, READ_TIMEOUT_MS, requestMethod, timeoutFor, WRITE_TIMEOUT_MS } from "./timeout-fetch";

describe("tempo limite por método", () => {
  it("leituras desistem antes; gravações e funções têm mais folga", () => {
    assert.equal(timeoutFor("GET"), READ_TIMEOUT_MS);
    assert.equal(timeoutFor("HEAD"), READ_TIMEOUT_MS);
    for (const m of ["POST", "PATCH", "DELETE", "PUT"]) assert.equal(timeoutFor(m), WRITE_TIMEOUT_MS);
    assert.ok(READ_TIMEOUT_MS < WRITE_TIMEOUT_MS);
  });
  it("lê o método do init, do Request ou assume GET", () => {
    assert.equal(requestMethod("https://x.test/rest/v1/t"), "GET");
    assert.equal(requestMethod("https://x.test/rest/v1/t", { method: "post" }), "POST");
    assert.equal(requestMethod(new Request("https://x.test/rpc/f", { method: "PATCH" })), "PATCH");
  });
});

describe("fetchWithTimeout", () => {
  it("passa adiante a resposta e o que veio no init", async () => {
    let seen: RequestInit | undefined;
    const f = fetchWithTimeout(async (_input, init) => {
      seen = init;
      return new Response("ok", { status: 200 });
    });
    const res = await f("https://x.test/rest/v1/t", { method: "GET", headers: { apikey: "k" } });
    assert.equal(await res.text(), "ok");
    assert.deepEqual(seen?.headers, { apikey: "k" });
    assert.ok(seen?.signal instanceof AbortSignal);
  });

  it("aborta quando a chamada passa do limite (leitura e gravação)", async () => {
    // O timer do AbortSignal.timeout não segura o processo: um timer comum mantém o teste vivo.
    const keepAlive = setInterval(() => {}, 50);
    try {
      const hang: typeof fetch = (_input, init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
        });
      const f = fetchWithTimeout(hang, { read: 30, write: 80 });
      let started = Date.now();
      await assert.rejects(f("https://x.test/rest/v1/t"), (e: Error) => e.name === "TimeoutError");
      const read = Date.now() - started;
      started = Date.now();
      await assert.rejects(f("https://x.test/rpc/f", { method: "POST" }), (e: Error) => e.name === "TimeoutError");
      const write = Date.now() - started;
      assert.ok(read < 500 && write >= 70 && write < 1000, `leitura ${read} ms, gravação ${write} ms`);
    } finally {
      clearInterval(keepAlive);
    }
  });

  it("respeita o cancelamento de quem chamou", async () => {
    const ctrl = new AbortController();
    const f = fetchWithTimeout(
      (_input, init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("cancelado")));
        }),
    );
    const p = f("https://x.test", { signal: ctrl.signal });
    ctrl.abort();
    await assert.rejects(p, /cancelado/);
  });
});
