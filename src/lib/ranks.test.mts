import assert from "node:assert/strict";
import test from "node:test";
import { buildRanks, DEFAULT_RANK_MINS, parseRankMins, rankForElo, validateRankMins } from "./ranks.ts";

const ranks = buildRanks();

test("18 patentes contíguas de 0 ao teto, com imagem", () => {
  assert.equal(ranks.length, 18);
  assert.equal(ranks[0]!.min, 0);
  assert.equal(ranks.at(-1)!.max, 1600);
  for (let i = 1; i < ranks.length; i++) assert.equal(ranks[i]!.min, ranks[i - 1]!.max + 1);
  assert.match(ranks[13]!.image, /^\/patentes\/14\.webp\?v=\d+$/);
});

test("faixas aprovadas: patente de ELOs de exemplo", () => {
  const at = (e: number) => rankForElo(e, ranks).name;
  assert.equal(at(0), "Prata I");
  assert.equal(at(-5), "Prata I");
  assert.equal(at(199), "Prata I");
  assert.equal(at(200), "Prata II");
  assert.equal(at(666), "Ouro II");
  assert.equal(at(1086), "Águia I");
  assert.equal(at(1349), "Supremo");
  assert.equal(at(1350), "Global");
  assert.equal(at(1600), "Global");
});

test("distribuição aprovada (50 ELOs de 29/12): 1 a 5 jogadores por patente", () => {
  const elos = [
    91, 263, 266, 320, 330, 350, 350, 428, 430, 466, 470, 495, 611, 651, 660, 705, 721, 735, 753, 849, 880, 994, 1014,
    1019, 1034, 1051, 1151, 1378, 1432, 97, 323, 329, 385, 425, 493, 660, 660, 666, 677, 705, 752, 754, 775, 824, 991,
    1078, 1086, 1087, 1210, 1226,
  ];
  const counts = ranks.map((r) => elos.filter((e) => rankForElo(e, ranks).rank === r.rank).length);
  assert.deepEqual(counts, [2, 2, 4, 3, 3, 4, 1, 5, 3, 5, 1, 3, 2, 3, 4, 1, 2, 2]);
});

test("validação dos mínimos do admin", () => {
  assert.equal(validateRankMins([...DEFAULT_RANK_MINS]), null);
  assert.match(validateRankMins([1, ...DEFAULT_RANK_MINS.slice(1)])!, /começar em 0/);
  const dup = [...DEFAULT_RANK_MINS];
  dup[5] = dup[4]!;
  assert.match(validateRankMins(dup)!, /maior que/);
  const over = [...DEFAULT_RANK_MINS];
  over[17] = 1700;
  assert.match(validateRankMins(over)!, /teto/);
  assert.match(validateRankMins([0, 100])!, /18 patentes/);
  assert.match(validateRankMins([...DEFAULT_RANK_MINS.slice(0, 17), 1350.5])!, /inteiros/);
});

test("valor salvo inválido ou ausente: faixas padrão", () => {
  assert.deepEqual(parseRankMins(null), [...DEFAULT_RANK_MINS]);
  assert.deepEqual(parseRankMins("{lixo"), [...DEFAULT_RANK_MINS]);
  assert.deepEqual(parseRankMins("[0,1,2]"), [...DEFAULT_RANK_MINS]);
  const custom = DEFAULT_RANK_MINS.map((v, i) => (i === 17 ? 1400 : v));
  assert.deepEqual(parseRankMins(JSON.stringify(custom)), custom);
});
