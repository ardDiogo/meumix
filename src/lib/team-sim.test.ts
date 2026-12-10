import { test } from "node:test";
import assert from "node:assert/strict";
import { playerStrength, winProbability, type BalancePlayer } from "./team-balance";
import {
  duels,
  fullTeamRecord,
  headToHead,
  mapRows,
  parseTeams,
  shrunkRate,
  captainSplit,
  evenSplit,
  strengthParts,
  suggestSwaps,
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
  // Força: ELO +300 (30 réguas) antes de ADR +10 (5). Estilo: Opening +0,30 antes de Closing −0,20.
  assert.deepEqual(
    r.groups.forca.map((c) => [c.key, c.out, c.in]),
    [
      ["elo", 400, 1000],
      ["adr", 70, 90],
    ],
  );
  assert.deepEqual(
    r.groups.estilo.map((c) => [c.key, c.from, c.to]),
    [
      ["axis:opening", 0.85, 1.15],
      ["axis:closing", 1.1, 0.9],
    ],
  );
  // Mapa: % ajustada do time (67% → 33%) e % pura de quem saiu (75%) e entrou (25%).
  assert.deepEqual(
    r.groups.mapas.map((c) => [c.label, c.from, c.to, c.out, c.in, c.games, c.few]),
    [["Mirage", 67, 33, 75, 25, { out: 20, in: 20 }, false]],
  );
  // Sem mudança que passe da régua: grupos vazios.
  const same = swapImpact({ team: [mate], rival: [rival] }, { team: [mate], rival: [rival] }, []);
  assert.deepEqual([same.groups, same.win.from === same.win.to], [{ forca: [], estilo: [], mapas: [] }, true]);
});

test("sugerir troca: só as que aproximam a chance de 50%, da melhor para a pior", () => {
  const A = [P("a1", 1200), P("a2", 1000)];
  const B = [P("b1", 1100), P("b2", 600)];
  const s = suggestSwaps(A, B);
  assert.ok(s.length > 0);
  const gaps = s.map((x) => Math.abs(x.probA - 50));
  assert.deepEqual(
    gaps,
    [...gaps].sort((x, y) => x - y),
  );
  // a1 (o mais forte) por b2 (o mais fraco) só piora: não entra.
  assert.ok(!s.some((x) => x.a === "a1" && x.b === "b2"));
  // Times já iguais: nada a sugerir.
  assert.deepEqual(suggestSwaps([P("x", 800)], [P("y", 800)]), []);
});

test("força aberta em partes: a soma bate com a força usada na chance de vitória", () => {
  const base: BalancePlayer = {
    id: "x",
    elo: 1000,
    level: 8,
    games: 0,
    wins: 0,
    mvps: 0,
    lanterns: 0,
    adr: null,
    kast: null,
  };
  const cases: BalancePlayer[] = [
    base,
    { ...base, games: 12, wins: 9, mvps: 3, lanterns: 1, adr: 84.2, kast: 71.5 },
    { ...base, elo: 400, games: 30, wins: 10, mvps: 0, lanterns: 6, adr: 60, kast: 58, hltv: 0.85 },
    { ...base, elo: 1500, games: 80, wins: 55, mvps: 20, lanterns: 2, adr: 95, kast: 80, hltv: 1.32 },
  ];
  for (const p of cases) {
    const sum = Object.values(strengthParts(p)).reduce((s, v) => s + v, 0);
    assert.ok(Math.abs(Math.max(1, sum) - playerStrength(p)) < 1e-9, `${p.elo}/${p.games}`);
  }
});

test("captainSplit: capitães em lados opostos e a divisão mais perto de 50%", () => {
  const bp = (id: string, elo: number): BalancePlayer => ({
    id,
    elo,
    level: 5,
    games: 20,
    wins: 10,
    mvps: 2,
    lanterns: 2,
    adr: 75,
    kast: 70,
    hltv: null,
  });
  const players = [900, 1500, 1100, 1300, 1000, 1200, 1400, 950, 1250, 1050].map((e, i) => bp(`p${i}`, e));
  const s = captainSplit(players, "p1", "p6")!;
  assert.equal(s.teamA[0], "p1");
  assert.equal(s.teamB[0], "p6");
  assert.equal(s.teamA.length, 5);
  assert.equal(new Set([...s.teamA, ...s.teamB]).size, 10);
  const by = new Map(players.map((p) => [p.id, p]));
  const prob = (a: string[], b: string[]) =>
    winProbability(
      a.map((id) => by.get(id)!),
      b.map((id) => by.get(id)!),
    );
  assert.ok(Math.abs(s.probA - prob(s.teamA, s.teamB)) < 1e-12);
  // Nenhuma das 70 divisões fica mais perto de 50%.
  const rest = players.map((p) => p.id).filter((id) => id !== "p1" && id !== "p6");
  for (let mask = 0; mask < 256; mask++) {
    const a = rest.filter((_, i) => mask & (1 << i));
    if (a.length !== 4) continue;
    const b = rest.filter((id) => !a.includes(id));
    assert.ok(Math.abs(prob(["p1", ...a], ["p6", ...b]) - 0.5) >= Math.abs(s.probA - 0.5) - 1e-12);
  }
  // Mesmo grupo, mesma proposta.
  assert.deepEqual(captainSplit(players, "p1", "p6"), s);
  assert.equal(captainSplit(players, "p1", "p1"), null);
  assert.equal(captainSplit(players.slice(0, 9), "p1", "p6"), null);
});

test("evenSplit: nenhuma das 252 divisões fica mais perto de 50%", () => {
  const bp = (id: string, elo: number, games: number, wins: number): BalancePlayer => ({
    id,
    elo,
    level: 5,
    games,
    wins,
    mvps: 1,
    lanterns: 1,
    adr: null,
    kast: null,
    hltv: null,
  });
  const players = [1382, 962, 738, 686, 440, 1181, 685, 577, 540, 521].map((e, i) =>
    bp(`p${i}`, e, 10 + i, 5 + (i % 4)),
  );
  const s = evenSplit(players)!;
  assert.equal(s.teamA.length, 5);
  assert.equal(new Set([...s.teamA, ...s.teamB]).size, 10);
  for (let mask = 0; mask < 1024; mask++) {
    const a = players.filter((_, i) => mask & (1 << i));
    if (a.length !== 5) continue;
    const b = players.filter((p) => !a.includes(p));
    assert.ok(Math.abs(winProbability(a, b) - 0.5) >= Math.abs(s.probA - 0.5) - 1e-12);
  }
  // Mesmo critério da proposta para os capitães: com os capitães do evenSplit, dá a mesma chance.
  const c = captainSplit(players, s.teamA[0]!, s.teamB[0]!)!;
  assert.ok(Math.abs(Math.abs(c.probA - 0.5) - Math.abs(s.probA - 0.5)) < 1e-12);
});
