/** Testes dos Recordes da liga: `npm run test:recordes`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeRecords, latestBroken } from "./records.ts";
import type { EloHistoryEntry, Mix, PlayerMapStats } from "../types/domain.ts";

let n = 0;
function mix(
  day: number,
  winner: "A" | "B" | null,
  a: string[],
  b: string[],
  stats: Partial<PlayerMapStats>[] = [],
): Mix {
  n++;
  return {
    id: `m${n}`,
    communityId: "c",
    name: `Mix ${n}`,
    scheduledAt: `2026-12-${String(day).padStart(2, "0")}T22:00:00.000Z`,
    status: "finished",
    organizerIds: [],
    teams: [
      { side: "A", name: "A", captainId: a[0], playerIds: a },
      { side: "B", name: "B", captainId: b[0], playerIds: b },
    ],
    maps: [{ order: 1, mapId: "de_mirage", scoreA: winner === "A" ? 13 : 8, scoreB: winner === "B" ? 13 : 8, winner }],
    stats: stats.map((s) => ({ mapOrder: 1, side: "A", kills: 0, assists: 0, deaths: 0, ...s }) as PlayerMapStats),
    mvpPlayerId: null,
    twitchUrl: null,
    highlightIds: [],
  };
}
const get = (rs: ReturnType<typeof computeRecords>, key: string) => rs.find((r) => r.key === key);

describe("computeRecords", () => {
  it("mais kills: guarda o dono e quem tinha antes; empate fica com o primeiro", () => {
    const ms = [
      mix(1, "A", ["x"], ["y"], [{ playerId: "x", kills: 30, deaths: 10 }]),
      mix(2, "A", ["y"], ["x"], [{ playerId: "y", kills: 38, deaths: 10 }]),
      mix(3, "A", ["x"], ["y"], [{ playerId: "x", kills: 38, deaths: 10 }]),
      mix(4, "A", ["z"], ["y"], [{ playerId: "z", kills: 41, deaths: 10 }]),
    ];
    const r = get(computeRecords(ms, []), "kills")!;
    assert.equal(r.holder.playerId, "z");
    assert.equal(r.holder.value, 41);
    assert.equal(r.holder.mapId, "de_mirage");
    assert.equal(r.previous?.playerId, "y");
    assert.equal(r.previous?.value, 38);
  });

  it("o mesmo jogador melhorando a própria marca mantém o anterior de outra pessoa", () => {
    const ms = [
      mix(1, "A", ["y"], ["x"], [{ playerId: "y", kills: 20 }]),
      mix(2, "A", ["x"], ["y"], [{ playerId: "x", kills: 25 }]),
      mix(3, "A", ["x"], ["y"], [{ playerId: "x", kills: 30 }]),
    ];
    const r = get(computeRecords(ms, []), "kills")!;
    assert.equal(r.holder.value, 30);
    assert.equal(r.previous?.playerId, "y");
  });

  it("HS% exige 15 kills; KD exige rounds e mortes mínimos", () => {
    const ms = [
      mix(
        1,
        "A",
        ["x", "y"],
        ["z"],
        [
          { playerId: "x", kills: 10, deaths: 12, headshotKills: 10, roundsPlayed: 21 },
          { playerId: "y", kills: 20, deaths: 10, headshotKills: 12, roundsPlayed: 21 },
          { playerId: "z", kills: 2, deaths: 15, headshotKills: 0, roundsPlayed: 10 },
        ],
      ),
    ];
    const rs = computeRecords(ms, []);
    assert.equal(get(rs, "hs")!.holder.playerId, "y");
    assert.equal(get(rs, "hs")!.holder.value, 60);
    const kd = get(rs, "worstKd")!;
    assert.equal(kd.holder.playerId, "x");
    assert.equal(kd.holder.value, 0.83);
  });

  it("sequências de vitórias e derrotas; empate interrompe", () => {
    const ms = [
      mix(1, "A", ["x"], ["y"]),
      mix(2, "A", ["x"], ["y"]),
      mix(3, "A", ["x"], ["y"]),
      mix(4, null, ["x"], ["y"]),
      mix(5, "A", ["x"], ["y"]),
    ];
    const rs = computeRecords(ms, []);
    assert.equal(get(rs, "winStreak")!.holder.playerId, "x");
    assert.equal(get(rs, "winStreak")!.holder.value, 3);
    assert.equal(get(rs, "winStreak")!.holder.fromDate, ms[0].scheduledAt);
    assert.equal(get(rs, "winStreak")!.holder.date, ms[2].scheduledAt);
    assert.equal(get(rs, "lossStreak")!.holder.playerId, "y");
    assert.equal(get(rs, "lossStreak")!.holder.value, 3);
  });

  it("subida de ELO só conta mixes da lista e respeita quem pode ser dono", () => {
    const ms = [mix(1, "A", ["x", "g"], ["y"])];
    const h = (playerId: string, mixId: string, d: number): EloHistoryEntry => ({
      playerId,
      communityId: "c",
      mixId,
      date: "",
      eloBefore: 500,
      eloAfter: 500 + d,
      result: "win",
    });
    const rs = computeRecords(
      ms,
      [h("x", "m_outro", 90), h("x", ms[0].id, 20), h("g", ms[0].id, 40)],
      (id) => id !== "g",
    );
    assert.equal(get(rs, "eloGain")!.holder.playerId, "x");
    assert.equal(get(rs, "eloGain")!.holder.value, 20);
  });

  it("MVPs e lanternas contam o total", () => {
    const a = mix(
      1,
      "A",
      ["x"],
      ["y"],
      [
        { playerId: "x", kills: 20, deaths: 5 },
        { playerId: "y", kills: 5, deaths: 20 },
      ],
    );
    a.mvpPlayerId = "x";
    const b = mix(
      2,
      "A",
      ["x"],
      ["y"],
      [
        { playerId: "x", kills: 20, deaths: 5 },
        { playerId: "y", kills: 5, deaths: 20 },
      ],
    );
    b.mvpPlayerId = "x";
    const rs = computeRecords([a, b], []);
    assert.equal(get(rs, "mvps")!.holder.value, 2);
    assert.equal(get(rs, "lanterns")!.holder.playerId, "y");
    assert.equal(get(rs, "lanterns")!.holder.value, 2);
  });

  it("sem dados: sem recordes; zero kills não vira recorde", () => {
    assert.deepEqual(computeRecords([], []), []);
    const rs = computeRecords([mix(1, "A", ["x"], ["y"], [{ playerId: "x", kills: 0 }])], []);
    assert.equal(get(rs, "kills"), undefined);
  });
});

describe("hall da vergonha", () => {
  it("mortes, menos kills (mín. rounds), queda de ELO, capitão, lanternas seguidas, aproveitamento", () => {
    const line = (playerId: string, kills: number, deaths: number, rounds = 21) => ({
      playerId,
      kills,
      deaths,
      roundsPlayed: rounds,
      firstDeaths: playerId === "y" ? 6 : 1,
    });
    const ms = [1, 2, 3, 4, 5].map((d) =>
      mix(d, "A", ["x", "w"], ["y", "z"], [line("x", 20, 10), line("w", 15, 12), line("y", 3, 22), line("z", 1, 5, 8)]),
    );
    const h = (playerId: string, d: number): EloHistoryEntry => ({
      playerId,
      communityId: "c",
      mixId: ms[0].id,
      date: "",
      eloBefore: 500,
      eloAfter: 500 + d,
      result: "loss",
    });
    const rs = computeRecords(ms, [h("y", -30), h("z", -10), h("x", 25)]);
    assert.equal(get(rs, "mostDeaths")!.holder.playerId, "y");
    assert.equal(get(rs, "fewestKills")!.holder.playerId, "y");
    assert.equal(get(rs, "fewestKills")!.holder.value, 3);
    assert.equal(get(rs, "eloDrop")!.holder.value, -30);
    assert.equal(get(rs, "captainLosses")!.holder.playerId, "y");
    assert.equal(get(rs, "captainLosses")!.holder.value, 5);
    assert.equal(get(rs, "lanternStreak")!.holder.playerId, "y");
    assert.equal(get(rs, "lanternStreak")!.holder.value, 5);
    assert.equal(get(rs, "worstWinRate")!.holder.value, 0);
    assert.equal(get(rs, "worstWinRate")!.holder.count, 5);
    assert.equal(get(rs, "firstDeaths")!.holder.playerId, "y");
  });
});

describe("hall da fama: novos", () => {
  it("melhor KD, assistências, menos mortes, aproveitamento, capitão e mixes jogados", () => {
    const ms = [1, 2, 3, 4, 5].map((d) =>
      mix(
        d,
        "A",
        ["x", "w"],
        ["y"],
        [
          { playerId: "x", kills: 30, deaths: 5, assists: 2, roundsPlayed: 21 },
          { playerId: "w", kills: 10, deaths: 4, assists: 9, roundsPlayed: 21 },
          { playerId: "y", kills: 40, deaths: 2, assists: 0, roundsPlayed: 10 },
        ],
      ),
    );
    const rs = computeRecords(ms, []);
    assert.equal(get(rs, "bestKd")!.holder.playerId, "x");
    assert.equal(get(rs, "bestKd")!.holder.value, 6);
    assert.equal(get(rs, "mostAssists")!.holder.playerId, "w");
    assert.equal(get(rs, "fewestDeaths")!.holder.playerId, "w");
    assert.equal(get(rs, "bestWinRate")!.holder.value, 100);
    assert.equal(get(rs, "captainWins")!.holder.playerId, "x");
    assert.equal(get(rs, "captainWins")!.holder.value, 5);
    assert.equal(get(rs, "mostMixes")!.holder.value, 5);
  });
});

describe("baiter", () => {
  it("menor média de first kills, com mínimo de mixes e só com o dado", () => {
    const ms = [1, 2, 3, 4, 5].map((d) =>
      mix(
        d,
        "A",
        ["x", "y"],
        ["z"],
        [
          { playerId: "x", kills: 10, firstKills: 1 },
          { playerId: "y", kills: 10, firstKills: d === 5 ? 0 : 2 },
          { playerId: "z", kills: 10 },
        ],
      ),
    );
    ms.push(mix(6, "A", ["w"], ["x"], [{ playerId: "w", kills: 10, firstKills: 0 }]));
    const r = get(computeRecords(ms, []), "baiter")!;
    assert.equal(r.holder.playerId, "x");
    assert.equal(r.holder.value, 1);
    assert.equal(r.holder.count, 5);
  });
});

describe("latestBroken", () => {
  it("pega o recorde batido mais recente dentro da janela", () => {
    const ms = [
      mix(1, "A", ["y"], ["x"], [{ playerId: "y", kills: 20 }]),
      mix(20, "A", ["x"], ["y"], [{ playerId: "x", kills: 25 }]),
    ];
    const rs = computeRecords(ms, []);
    assert.equal(latestBroken(rs, new Date("2026-12-22T00:00:00Z"))?.key, "kills");
    assert.equal(latestBroken(rs, new Date("2027-01-30T00:00:00Z")), null);
  });
});
