import { test } from "node:test";
import assert from "node:assert/strict";
import {
  duels,
  fullTeamRecord,
  headToHead,
  mapRows,
  parseTeams,
  shrunkRate,
  swapImpact,
  teamAvg,
  teamMap,
  teamPairs,
  vetoHints,
  type SimMix,
  type SimPlayer,
} from "./team-sim";

const P = (id: string, elo: number, maps: SimPlayer["maps"] = {}, rating: number | null = 1): SimPlayer => ({
  id,
  name: id,
  avatarUrl: null,
  href: `/jogadores/${id}`,
  elo,
  balance: { id, elo, level: 1, games: 0, wins: 0, mvps: 0, lanterns: 0, adr: null, kast: null },
  winRate: 50,
  mixes: 0,
  adr: null,
  kast: null,
  rating,
  profile: null,
  maps,
});

test("endereço: só quem existe, sem repetir, no máximo 5 por time", () => {
  const valid = new Set(["a", "b", "c", "d", "e", "f", "g"]);
  assert.deepEqual(parseTeams("a,b,x,a,c,d,e,f", "b,g", valid), [["a", "b", "c", "d", "e"], ["g"]]);
  assert.deepEqual(parseTeams(undefined, ["a"], valid), [[], []]);
});

test("mapa do time: soma dos jogos (quem jogou mais pesa mais)", () => {
  const t = [P("a", 1, { de_mirage: [9, 10] }), P("b", 1, { de_mirage: [0, 2] }), P("c", 1)];
  // 9 de 12 = 75% puro; ajustado: (9 + 5) ÷ (12 + 10) = 64%.
  assert.deepEqual(teamMap(t, "de_mirage"), { won: 9, played: 12, rate: 64, raw: 75 });
  assert.deepEqual(teamMap(t, "de_nuke"), { won: 0, played: 0, rate: null, raw: null });
});

test("poucos jogos puxam a % para 50%", () => {
  assert.equal(shrunkRate(3, 3), 62);
  assert.equal(shrunkRate(30, 40), 70);
  assert.equal(shrunkRate(0, 0), 50);
  assert.equal(shrunkRate(500, 1000), 50);
});

test("linhas de mapa e veto", () => {
  const A = [P("a", 1, { de_mirage: [12, 20], de_nuke: [4, 20], de_inferno: [10, 20] })];
  const B = [P("b", 1, { de_mirage: [8, 20], de_nuke: [12, 20], de_inferno: [10, 20] })];
  const rows = mapRows(A, B, ["de_mirage", "de_nuke", "de_inferno", "de_train"]);
  assert.equal(rows[0]!.edge, 7); // 57 × 43 (ajustados de 60 × 40)
  assert.equal(rows[1]!.edge, -16); // 30 × 57 (ajustados de 20 × 60): 30 ÷ 87 = 34%
  assert.equal(rows[2]!.edge, 0);
  assert.equal(rows[3]!.edge, null);
  assert.deepEqual(vetoHints(rows), { banA: "de_nuke", banB: "de_mirage", fair: "de_inferno" });
  assert.equal(vetoHints(rows.slice(3)), null);
});

test("duelos pelo ELO e vencedor pelo rating", () => {
  const d = duels([P("a1", 900, {}, 1.2), P("a2", 1500, {}, 0.9)], [P("b1", 1400, {}, 1.0), P("b2", 1000, {}, null)]);
  assert.deepEqual(
    d.map((x) => [x.a.id, x.b.id, x.winner]),
    [
      ["a2", "b1", "b"],
      ["a1", "b2", null],
    ],
  );
});

test("entrosamento e frente a frente", () => {
  const mixes: SimMix[] = [
    { a: ["x", "y", "z"], b: ["p", "q"], w: "a" },
    { a: ["p", "x"], b: ["y", "z"], w: "b" },
    { a: ["x", "y"], b: ["z", "p"], w: "b" },
    { a: ["x", "y", "z"], b: ["q"], w: null },
  ];
  assert.deepEqual(teamPairs(["x", "y", "z"], mixes), [
    { ids: ["y", "z"], mixes: 3, wins: 2 },
    { ids: ["x", "y"], mixes: 3, wins: 1 },
    { ids: ["x", "z"], mixes: 2, wins: 1 },
  ]);
  assert.deepEqual(fullTeamRecord(["x", "y", "z"], mixes), { mixes: 2, wins: 1 });
  assert.deepEqual(headToHead("x", "z", mixes), { mixes: 2, x: 0, y: 2 });
  assert.deepEqual(headToHead("x", "q", mixes), { mixes: 2, x: 1, y: 0 }); // uma vitória e um empate
});

test("média só com quem tem o dado", () => {
  assert.equal(
    teamAvg([P("a", 1, {}, 1), P("b", 1, {}, null), P("c", 1, {}, 0.5)], (p) => p.rating),
    0.75,
  );
  assert.equal(
    teamAvg([P("a", 1, {}, null)], (p) => p.rating),
    null,
  );
});

test("troca: chance de vitória, melhora e piora ordenadas pela régua de cada número", () => {
  const prof = (opening: number, closing: number) => ({
    maps: 50,
    profile: { opening, trading: 1, closing, sniping: 0.5, utility: 1 },
  });
  const strong = { ...P("s", 1000, { de_mirage: [5, 20] }), adr: 90, profile: prof(1.3, 0.8) };
  const weak = { ...P("w", 400, { de_mirage: [15, 20] }), adr: 70, profile: prof(0.7, 1.2) };
  const mate = { ...P("m", 800), adr: 80, profile: prof(1, 1) };
  const rival = P("r", 800);
  const r = swapImpact(
    { team: [mate, weak], rival: [rival, strong] },
    { team: [mate, strong], rival: [rival, weak] },
    ["de_mirage", "de_nuke"],
    (id) => (id === "de_mirage" ? "Mirage" : id),
  );
  assert.ok(r.win.to > r.win.from);
  // ELO +300 (30 réguas) > Opening +0,30 (6) > ADR +10 (5); Mirage cai 67% → 33%, Closing cai 0,2.
  assert.deepEqual(
    r.better.map((c) => c.key),
    ["elo", "axis:opening", "adr"],
  );
  assert.deepEqual(
    r.worse.map((c) => [c.key, c.from, c.to]),
    [
      ["map:de_mirage", 67, 33],
      ["axis:closing", 1.1, 0.9],
    ],
  );
  // Sem mudança que passe da régua: listas vazias.
  const same = swapImpact({ team: [mate], rival: [rival] }, { team: [mate], rival: [rival] }, []);
  assert.deepEqual([same.better, same.worse, same.win.from === same.win.to], [[], [], true]);
});
