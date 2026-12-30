/** Testes das rivalidades: `npm run test:rivalidades`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeRivalries } from "./rivalries.ts";
import type { Mix } from "../types/domain.ts";

let n = 0;
function mix(winner: "A" | "B" | null, a: string[], b: string[]): Mix {
  n++;
  return {
    id: `m${n}`,
    communityId: "c",
    name: `Mix ${n}`,
    scheduledAt: `2026-12-${String(n).padStart(2, "0")}T22:00:00.000Z`,
    status: "finished",
    organizerIds: [],
    teams: [
      { side: "A", name: "A", captainId: a[0], playerIds: a },
      { side: "B", name: "B", captainId: b[0], playerIds: b },
    ],
    maps: [{ order: 1, mapId: "de_mirage", scoreA: 13, scoreB: 5, winner }],
    stats: [],
    mvpPlayerId: null,
    twitchUrl: null,
    highlightIds: [],
  };
}
const get = (rs: ReturnType<typeof computeRivalries>, k: string) => rs.find((r) => r.kind === k);

describe("computeRivalries", () => {
  it("carrasco, freguês, parceiro e pé-frio com mínimo de 3 mixes", () => {
    const ms = [
      // eu + p contra c: perco para c 3 vezes, ganho 1
      mix("B", ["eu", "p"], ["c", "f"]),
      mix("B", ["eu", "p"], ["c", "f"]),
      mix("B", ["eu", "q"], ["c", "f"]),
      mix("A", ["eu", "p"], ["c", "x"]),
      // freguês f: ganho de f 3 vezes (soma 3 vitórias, 3 derrotas acima)
      mix("A", ["eu", "p"], ["f", "y"]),
      mix("A", ["eu", "p"], ["f", "y"]),
      mix("A", ["eu", "p"], ["f", "y"]),
      // pé-frio q: perco 2 com ele (já 1 acima)
      mix("B", ["eu", "q"], ["z", "w"]),
      mix("B", ["eu", "q"], ["z", "w"]),
    ];
    const rs = computeRivalries("eu", ms);
    assert.equal(get(rs, "carrasco")?.playerId, "c");
    assert.equal(get(rs, "carrasco")?.wins, 1);
    assert.equal(get(rs, "carrasco")?.losses, 3);
    assert.equal(get(rs, "fregues")?.playerId, "y");
    assert.equal(get(rs, "parceiro")?.playerId, "p");
    assert.equal(get(rs, "parceiro")?.games, 6);
    assert.equal(get(rs, "pefrio")?.playerId, "q");
    assert.deepEqual(get(rs, "pefrio")?.recent, ["loss", "loss", "loss"]);
  });

  it("sem mínimo de mixes ou sem lado negativo, não aparece", () => {
    const ms = [mix("A", ["eu"], ["c"]), mix("B", ["eu"], ["c"])];
    assert.deepEqual(computeRivalries("eu", ms), []);
  });

  it("respeita quem pode aparecer e ignora mixes sem o jogador", () => {
    const ms = [mix("B", ["eu"], ["g"]), mix("B", ["eu"], ["g"]), mix("B", ["eu"], ["g"]), mix("A", ["x"], ["y"])];
    assert.deepEqual(
      computeRivalries("eu", ms, (id) => id !== "g"),
      [],
    );
    assert.equal(computeRivalries("eu", ms)[0]?.playerId, "g");
  });
});
