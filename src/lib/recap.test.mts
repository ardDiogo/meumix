import assert from "node:assert/strict";
import test from "node:test";
import { buildRanks } from "./ranks.ts";
import { buildLeagueRecap, buildPlayerRecap, seasonYear, type RecapInput } from "./recap.ts";
import { aggregatePlayer } from "./stats.ts";

// Mix de mapa único: time A = a,b ; time B = c,d.
function mix(
  id: string,
  date: string,
  mapId: string,
  scoreA: number,
  scoreB: number,
  k: Record<string, [number, number]>,
  mvp: string | null = null,
) {
  const winner = scoreA === scoreB ? null : scoreA > scoreB ? "A" : "B";
  return {
    id,
    communityId: "x",
    name: id,
    scheduledAt: date,
    status: "finished",
    organizerIds: [],
    teams: [
      { side: "A", name: "A", captainId: null, playerIds: ["a", "b"] },
      { side: "B", name: "B", captainId: null, playerIds: ["c", "d"] },
    ],
    maps: [{ order: 1, mapId, scoreA, scoreB, winner }],
    stats: Object.entries(k).map(([playerId, [kills, deaths]]) => ({
      playerId,
      mapOrder: 1,
      side: playerId === "a" || playerId === "b" ? "A" : "B",
      kills,
      assists: 1,
      deaths,
    })),
    mvpPlayerId: mvp,
    twitchUrl: null,
    highlightIds: [],
  } as never;
}

const mixes = [
  mix("m1", "2026-10-01T23:00:00Z", "de_mirage", 13, 9, { a: [20, 10], b: [15, 12], c: [10, 15], d: [8, 18] }, "a"),
  mix("m2", "2026-10-08T23:00:00Z", "de_inferno", 7, 13, { a: [12, 16], b: [9, 15], c: [22, 9], d: [18, 11] }, "c"),
  mix("m3", "2026-10-15T23:00:00Z", "de_mirage", 8, 13, { a: [28, 14], b: [10, 16], c: [19, 15], d: [17, 17] }, "c"),
  // 2025 (fora da temporada) e um de 31/12 à noite em Brasília (ainda 2026).
  mix("old", "2025-12-20T23:00:00Z", "de_nuke", 13, 0, { a: [40, 0], b: [1, 1], c: [0, 20], d: [0, 20] }),
  mix("m4", "2027-01-01T02:30:00Z", "de_inferno", 13, 11, { a: [14, 12], b: [13, 13], c: [11, 14], d: [12, 13] }),
];
const history = [
  ["m1", "2026-10-01T23:00:00Z", 500, 520],
  ["m2", "2026-10-08T23:00:00Z", 520, 505],
  ["m3", "2026-10-15T23:00:00Z", 505, 495],
  ["m4", "2027-01-01T02:30:00Z", 495, 512],
  ["old", "2025-12-20T23:00:00Z", 480, 500],
].map(([mixId, date, eloBefore, eloAfter]) => ({
  playerId: "a",
  communityId: "x",
  mixId: mixId as string,
  date: date as string,
  eloBefore: eloBefore as number,
  eloAfter: eloAfter as number,
  result: "win" as const,
}));

const input: RecapInput = {
  year: 2026,
  players: ["a", "b", "c", "d"].map((id) => ({
    id,
    nickname: id.toUpperCase(),
    avatarUrl: null,
    steamId: null,
    createdAt: "",
  })),
  elos: new Map([
    ["a", 512],
    ["b", 480],
    ["c", 640],
    ["d", 560],
  ]),
  mixes,
  history,
  coringas: { m1: { ids: ["a"], pct: 30 }, m3: { ids: ["a"], pct: 25 }, old: { ids: ["a"], pct: 99 } },
  ranks: buildRanks(),
};

test("ano da temporada no horário de Brasília", () => {
  assert.equal(seasonYear("2027-01-01T02:30:00Z"), 2026);
  assert.equal(seasonYear("2027-01-01T03:00:00Z"), 2027);
});

test("números do jogador batem com o ranking (só a temporada)", () => {
  const r = buildPlayerRecap(input, "a")!;
  const season = mixes.filter((m: { id: string }) => m.id !== "old");
  assert.deepEqual(r.stats, aggregatePlayer("a", season));
  assert.equal(r.stats.mixes, 4);
  assert.deepEqual(r.results, ["win", "loss", "loss", "win"]);
  assert.equal(r.killsPerMix, Math.round((20 + 12 + 28 + 14) / 4));
  assert.equal(r.coringas, 2);
  assert.equal(r.presencePct, 0); // todos jogaram os 4
});

test("ELO: início, pico, maior subida e patentes", () => {
  const r = buildPlayerRecap(input, "a")!;
  assert.equal(r.elo.start, 500);
  assert.equal(r.elo.end, 512);
  assert.equal(r.elo.peak, 520);
  assert.equal(r.elo.peakDate, "2026-10-01T23:00:00Z");
  assert.deepEqual(r.elo.bestGain, { delta: 20, date: "2026-10-01T23:00:00Z" });
  assert.deepEqual(
    r.elo.series.map((p) => p.elo),
    [500, 520, 505, 495, 512],
  );
  assert.equal(r.rank!.peak.min, 520);
  assert.ok(r.rank!.lowest.rank <= r.rank!.current.rank && r.rank!.current.rank <= r.rank!.peak.rank);
  assert.ok(r.rank!.visited >= 2);
});

test("destaques: melhor jogo, mapa, dupla e carrasco", () => {
  const r = buildPlayerRecap(input, "a")!;
  assert.deepEqual(r.bestGame, {
    mapId: "de_mirage",
    date: "2026-10-15T23:00:00Z",
    kills: 28,
    deaths: 14,
    score: [8, 13],
    won: false,
  });
  assert.deepEqual(r.favoriteMap, { mapId: "de_mirage", played: 2, wins: 1 });
  assert.deepEqual(r.partner, { player: { id: "b", nickname: "B" }, together: 4, wins: 2 });
  // c e d venceram "a" 2 vezes em 4; empate: apelido.
  assert.deepEqual(r.nemesis, { player: { id: "c", nickname: "C" }, losses: 2, meetings: 4 });
});

test("quem não jogou na temporada não tem recap", () => {
  assert.equal(buildPlayerRecap({ ...input, mixes: [mixes[3]] }, "a"), null);
});

test("recap da liga", () => {
  const l = buildLeagueRecap(input);
  assert.equal(l.mixes, 4);
  assert.equal(l.players, 4);
  assert.deepEqual(l.top, { player: { id: "c", nickname: "C" }, elo: 640 });
  assert.deepEqual(l.mostMvps, { player: { id: "c", nickname: "C" }, value: 2 });
  assert.equal(l.bestKd!.player.id, "a"); // 74/52
  assert.deepEqual(l.mostCoringas, { player: { id: "a", nickname: "A" }, value: 2 });
  assert.deepEqual(l.biggestGain, { player: { id: "a", nickname: "A" }, value: 12 });
  assert.equal(l.topMap!.played, 2);
});
