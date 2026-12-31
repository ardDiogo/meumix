import { test } from "node:test";
import assert from "node:assert/strict";
import { allClassifiedVoted, captainsDecided, hasValidCaptainVote, mapCountOf } from "./mix-rules";

// 10 classificados; "bob" saiu do mix (não está mais na lista).
const classified = ["tm", "sergio", "beliz", "cyra", "wac", "zamora", "deto", "belo", "guh", "cypher"];

test("voto de capitão em quem saiu do mix não vale", () => {
  // TM votou em sergio e em bob: segue valendo (sergio está no mix).
  assert.equal(hasValidCaptainVote(["sergio", "bob"], classified), true);
  // Votou só em bob: precisa votar de novo.
  assert.equal(hasValidCaptainVote(["bob"], classified), false);
  assert.equal(hasValidCaptainVote([], classified), false);
});

test("a contagem ignora os votos em quem saiu", () => {
  const votes = classified.flatMap((voter) =>
    voter === "guh"
      ? [{ voter, candidate: "bob" }] // só em quem saiu
      : [
          { voter, candidate: voter === "beliz" ? "sergio" : "beliz" },
          { voter, candidate: "bob" },
        ],
  );
  // Guh ainda não tem voto válido: a votação não está completa.
  assert.equal(allClassifiedVoted(classified, votes), false);
  // Bob tem 10 votos, mas não conta: os capitães saem entre os classificados.
  const decided = captainsDecided(classified, votes);
  assert.ok(decided === null || !decided.includes("bob"));
  // Guh vota de novo em quem está no mix: completa.
  const fixed = [...votes.filter((v) => v.voter !== "guh"), { voter: "guh", candidate: "sergio" }];
  assert.equal(allClassifiedVoted(classified, fixed), true);
});

test("quantidade de mapas da agenda: 2 a 10, padrão 4 sem a coluna", () => {
  assert.equal(mapCountOf({ map_count: 3 }), 3);
  assert.equal(mapCountOf({ map_count: 10 }), 10);
  assert.equal(mapCountOf({ map_count: 2 }), 2);
  // Sem a migração 0076 (coluna ausente) ou valor fora da faixa: 4, como sempre foi.
  assert.equal(mapCountOf({}), 4);
  assert.equal(mapCountOf(null), 4);
  assert.equal(mapCountOf({ map_count: null }), 4);
  assert.equal(mapCountOf({ map_count: 1 }), 4);
  assert.equal(mapCountOf({ map_count: 11 }), 4);
});
