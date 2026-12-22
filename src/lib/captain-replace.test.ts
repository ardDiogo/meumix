import { test } from "node:test";
import assert from "node:assert/strict";
import { pickReplacementCaptain, replacementPool } from "./captain-replace";

const p = (id: string, level: number, elo: number) => ({ id, level, elo });

test("maior nível vira capitão; empate no nível: maior ELO; empate total: inscrito primeiro", () => {
  assert.equal(pickReplacementCaptain([p("x", 6, 700), p("y", 8, 754), p("z", 7, 991)]), "y");
  assert.equal(pickReplacementCaptain([p("x", 8, 754), p("y", 8, 775)]), "y");
  assert.equal(pickReplacementCaptain([p("x", 8, 775), p("y", 8, 775)]), "x");
  assert.equal(pickReplacementCaptain([]), null);
});

test("sem time tirado: todos os classificados menos o capitão que ficou", () => {
  // capB saiu (não está mais entre os classificados); o reserva subiu.
  const cls = ["capA", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "x", "reserva"];
  const pool = replacementPool({
    classified: cls,
    team: ["capB"],
    otherTeam: ["capA"],
    gone: "capB",
    stay: "capA",
    teamsDone: false,
  });
  assert.deepEqual(pool, cls.slice(1));
});

test("time tirado: só o time de quem saiu, com o reserva que subiu", () => {
  const team = ["capB", "p2", "p4", "p6", "p7"];
  const other = ["capA", "p1", "p3", "p5", "x"];
  const cls = ["capA", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "x", "reserva"];
  const pool = replacementPool({
    classified: cls,
    team,
    otherTeam: other,
    gone: "capB",
    stay: "capA",
    teamsDone: true,
  });
  assert.deepEqual(pool, ["p2", "p4", "p6", "p7", "reserva"]);
});

test("seleção em andamento: só quem já foi escolhido para o time de quem saiu", () => {
  const cls = ["capA", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "x", "reserva"];
  const pool = replacementPool({
    classified: cls,
    team: ["capB", "p2"],
    otherTeam: ["capA", "p1", "p3"],
    gone: "capB",
    stay: "capA",
    teamsDone: false,
  });
  assert.deepEqual(pool, ["p2"]);
});
