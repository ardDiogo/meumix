import { test } from "node:test";
import assert from "node:assert/strict";
import { compareTeams, paceOf, teamProfile, type PickProfile } from "./pick-profile";

const prof = (o: number, t: number, c: number, s: number, u: number) => ({
  opening: o,
  trading: t,
  closing: c,
  sniping: s,
  utility: u,
});
const DB: Record<string, PickProfile | null> = {
  zeca: { profile: prof(1.3, 0.8, 1.4, 0.4, 0.9), maps: 12 },
  tuca: { profile: prof(1.2, 1.1, 1.0, 0.9, 0.9), maps: 8 },
  dizz: { profile: prof(0.9, 1.2, 1.0, 0.4, 1.1), maps: 10 },
  juninho: { profile: prof(1.0, 1.0, 1.0, 1.5, 0.8), maps: 6 },
  novato: { profile: prof(2, 2, 2, 2, 2), maps: 2 },
  lulu: null,
};
const of = (id: string) => DB[id];

test("média do time só com quem tem 5 mapas ou mais", () => {
  const t = teamProfile(["zeca", "tuca", "novato", "lulu"], of);
  assert.equal(t.withProfile, 2);
  assert.equal(t.size, 4);
  assert.equal(Math.round(t.profile!.opening * 100) / 100, 1.25);
  assert.deepEqual(t.awpers, []);
  assert.equal(teamProfile(["lulu"], of).profile, null);
});

test("frases: time agressivo, estrutura, quem fecha e AWPer", () => {
  const a = teamProfile(["zeca", "tuca"], of);
  const b = teamProfile(["dizz", "juninho"], of);
  assert.ok(paceOf(a.profile!) > paceOf(b.profile!));
  const facts = compareTeams(a, b);
  assert.deepEqual(
    facts.map((f) => [f.kind, f.side]),
    [
      ["pace", "a"],
      ["structure", "b"],
      ["closing", "a"],
      ["awp", "b"],
    ],
  );
  // Times iguais: mesmo ritmo, sem as outras frases, nenhum AWPer.
  assert.deepEqual(
    compareTeams(a, a).map((f) => [f.kind, f.side]),
    [
      ["pace", null],
      ["awp", null],
    ],
  );
  assert.deepEqual(compareTeams(a, teamProfile(["lulu"], of)), []);
});
