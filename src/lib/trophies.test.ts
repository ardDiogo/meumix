import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mvpMedal, podiumTrophies, trophyCounts, trophySeason } from "./trophies";

const c = { id: "c1", slug: "copa", name: "Copa", status: "finished", startsOn: "2027-01-04", endsOn: "2027-02-08" };
const teams = ["a", "b", "c", "d"].map((id) => ({ id, name: `Time ${id}`, color: "#fff", captainId: `cap-${id}` }));
const players = teams.flatMap((t) => [1, 2].map((k) => ({ userId: `${t.id}${k}`, teamId: t.id })));

describe("podiumTrophies", () => {
  it("ouro, prata e bronze para os três primeiros, com todos do time", () => {
    const r = podiumTrophies(c, ["b", "a", "d", "c"], teams, players);
    assert.deepEqual(
      r.map((t) => [t.place, t.teamId]),
      [
        [1, "b"],
        [2, "a"],
        [3, "d"],
      ],
    );
    assert.deepEqual(r[0]!.playerIds.sort(), ["b1", "b2", "cap-b"]);
    assert.equal(r[0]!.date, "2027-02-08");
  });
  it("campeonato não finalizado: nenhum troféu", () =>
    assert.equal(podiumTrophies({ ...c, status: "playoffs" }, ["b", "a", "d"], teams, players).length, 0));
  it("colocação ainda indefinida: só os lugares definidos", () =>
    assert.deepEqual(
      podiumTrophies(c, ["b", "a", null], teams, players).map((t) => t.place),
      [1, 2],
    ));
  it("capitão sem time marcado na lista entra do mesmo jeito, sem repetir", () => {
    const r = podiumTrophies(c, ["a"], teams, [...players, { userId: "cap-a", teamId: "a" }]);
    assert.deepEqual(r[0]!.playerIds.sort(), ["a1", "a2", "cap-a"]);
  });
});

describe("temporada e contagem", () => {
  it("mês pela data", () => assert.deepEqual(trophySeason("2027-02-08"), { year: 2027, month: 1 }));
  it("sem data", () => assert.equal(trophySeason(null), null));
  it("contagem por metal", () =>
    assert.deepEqual(trophyCounts([{ place: 1 }, { place: 1 }, { place: 3 }]), { 1: 2, 2: 0, 3: 1 }));
});

describe("mvpMedal", () => {
  it("MVP de campeonato finalizado ganha a medalha", () =>
    assert.deepEqual(mvpMedal(c, { userId: "u1", rating: 1.3 }), {
      championshipId: "c1",
      slug: "copa",
      championship: "Copa",
      date: "2027-02-08",
      userId: "u1",
      rating: 1.3,
    }));
  it("sem MVP, convidado ou campeonato não finalizado: sem medalha", () => {
    assert.equal(mvpMedal(c, null), null);
    assert.equal(mvpMedal(c, { userId: null, rating: 1 }), null);
    assert.equal(mvpMedal({ ...c, status: "running" }, { userId: "u1", rating: 1 }), null);
  });
});
