import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGcPayload, storeGcMap } from "./gc-api";
import { aggregateGc } from "./gc-analysis";
import {
  averageProfiles,
  countArchetypes,
  mergeProfiles,
  playerProfileView,
  parseArchetype,
  parseProfile,
  profileLean,
  profileStyle,
} from "./gc-profile";

const P = { opening: 1.07, trading: 1.039, closing: 1.151, sniping: 1.531, utility: 0.807 };

test("lê o perfil e o selo da GC; ignora o que vier incompleto", () => {
  assert.deepEqual(parseProfile({ ...P, extra: 9 }), P);
  assert.equal(parseProfile({ ...P, sniping: null }), null);
  assert.equal(parseProfile({ ...P, utility: "x" }), null);
  assert.equal(parseProfile(null), null);
  assert.equal(parseProfile([1, 2]), null);
  assert.equal(parseArchetype({ key: "ice_cold", tier: "prestige" }), "ice_cold");
  assert.equal(parseArchetype({ key: "<b>" }), null);
  assert.equal(parseArchetype(null), null);
});

test("junta mapas pela média ponderada dos rounds e ignora mapas sem perfil", () => {
  const a = { opening: 1, trading: 1, closing: 0.4, sniping: 0.4, utility: 1.2 };
  const b = { opening: 1.6, trading: 0.7, closing: 1, sniping: 1, utility: 0.6 };
  const m = mergeProfiles([
    { profile: a, rounds: 30 },
    { profile: b, rounds: 10 },
    { profile: null, rounds: 24 },
  ]);
  assert.equal(m.maps, 2);
  assert.equal(m.rounds, 40);
  assert.deepEqual(m.profile, { opening: 1.15, trading: 0.925, closing: 0.55, sniping: 0.55, utility: 1.05 });
  assert.deepEqual(mergeProfiles([{ profile: null, rounds: 20 }]), { profile: null, maps: 0, rounds: 0 });
});

test("estilo: o eixo mais alto a partir de 1,15; senão equilibrado", () => {
  assert.deepEqual(profileStyle(P), { axis: "sniping", label: "AWPer" });
  assert.deepEqual(profileStyle({ ...P, sniping: 1.1, closing: 1.1 }), { axis: null, label: "Equilibrado" });
  assert.deepEqual(averageProfiles([P, P]), P);
  assert.equal(averageProfiles([]), null);
  assert.deepEqual(countArchetypes(["mvp", null, "x_ray", "mvp"]), [
    { key: "mvp", count: 2 },
    { key: "x_ray", count: 1 },
  ]);
});

test("a importação guarda o perfil e a soma do mix traz o radar", () => {
  const player = (team: string, profile: unknown, archetype: unknown) => ({
    team,
    row: { general: { rating: 1 } },
    profile,
    archetype,
  });
  const stats = {
    status: "pronto",
    scoreboard: { "1": { kills: 10 }, "2": { kills: 5 } },
    players: { "1": player("A", P, { key: "mvp" }), "2": player("B", null, null) },
    rounds: [{ winnerTeam: "A", scoreA: 13, scoreB: 11 }],
  };
  const r = parseGcPayload({ v: 1, id: "1", stats, highlights: null });
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.deepEqual(r.map.players[0]!.profile, P);
  assert.equal(r.map.players[0]!.archetype, "mvp");
  assert.equal(r.map.players[1]!.profile, null);
  const stored = storeGcMap(r.map, "mirage", false, (id) => (id === "1" ? "u1" : null));
  const line = aggregateGc([stored, stored]).find((l) => l.userId === "u1")!;
  assert.deepEqual(line.profile, P);
  assert.equal(line.profileMaps, 2);
  assert.deepEqual(line.archetypes, ["mvp", "mvp"]);
});

test("perfil do jogador: só os mixes escolhidos, selos e os últimos mixes em ordem", () => {
  const a = { opening: 1, trading: 1, closing: 1, sniping: 1, utility: 1 };
  const b = { opening: 1.4, trading: 1, closing: 1, sniping: 1, utility: 1 };
  const maps = [
    { matchId: "m1", rounds: 20, profile: a, archetype: "mvp" },
    { matchId: "m1", rounds: 20, profile: b, archetype: null },
    { matchId: "m2", rounds: 24, profile: b, archetype: "mvp" },
    { matchId: "m3", rounds: 24, profile: null, archetype: null },
    { matchId: "fora", rounds: 24, profile: a, archetype: "ace" },
  ];
  // Do mais novo para o mais antigo.
  const v = playerProfileView(maps, ["m3", "m2", "m1"]);
  assert.equal(v.maps, 3);
  assert.equal(v.mixes, 2);
  assert.equal(v.profile!.opening, Math.round(((1 * 20 + 1.4 * 20 + 1.4 * 24) / 64) * 1000) / 1000);
  assert.deepEqual(v.archetypes, [{ key: "mvp", count: 2 }]);
  assert.deepEqual(
    v.recent.map((r) => [r.matchId, r.profile.opening]),
    [
      ["m1", 1.2],
      ["m2", 1.4],
    ],
  );
  assert.equal(playerProfileView(maps, []).profile, null);
});

test("tendência: o eixo mais alto, mesmo abaixo de 1,15", () => {
  const eq = { opening: 1.01, trading: 0.92, closing: 0.61, sniping: 0.8, utility: 0.81 };
  assert.equal(profileStyle(eq).label, "Equilibrado");
  assert.equal(profileLean(eq), "opening");
  assert.equal(profileLean(P), "sniping");
  // Empate: o primeiro eixo, como no estilo.
  assert.equal(profileLean({ opening: 1, trading: 1, closing: 1, sniping: 1, utility: 1 }), "opening");
});
