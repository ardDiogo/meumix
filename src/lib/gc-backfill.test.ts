import { test } from "node:test";
import assert from "node:assert/strict";
import type { GcMapStored } from "./gc-api";
import { gcBackfillBookmarklet, gcBackfillUrl, mergeDetail, needsDetail, parseBackfillPayload } from "./gc-backfill";

const player = (gcId: string, extra: object = {}) => ({ gcId, nick: gcId, ...extra }) as GcMapStored["players"][number];
const map = (players: GcMapStored["players"]) =>
  ({
    gcMatchId: "28445691",
    mapId: "de_mirage",
    scoreA: 13,
    scoreB: 11,
    rounds: [],
    players,
    clips: [],
  }) as GcMapStored;

const solo = { t: 22.3, ct: 25.8, tRounds: 12, ctRounds: 12, kills: 7 };
const hits = { shots: 418, head: 13, chest: 28, stomach: 25, arms: 10, legs: 9 };

test("payload do botão: só ids e jogadores válidos; sem o dado na GC, null", () => {
  const r = parseBackfillPayload({
    v: 2,
    falhou: 2,
    maps: {
      "28445691": {
        "106134": [22.3, 25.8, 7, 12, 12, 418, 13, 28, 25, 10, 9],
        "20844": [null, null, null, null, null, null, null, null, null, null, null],
        x: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
        "1": [1, 2],
      },
      bad: {},
    },
  });
  assert.equal(r!.failed, 2);
  assert.deepEqual([...r!.data.keys()], ["28445691"]);
  assert.deepEqual(Object.fromEntries(r!.data.get("28445691")!), {
    "106134": { solo, hits },
    "20844": { solo: null, hits: null },
  });
  assert.equal(parseBackfillPayload({ v: 1, maps: {} }), null);
});

test("mergeDetail só preenche o que nunca veio e não mexe no resto", () => {
  const m = map([player("1"), player("2", { solo: { ...solo, kills: 1 }, hits: null }), player("3"), player("4")]);
  assert.equal(needsDetail(m), true);
  const detail = new Map([
    ["1", { solo, hits }],
    ["2", { solo: { ...solo, kills: 99 }, hits }],
    ["3", { solo: null, hits: null }],
  ]);
  const next = mergeDetail(m, detail)!;
  assert.deepEqual(next.players[0], { ...m.players[0], solo, hits });
  assert.equal(next.players[1], m.players[1]); // já tinha (até o null): não troca
  assert.deepEqual(next.players[2], { ...m.players[2], solo: null, hits: null }); // a GC não tem: não pede de novo
  assert.equal(next.players[3], m.players[3]); // a GC não mandou
  assert.deepEqual({ ...next, players: [] }, { ...m, players: [] });
  assert.equal(m.players[0]!.solo, undefined); // o original não muda
  assert.equal(mergeDetail(next, detail), null); // segunda vez: nada a fazer
  assert.equal(needsDetail({ ...next, players: next.players.slice(0, 3) }), false);
});

test("botão e link do lote", () => {
  assert.equal(gcBackfillUrl(["1", "x", "2"]), "https://gamersclub.com.br/#meumix=1,2");
  const code = decodeURIComponent(gcBackfillBookmarklet("https://meumix.app.br").slice("javascript:".length));
  assert.match(code, /meumix=\(\[\\d,\]\+\)/);
  assert.match(code, /https:\/\/meumix\.app\.br\/admin\/detalhes-gc/);
  assert.doesNotThrow(() => new Function(code));
});

test("o botão lê o formato real da GC", async () => {
  // Executa o trecho do botão que monta o jogador compacto, com um jogador no formato da GC.
  const code = decodeURIComponent(gcBackfillBookmarklet("https://meumix.app.br").slice("javascript:".length));
  const body = /var o=\{\};Object\.keys\(ps\)\.forEach\(function\(k\)\{(.*?)\}\);out/.exec(code)![1]!;
  const n = /var n=(function\(v\)\{.*?\});/.exec(code)![1]!;
  const run = new Function("ps", `var o={},n=${n};Object.keys(ps).forEach(function(k){${body}});return o`) as (
    ps: unknown,
  ) => Record<string, unknown>;
  const o = run({
    "106134": {
      row: { solo: { isolatedT: 22.30443974630021, isolatedCt: 25.816993464052292, kills: 7, killsPerRound: 0.29 } },
      details: {
        solo: { t: { rounds: 12, isolated: 22.3, kills: 4 }, ct: { rounds: 12, isolated: 25.8, kills: 3 } },
        aim: { shots: 418, hits: { head: 13, chest: 28, stomach: 25, arms: 10, legs: 9 } },
      },
    },
    "1": { row: {}, details: {} },
  });
  const r = parseBackfillPayload({ v: 2, maps: { "28445691": o } })!;
  assert.deepEqual(r.data.get("28445691")!.get("106134"), { solo, hits });
  assert.deepEqual(r.data.get("28445691")!.get("1"), { solo: null, hits: null });
});
