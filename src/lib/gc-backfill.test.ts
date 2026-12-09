import { test } from "node:test";
import assert from "node:assert/strict";
import type { GcMapStored } from "./gc-api";
import { gcBackfillBookmarklet, gcBackfillUrl, mergeExtras, needsExtras, parseBackfillPayload } from "./gc-backfill";
import { parseProfile } from "./gc-profile";

const core = { opening: 1, trading: 1, closing: 0.4, sniping: 0.4, utility: 1 };
const player = (gcId: string, profile: object | null) => ({ gcId, nick: gcId, profile }) as GcMapStored["players"][number];
const map = (players: GcMapStored["players"]) =>
  ({ gcMatchId: "28445691", mapId: "de_mirage", scoreA: 13, scoreB: 11, rounds: [], players, clips: [] }) as GcMapStored;

test("o Lurking da GC vem como `solo`", () => {
  // Trecho real da GC (partida 28445691).
  const p = parseProfile({ ...core, fragging: 1.4019661479207373, solo: 1.1480770241056013 });
  assert.equal(p!.fragging, 1.402);
  assert.equal(p!.lurking, 1.148);
});

test("payload do botão: só ids e eixos válidos", () => {
  const r = parseBackfillPayload({
    v: 1,
    falhou: 2,
    maps: { "28445691": { "106134": { fragging: 1.4, solo: 1.15 }, x: { fragging: 1 }, "1": { fragging: "a" } }, bad: {} },
  });
  assert.equal(r!.failed, 2);
  assert.deepEqual([...r!.data.keys()], ["28445691"]);
  assert.deepEqual(Object.fromEntries(r!.data.get("28445691")!), { "106134": { fragging: 1.4, lurking: 1.15 } });
  assert.equal(parseBackfillPayload({ v: 2, maps: {} }), null);
});

test("mergeExtras só acrescenta o que falta e não mexe no resto", () => {
  const m = map([
    player("1", { ...core }),
    player("2", { ...core, fragging: 0.9, lurking: 0.8 }),
    player("3", null),
    player("4", { ...core }),
  ]);
  assert.equal(needsExtras(m), true);
  const extras = new Map([
    ["1", { fragging: 1.2, lurking: 1.1 }],
    ["2", { fragging: 5, lurking: 5 }],
    ["3", { fragging: 1, lurking: 1 }],
  ]);
  const next = mergeExtras(m, extras)!;
  assert.deepEqual(next.players[0]!.profile, { ...core, fragging: 1.2, lurking: 1.1 });
  assert.equal(next.players[1], m.players[1]); // já tinha: não troca
  assert.equal(next.players[2]!.profile, null); // sem radar: não cria
  assert.equal(next.players[3], m.players[3]); // a GC não mandou
  assert.deepEqual({ ...next, players: [] }, { ...m, players: [] });
  assert.equal(m.players[0]!.profile!.fragging, undefined); // o original não muda
  assert.equal(mergeExtras(next, extras), null); // segunda vez: nada a fazer
});

test("botão e link do lote", () => {
  assert.equal(gcBackfillUrl(["1", "x", "2"]), "https://gamersclub.com.br/#meumix=1,2");
  const code = decodeURIComponent(gcBackfillBookmarklet("https://meumix.app.br").slice("javascript:".length));
  assert.match(code, /meumix=\(\[\\d,\]\+\)/);
  assert.match(code, /https:\/\/meumix\.app\.br\/admin\/perfil-gc/);
  assert.doesNotThrow(() => new Function(code));
});
