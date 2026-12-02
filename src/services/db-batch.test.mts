/**
 * Leitura em partes (src/services/db-batch.ts) contra um banco falso que, como o Supabase,
 * devolve no máximo 1000 linhas por consulta: nada se perde nem se repete.
 * Rodar com `npm run test:lotes`.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { allPages, inChunks } from "./db-batch.ts";

const MAX = 1000; // como o "Max rows" do Supabase
const rows = Array.from({ length: 2537 }, (_, i) => ({ id: `r${String(i).padStart(5, "0")}`, match: `m${i % 400}` }));
let calls = 0;
const page = (from: number, to: number) => {
  calls++;
  const end = Math.min(to, from + MAX - 1); // o servidor corta em 1000
  return Promise.resolve({ data: rows.slice(from, end + 1), error: null });
};

test("todas as páginas: 2537 linhas em 3 consultas, sem perder nem repetir", async () => {
  calls = 0;
  const got = await allPages(page);
  assert.equal(got.length, rows.length);
  assert.equal(new Set(got.map((r) => r.id)).size, rows.length, "sem repetidas");
  assert.equal(calls, 3);
});

test("o jeito antigo (uma consulta com .limit grande) perdia as linhas depois de 1000", async () => {
  const { data } = await page(0, 9999);
  assert.equal(data.length, 1000);
});

test("in em lotes: cada lote abaixo do limite, resultado completo", async () => {
  const ids = Array.from({ length: 400 }, (_, i) => `m${i}`);
  let biggest = 0;
  const got = await inChunks(ids, 50, (chunk) => {
    const data = rows.filter((r) => chunk.includes(r.match)).slice(0, MAX);
    biggest = Math.max(biggest, data.length);
    return Promise.resolve({ data, error: null });
  });
  assert.equal(got.length, rows.length);
  assert.ok(biggest < MAX, `lote com ${biggest} linhas`);
});

test("erro em qualquer página ou lote: falha (não devolve um resultado pela metade)", async () => {
  await assert.rejects(allPages(() => Promise.resolve({ data: null, error: { message: "x" } })));
  await assert.rejects(inChunks(["a", "b"], 1, (c) => Promise.resolve({ data: [], error: c[0] === "b" ? "x" : null })));
});
