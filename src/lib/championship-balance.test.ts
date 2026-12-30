import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { averageChance, balanceByPots, seededRandom } from "./championship-balance";

const teams = Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, captain: 100 + i * 10 }));
const pots = Array.from({ length: 4 }, (_, pot) =>
  Array.from({ length: 6 }, (_, k) => ({ id: `p${pot}-${k}`, strength: 60 + pot * 5 + k * 7 })),
);

describe("balanceByPots", () => {
  const r = balanceByPots(teams, pots, { random: seededRandom(42) })!;

  it("cada time fica com um jogador de cada pote, sem repetir", () => {
    const all = Object.values(r.rosters).flat();
    assert.equal(new Set(all).size, 24);
    for (const roster of Object.values(r.rosters)) {
      assert.equal(roster.length, 4);
      roster.forEach((id, pot) => assert.ok(id.startsWith(`p${pot}-`)));
    }
  });

  it("deixa os times bem mais parecidos que a ordem dos potes", () => {
    const naive = teams.map((t, i) => t.captain + pots.reduce((s, p) => s + p[i]!.strength, 0));
    const naiveGap = Math.max(...naive) - Math.min(...naive);
    const totals = Object.values(r.totals);
    const gap = Math.max(...totals) - Math.min(...totals);
    assert.ok(gap < naiveGap / 4, `gap ${gap} vs ${naiveGap}`);
  });

  it("chance média perto de 50% para todos", () => {
    for (const c of Object.values(averageChance(r.totals))) assert.ok(Math.abs(c - 0.5) < 0.01);
  });

  it("potes incompletos: sem resultado", () => assert.equal(balanceByPots(teams, [pots[0]!.slice(0, 5)]), null));
});
