import { test } from "node:test";
import assert from "node:assert/strict";
import type { GcMapStored } from "./gc-api";
import { mergeBackfill, needsBackfill, parseBackfillPayload, profileBackfillBookmarklet } from "./gc-profile-backfill";

const P = { opening: 1.07, trading: 1.039, closing: 1.151, sniping: 1.531, utility: 0.807 };
const arr = [1.07, 1.039, 1.151, 1.531, 0.807];

test("o botão leva só IDs válidos e volta para a página de perfis", () => {
  const code = decodeURIComponent(
    profileBackfillBookmarklet("https://meumix.app.br", ["123", "x'); alert(1)//", "456"]),
  );
  assert.ok(code.startsWith("javascript:"));
  assert.ok(code.includes('["123","456"]'));
  assert.ok(!code.includes("alert(1)"));
  assert.ok(code.includes("https://meumix.app.br/admin/importar-gc/perfis"));
});

test("lê o resultado: radar, selo, partidas sem dados e lixo", () => {
  const m = parseBackfillPayload({
    v: 1,
    r: {
      "100": { "11": [arr, "mvp"], "22": [0, 0], abc: [arr, 0] },
      "200": 0,
      "300": { "33": [[1, 2], "<b>"] },
      x9: { "11": [arr, 0] },
    },
  })!;
  assert.deepEqual([...m.keys()], ["100", "200", "300"]);
  assert.deepEqual(m.get("100"), {
    "11": { profile: P, archetype: "mvp" },
    "22": { profile: null, archetype: null },
  });
  assert.equal(m.get("200"), null);
  assert.equal(m.get("300"), null); // radar incompleto: sem dados
  assert.equal(parseBackfillPayload({ v: 2, r: {} }), null);
  assert.equal(parseBackfillPayload("x"), null);
});

const stored = (): GcMapStored =>
  ({
    gcMatchId: "100",
    mapId: "mirage",
    scoreA: 13,
    scoreB: 11,
    rounds: [],
    clips: [],
    players: [
      { gcId: "11", nick: "a", k: 20, team: "A", userId: "u1" },
      { gcId: "22", nick: "b", k: 10, team: "B", userId: "u2", profile: { ...P, opening: 2 }, archetype: "ace" },
      { gcId: "33", nick: "c", k: 5, team: "B", userId: null },
    ],
  }) as unknown as GcMapStored;

test("acrescenta só o que falta, mantém o resto e marca como conferido", () => {
  const found = parseBackfillPayload({ v: 1, r: { "100": { "11": [arr, "mvp"], "22": [arr, "x_ray"] } } })!.get("100")!;
  const { data, filled } = mergeBackfill(stored(), found);
  assert.equal(filled, 1);
  assert.equal(data.profileChecked, true);
  assert.deepEqual(data.players[0], {
    gcId: "11",
    nick: "a",
    k: 20,
    team: "A",
    userId: "u1",
    profile: P,
    archetype: "mvp",
  });
  // Quem já tinha radar fica como estava.
  assert.deepEqual(data.players[1], stored().players[1]);
  assert.deepEqual(data.players[2], stored().players[2]);
  assert.equal(data.scoreA, 13);
  // Sem dados na GC: só a marca.
  const none = mergeBackfill(stored(), null);
  assert.equal(none.filled, 0);
  assert.deepEqual(none.data.players, stored().players);
  assert.equal(none.data.profileChecked, true);
});

test("quem ainda precisa ser completado", () => {
  assert.equal(needsBackfill({ gc_match_id: "100", p0: null, checked: null }), true);
  assert.equal(needsBackfill({ gc_match_id: "100", p0: P, checked: null }), false);
  assert.equal(needsBackfill({ gc_match_id: "100", p0: null, checked: true }), false);
  assert.equal(needsBackfill({ gc_match_id: null, p0: null, checked: null }), false);
});
