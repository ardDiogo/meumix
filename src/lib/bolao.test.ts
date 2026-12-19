/** Testes do bolão: `npm run test:bolao`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  betKindOf,
  bolaoClosesAt,
  BOLAO_BASE_MAX,
  BOLAO_MAX,
  coringaActive,
  bolaoRanking,
  kindOf,
  outcomeOf,
  scorePrediction,
  type MixOutcome,
  type Prediction,
} from "./bolao";

const teams: Record<string, "A" | "B"> = { capA: "A", a2: "A", capB: "B", b2: "B" };
const teamOf = (id: string) => teams[id] ?? null;

const bet = (over: Partial<Prediction> = {}): Prediction => ({
  userId: "u1",
  winnerCaptain: "capA",
  kind: "close",
  mvpId: "a2",
  lanternaId: "b2",
  ...over,
});

const outcome = (over: Partial<MixOutcome> = {}): MixOutcome => ({
  winnerCaptain: "capA",
  kind: "close",
  mapsWon: 2,
  mapsLost: 1,
  mvpId: "a2",
  lanternaId: "b2",
  coringaIds: null,
  coringaPct: null,
  ...over,
});

const maps = (...scores: [number, number][]) => scores.map(([scoreA, scoreB]) => ({ scoreA, scoreB }));

describe("kindOf", () => {
  it("vitória seca, com deslize e empate, com qualquer número de mapas", () => {
    assert.equal(kindOf(3, 0), "sweep");
    assert.equal(kindOf(4, 0), "sweep");
    assert.equal(kindOf(2, 0), "sweep");
    assert.equal(kindOf(2, 1), "close");
    assert.equal(kindOf(3, 1), "close");
    assert.equal(kindOf(2, 2), "draw");
    assert.equal(kindOf(1, 1), "draw");
  });
});

describe("betKindOf (palpites gravados)", () => {
  it("usa o tipo gravado; palpites antigos saem do placar", () => {
    assert.equal(betKindOf({ kind: "draw", winner_captain: null }), "draw");
    assert.equal(betKindOf({ winner_captain: "capA", maps_won: 3, maps_lost: 0 }), "sweep");
    assert.equal(betKindOf({ winner_captain: "capA", maps_won: 2, maps_lost: 1 }), "close");
    assert.equal(betKindOf({ winner_captain: null }), "draw");
  });
});

describe("outcomeOf", () => {
  it("vencedor pelos mapas, pelo time em que o capitão jogou", () => {
    const o = outcomeOf({
      maps: maps([13, 11], [9, 13], [13, 5]),
      teamOf,
      captains: ["capA", "capB"],
      mvpId: "a2",
      lanternaId: "b2",
    });
    assert.deepEqual(o, outcome());
  });

  it("4 mapas: 3×1 é com deslize e 4×0 é seca", () => {
    const base = { teamOf, captains: ["capA", "capB"] as [string, string], mvpId: null, lanternaId: null };
    assert.equal(outcomeOf({ ...base, maps: maps([13, 5], [13, 9], [7, 13], [13, 2]) }).kind, "close");
    assert.equal(outcomeOf({ ...base, maps: maps([13, 5], [13, 9], [13, 7], [13, 2]) }).kind, "sweep");
  });

  it("segue o capitão mesmo se os times trocaram de letra na finalização", () => {
    const o = outcomeOf({
      maps: maps([13, 2]),
      teamOf: (id) => (id === "capB" ? "A" : id === "capA" ? "B" : null),
      captains: ["capA", "capB"],
      mvpId: null,
      lanternaId: null,
    });
    assert.equal(o.winnerCaptain, "capB");
    assert.equal(o.kind, "sweep");
  });

  it("2×2 é empate, sem vencedor", () => {
    const o = outcomeOf({
      maps: maps([13, 10], [16, 13], [6, 13], [13, 16]),
      teamOf,
      captains: ["capA", "capB"],
      mvpId: null,
      lanternaId: null,
    });
    assert.equal(o.winnerCaptain, null);
    assert.equal(o.kind, "draw");
  });

  it("sem mapa decidido: sem resultado", () => {
    const o = outcomeOf({
      maps: [{ scoreA: null, scoreB: null }],
      teamOf,
      captains: ["capA", "capB"],
      mvpId: null,
      lanternaId: null,
    });
    assert.equal(o.kind, null);
  });
});

describe("scorePrediction", () => {
  it("acerto total vale o máximo", () => {
    assert.equal(scorePrediction(bet(), outcome()).points, BOLAO_BASE_MAX);
  });

  it("tipo certo com vencedor errado não pontua o tipo", () => {
    const s = scorePrediction(bet({ winnerCaptain: "capB", mvpId: null, lanternaId: null }), outcome());
    assert.deepEqual(s, {
      points: 0,
      winner: false,
      score: false,
      mvp: false,
      lanterna: false,
      coringa: false,
      max: 10,
    });
  });

  it("só o vencedor: 3 pontos", () => {
    const s = scorePrediction(bet({ kind: "sweep", mvpId: "capB", lanternaId: null }), outcome());
    assert.equal(s.points, 3);
  });

  it("2×1 e 3×1 contam igual (com deslize)", () => {
    const s = scorePrediction(bet(), outcome({ mapsWon: 3, mapsLost: 1 }));
    assert.equal(s.score, true);
  });

  it("MVP e lanterna valem mesmo errando o vencedor", () => {
    const s = scorePrediction(bet({ winnerCaptain: "capB" }), outcome());
    assert.equal(s.points, 5);
  });

  it("empate certo vale resultado e tipo (5 pontos)", () => {
    const s = scorePrediction(
      bet({ winnerCaptain: null, kind: "draw", mvpId: null, lanternaId: null }),
      outcome({ winnerCaptain: null, kind: "draw", mapsWon: 2, mapsLost: 2 }),
    );
    assert.deepEqual(s, { points: 5, winner: true, score: true, mvp: false, lanterna: false, coringa: false, max: 10 });
  });

  it("mix empatado: quem apostou num time não pontua o resultado", () => {
    const s = scorePrediction(bet(), outcome({ winnerCaptain: null, kind: "draw", mapsWon: 2, mapsLost: 2 }));
    assert.equal(s.winner, false);
    assert.equal(s.score, false);
  });

  it("apostou empate e um time venceu: não pontua o resultado", () => {
    const s = scorePrediction(bet({ winnerCaptain: null, kind: "draw" }), outcome());
    assert.equal(s.winner, false);
  });
});

describe("bolaoRanking", () => {
  it("ordena por pontos, tipos certos, MVPs e menos palpites", () => {
    const o = outcome();
    const rows = bolaoRanking([
      { userId: "x", score: scorePrediction(bet({ userId: "x", mvpId: null, lanternaId: null }), o) },
      { userId: "y", score: scorePrediction(bet({ userId: "y", kind: "sweep" }), o) },
      { userId: "z", score: scorePrediction(bet({ userId: "z" }), o) },
      { userId: "x", score: scorePrediction(bet({ userId: "x", winnerCaptain: "capB", mvpId: null }), o) },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.userId, r.points, r.bets]),
      [
        ["z", 10, 1],
        ["y", 8, 1],
        ["x", 7, 2],
      ],
    );
  });
});

describe("Coringa", () => {
  const withCoringa = outcome({ coringaIds: ["b2"], coringaPct: 25 });

  it("vale +2 e o máximo do mix passa a 12", () => {
    const s = scorePrediction(bet({ coringaId: "b2" }), withCoringa);
    assert.equal(s.coringa, true);
    assert.equal(s.max, BOLAO_MAX);
    assert.equal(s.points, BOLAO_MAX);
    assert.equal(BOLAO_MAX, 12);
  });

  it("pode ser o mesmo jogador do MVP ou da Lanterna", () => {
    const s = scorePrediction(bet({ lanternaId: "b2", coringaId: "b2" }), withCoringa);
    assert.equal(s.lanterna && s.coringa, true);
  });

  it("empate exato: quem votou em qualquer um dos empatados acerta", () => {
    const o = outcome({ coringaIds: ["a2", "b2"], coringaPct: 10 });
    assert.equal(scorePrediction(bet({ coringaId: "a2" }), o).coringa, true);
    assert.equal(scorePrediction(bet({ coringaId: "b2" }), o).coringa, true);
    assert.equal(scorePrediction(bet({ coringaId: "capA" }), o).coringa, false);
  });

  it("mix sem Coringa (antigo ou sem estatísticas): ninguém ganha nem perde, máximo de 10", () => {
    const s = scorePrediction(bet({ coringaId: "b2" }), outcome());
    assert.equal(s.coringa, false);
    assert.equal(s.max, BOLAO_BASE_MAX);
    assert.equal(s.points, BOLAO_BASE_MAX);
  });

  it("mixes antigos: os pontos não mudam", () => {
    for (const p of [bet(), bet({ mvpId: null }), bet({ kind: "sweep" }), bet({ winnerCaptain: "capB" })]) {
      const s = scorePrediction(p, outcome());
      assert.equal(s.max, 10);
      assert.equal(s.coringa, false);
    }
    assert.equal(scorePrediction(bet({ kind: "sweep" }), outcome()).points, 8);
  });

  it("vale só a partir dos mixes de 15/12/2026", () => {
    assert.equal(coringaActive("2026-12-14"), false);
    assert.equal(coringaActive("2026-12-15"), true);
  });

  it("ranking: conta Coringas e o máximo de cada mix (aproveitamento)", () => {
    const rows = bolaoRanking([
      { userId: "z", score: scorePrediction(bet({ userId: "z", coringaId: "b2" }), withCoringa) },
      { userId: "z", score: scorePrediction(bet({ userId: "z" }), outcome()) },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.points, r.maxPoints, r.coringas]),
      [[22, 22, 1]],
    );
  });
});

describe("bolaoClosesAt", () => {
  const mix = new Date("2026-12-19T21:00:00-03:00");
  const at = (hm: string) => new Date(`2026-12-19T${hm}:00-03:00`);
  const hm = (d: Date) =>
    d.toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" });

  it("times fechados no horário (ou antes): horário do mix + 15", () => {
    assert.equal(hm(bolaoClosesAt(mix, at("21:00"))), "21:15");
    assert.equal(hm(bolaoClosesAt(mix, at("20:30"))), "21:15");
  });
  it("times fechados depois: fechamento real + 15", () => {
    assert.equal(hm(bolaoClosesAt(mix, at("21:05"))), "21:20");
    assert.equal(hm(bolaoClosesAt(mix, at("21:10"))), "21:25");
    assert.equal(hm(bolaoClosesAt(mix, at("21:20"))), "21:35");
    assert.equal(hm(bolaoClosesAt(mix, at("21:20").toISOString())), "21:35");
  });
  it("sem o horário do fechamento: horário do mix + 15", () => {
    assert.equal(hm(bolaoClosesAt(mix, null)), "21:15");
    assert.equal(hm(bolaoClosesAt(mix, undefined)), "21:15");
    assert.equal(hm(bolaoClosesAt(mix, "lixo")), "21:15");
  });
});
