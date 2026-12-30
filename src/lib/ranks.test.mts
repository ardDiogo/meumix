import assert from "node:assert/strict";
import test from "node:test";
import { buildRanks, DEFAULT_RANK_MINS, parseRankMins, rankForElo, validateRankMins } from "./ranks.ts";

const ranks = buildRanks();

test("20 patentes contíguas de 0 ao teto, com imagem", () => {
  assert.equal(ranks.length, 20);
  assert.equal(ranks[0]!.min, 0);
  assert.equal(ranks.at(-1)!.max, 1600);
  for (let i = 1; i < ranks.length; i++) assert.equal(ranks[i]!.min, ranks[i - 1]!.max + 1);
  assert.equal(ranks[13]!.image, "/patentes/14.webp");
  assert.equal(ranks[19]!.image, "/patentes/20.webp");
});

test("faixas aprovadas: patente de ELOs de exemplo", () => {
  const at = (e: number) => rankForElo(e, ranks).name;
  assert.equal(at(0), "Prata I");
  assert.equal(at(-5), "Prata I");
  assert.equal(at(149), "Prata I");
  assert.equal(at(150), "Prata II");
  assert.equal(at(666), "Ouro II");
  assert.equal(at(1086), "Xerife");
  assert.equal(at(1359), "Supremo I");
  assert.equal(at(1360), "Supremo II");
  assert.equal(at(1499), "Global");
  assert.equal(at(1500), "Global Elite");
  assert.equal(at(1600), "Global Elite");
});

test("distribuição dos 50 ELOs de 29/12 nas faixas novas", () => {
  const elos = [
    91, 263, 266, 320, 330, 350, 350, 428, 430, 466, 470, 495, 611, 651, 660, 705, 721, 735, 753, 849, 880, 994, 1014,
    1019, 1034, 1051, 1151, 1378, 1432, 97, 323, 329, 385, 425, 493, 660, 660, 666, 677, 705, 752, 754, 775, 824, 991,
    1078, 1086, 1087, 1210, 1226,
  ];
  const counts = ranks.map((r) => elos.filter((e) => rankForElo(e, ranks).rank === r.rank).length);
  assert.deepEqual(counts, [2, 0, 6, 6, 4, 0, 2, 8, 5, 2, 1, 2, 5, 2, 2, 1, 0, 1, 1, 0]);
});

test("validação dos mínimos do admin", () => {
  assert.equal(validateRankMins([...DEFAULT_RANK_MINS]), null);
  assert.match(validateRankMins([1, ...DEFAULT_RANK_MINS.slice(1)])!, /começar em 0/);
  const dup = [...DEFAULT_RANK_MINS];
  dup[5] = dup[4]!;
  assert.match(validateRankMins(dup)!, /maior que/);
  const over = [...DEFAULT_RANK_MINS];
  over[19] = 1700;
  assert.match(validateRankMins(over)!, /teto/);
  assert.match(validateRankMins([0, 100])!, /20 patentes/);
  assert.match(validateRankMins([...DEFAULT_RANK_MINS.slice(0, 19), 1500.5])!, /inteiros/);
});

test("valor salvo inválido ou ausente: faixas padrão", () => {
  assert.deepEqual(parseRankMins(null), [...DEFAULT_RANK_MINS]);
  assert.deepEqual(parseRankMins("{lixo"), [...DEFAULT_RANK_MINS]);
  assert.deepEqual(parseRankMins("[0,1,2]"), [...DEFAULT_RANK_MINS]);
  // As 18 faixas antigas salvas no admin não valem mais: voltam as 20 padrão.
  const old18 = [0, 200, 300, 350, 400, 450, 520, 620, 670, 720, 760, 820, 900, 1000, 1050, 1100, 1200, 1350];
  assert.deepEqual(parseRankMins(JSON.stringify(old18)), [...DEFAULT_RANK_MINS]);
  const custom = DEFAULT_RANK_MINS.map((v, i) => (i === 19 ? 1550 : v));
  assert.deepEqual(parseRankMins(JSON.stringify(custom)), custom);
});
