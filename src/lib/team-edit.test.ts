import { test } from "node:test";
import assert from "node:assert/strict";
import { teamEditChanges, teamEditError } from "./team-edit";

const classified = ["ca", "cb", "p1", "p2", "p3", "p4", "p5", "p6", "p7", "p8"];
const ok = {
  teamA: ["ca", "p1", "p2", "p3", "p4"],
  teamB: ["cb", "p5", "p6", "p7", "p8"],
  captainA: "ca",
  captainB: "cb",
  classified,
};

test("divisão válida passa", () => assert.equal(teamEditError(ok), null));

test("capitão fora do 1º lugar ou do próprio time é recusado", () => {
  assert.match(teamEditError({ ...ok, teamA: ["p1", "ca", "p2", "p3", "p4"] })!, /capitão/);
  assert.match(
    teamEditError({ ...ok, teamA: ["cb", "p1", "p2", "p3", "p4"], teamB: ["ca", "p5", "p6", "p7", "p8"] })!,
    /capitão/,
  );
});

test("repetido, fora da lista, faltando ou desequilibrado é recusado", () => {
  assert.match(teamEditError({ ...ok, teamB: ["cb", "p1", "p6", "p7", "p8"] })!, /dois times/);
  assert.match(teamEditError({ ...ok, teamB: ["cb", "x", "p6", "p7", "p8"] })!, /classificados/);
  assert.match(teamEditError({ ...ok, teamB: ["cb", "p6", "p7", "p8"] })!, /Todos/);
  assert.match(
    teamEditError({ ...ok, teamA: ["ca", "p1", "p2", "p3", "p4", "p5"], teamB: ["cb", "p6", "p7", "p8"] })!,
    /mesmo número/,
  );
});

test("lista quem mudou de lado", () => {
  const moves = teamEditChanges(
    { a: ok.teamA, b: ok.teamB },
    { a: ["ca", "p5", "p2", "p3", "p4"], b: ["cb", "p1", "p6", "p7", "p8"] },
  );
  assert.deepEqual(moves, [
    { id: "p5", from: "B", to: "A" },
    { id: "p1", from: "A", to: "B" },
  ]);
});
