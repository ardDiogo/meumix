/** Testes do Coringa do bolão: `npm run test:bolao`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { coringaByMatch, type CoringaMatch, type CoringaRecord } from "./coringa";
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

  it("histórico (all): mixes antigos também têm Coringa, e os que valem no bolão não mudam", () => {
    const old = [...history(), match("2026-12-08", [rec("a", 20, 20), rec("b", 30, 20), rec("c", 18, 20)])];
    const now = match("2026-12-16", [rec("a", 26, 20), rec("b", 20, 20), rec("c", 18, 20)]);
    const bolao = coringaByMatch([...old, now]);
    const all = coringaByMatch([...old, now], { all: true });
    // Os 3 primeiros: ninguém tinha 3 mixes antes; usa o "Geral" do Desempenho no mix
    // (média nos OUTROS mixes). No 1º, c tem a menor média de KDR (76/80) e fica no topo.
    assert.deepEqual(all[old[0]!.id]!.ids, ["c"]);
    const avgC = { mixes: 4, kdr: 76 / 80, adr: 80, fk: 2, kast: 70, rating: null, swing: null };
    const expected = overall({ k: 20, d: 20, fk: 2, adr: 80, kast: 70 } as StatRow, avgC)!.value;
    assert.ok(Math.abs(all[old[0]!.id]!.pct - expected) < 1e-9);
    assert.ok(old.slice(1, 3).every((m) => all[m.id] != null));
    assert.deepEqual(all[old[3]!.id]!.ids, ["b"]);
    assert.equal(old[3]!.id in bolao, false, "o bolão continua sem o mix antigo");
    assert.deepEqual(all[now.id], bolao[now.id]);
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
