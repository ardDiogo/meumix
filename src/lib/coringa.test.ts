/** Testes do Coringa do bolão: `npm run test:bolao`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { coringaByMatch, coringaShown, type CoringaMatch, type CoringaRecord } from "./coringa";
import { overall } from "./performance";
import type { StatRow } from "./match-highlights";

const rec = (userId: string, kills: number, deaths: number, firstKills = 2, adr = 80, kast = 70): CoringaRecord => ({
  userId,
  kills,
  deaths,
  firstKills,
  adr,
  kast,
});
let n = 0;
const match = (eventDate: string, records: CoringaRecord[]): CoringaMatch => ({
  id: `m${++n}`,
  eventDate,
  createdAt: `${eventDate}T23:00:00Z`,
  records,
});
// Três mixes antigos iguais para todos: média de 20/20, 2 FK, 80 ADR, 70 KAST.
const history = () =>
  [1, 2, 3].map((d) =>
    match(
      `2026-12-0${d}`,
      ["a", "b", "c"].map((u) => rec(u, 20, 20)),
    ),
  );

describe("coringaByMatch", () => {
  it("mixes antigos (antes de 15/12) não têm Coringa", () => {
    const old = history();
    const out = coringaByMatch(old);
    assert.deepEqual(Object.keys(out), []);
  });

  it("para mostrar: o 1º do Desempenho no mix (média dos mixes anteriores, 1 mix basta); o bolão não muda", () => {
    const old = [...history(), match("2026-12-08", [rec("a", 20, 20), rec("b", 30, 20), rec("c", 18, 20)])];
    const now = match("2026-12-16", [rec("a", 26, 20), rec("b", 20, 20), rec("c", 18, 20)]);
    const bolao = coringaByMatch([...old, now]);
    const shown = coringaShown([...old, now]);
    // O 1º mix: ninguém tem média (estreia), sem Coringa. O 2º: todos empatados com a média.
    assert.equal(shown[old[0]!.id], null);
    assert.deepEqual(shown[old[1]!.id], { ids: ["a", "b", "c"], pct: 0 });
    assert.deepEqual(shown[old[3]!.id]!.ids, ["b"]);
    assert.equal(old[3]!.id in bolao, false, "o bolão continua sem o mix antigo");
    // Quem tem 3 mixes antes: mostrar e bolão dão o mesmo.
    assert.deepEqual(shown[now.id], bolao[now.id]);
    // Um mix depois não muda nada (nem o que aparece, nem o bolão).
    const later = match("2026-12-17", [rec("a", 5, 30), rec("b", 60, 10), rec("c", 20, 20)]);
    assert.deepEqual(coringaShown([...old, now, later])[now.id], shown[now.id]);
    assert.deepEqual(coringaByMatch([...old, now, later])[now.id], bolao[now.id]);
  });

  it("quem mais passou da própria média, com a média só dos mixes anteriores", () => {
    const now = match("2026-12-16", [rec("a", 22, 20), rec("b", 30, 20), rec("c", 18, 20)]);
    // Um mix depois (b vai muito bem): não muda o Coringa do mix de 16/12.
    const later = match("2026-12-17", [rec("a", 40, 10), rec("b", 40, 10), rec("c", 10, 30)]);
    const out = coringaByMatch([later, ...history(), now]);
    assert.deepEqual(out[now.id]!.ids, ["b"]);
    // KDR 1,5 contra 1,0 (+50%), resto igual: Geral = 50 ÷ 4 = 12,5%.
    assert.equal(Math.round(out[now.id]!.pct * 10) / 10, 12.5);
    assert.ok(out[later.id], "o mix seguinte tem o seu próprio Coringa");
  });

  it("é o mesmo número do Desempenho no mix (Geral) no mix mais recente", () => {
    const old = history();
    const now = match("2026-12-16", [rec("a", 25, 15, 4, 95.5, 80), rec("b", 12, 20, 0, 60, 55)]);
    const out = coringaByMatch([...old, now]);
    // Média dos 3 mixes anteriores, como o quadro calcula (averagesFromRows / player_averages).
    const avg = { mixes: 3, kdr: 1, adr: 80, fk: 2, kast: 70 };
    const board = overall({ k: 25, d: 15, fk: 4, adr: 95.5, kast: 80 } as StatRow, avg)!.value;
    assert.deepEqual(out[now.id]!.ids, ["a"]);
    assert.equal(out[now.id]!.pct, board);
    // KDR +66,7%, ADR +19,4%, FK +100%, KAST +14,3% → média 50,1%.
    assert.equal(Math.round(board * 10) / 10, 50.1);
  });

  it("precisa de 3 mixes antes: estreante não entra", () => {
    const now = match("2026-12-16", [rec("a", 20, 20), rec("novo", 40, 5)]);
    const out = coringaByMatch([...history(), match("2026-12-10", [rec("novo", 10, 20)]), now]);
    assert.deepEqual(out[now.id]!.ids, ["a"]);
  });

  it("empate exato: os dois são Coringa", () => {
    const now = match("2026-12-16", [rec("a", 30, 20), rec("b", 30, 20), rec("c", 20, 20)]);
    assert.deepEqual(coringaByMatch([...history(), now])[now.id]!.ids, ["a", "b"]);
  });

  it("ninguém com média: mix sem Coringa", () => {
    const now = match("2026-12-16", [rec("x", 30, 20)]);
    assert.equal(coringaByMatch([now])[now.id], null);
  });
});
