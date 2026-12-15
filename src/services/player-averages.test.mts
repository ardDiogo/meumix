/**
 * Médias dos jogadores (Desempenho no mix): a função `player_averages_before` do banco
 * (migração 0069, média dos mixes anteriores) dá o mesmo resultado da conta em JavaScript,
 * e o 1º do "Geral" com ela é o Coringa calculado em JavaScript (src/lib/coringa.ts). Os dados vêm de um Postgres descartável com ~3 anos de volume (scripts/perf-db.sh);
 * sem ele, este teste é pulado.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;
mock.module(url("lib/supabase/server.ts"), { namedExports: { createSupabaseServerClient: async () => null } });
mock.module(url("lib/supabase/admin.ts"), { namedExports: { createSupabaseAdminClient: () => null } });
mock.module(url("services/avatars.ts"), { namedExports: { profileAvatars: async () => new Map() } });

const { averagesFromRows, averagesFromRpc } = await import(url("services/match-report.ts"));
const { coringaShown } = await import(url("lib/coringa.ts"));
const { overall } = await import(url("lib/performance.ts"));
const file = process.env.AVERAGES_FIXTURE;
const cases: any[] = file ? JSON.parse(readFileSync(file, "utf8")) : [];
const historyFile = process.env.HISTORY_FIXTURE;

const close = (a: number | null, b: number | null, what: string) => {
  if (a == null || b == null) return assert.equal(a, b, what);
  assert.ok(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)), `${what}: ${a} ≠ ${b}`);
};

test("função do banco = conta em JavaScript (40 mixes, ~3 anos de dados)", { skip: !file }, () => {
  assert.ok(cases.length >= 30, `poucos casos: ${cases.length}`);
  let players = 0;
  for (const c of cases) {
    const js = averagesFromRows(c.records ?? [], c.gc ?? [], c.users);
    const sql = averagesFromRpc(c.rpc ?? []);
    assert.deepEqual(Object.keys(sql).sort(), Object.keys(js).sort(), `jogadores do mix ${c.matchId}`);
    for (const id of Object.keys(js)) {
      const a = js[id];
      const b = sql[id];
      assert.equal(b.mixes, a.mixes, "partidas");
      for (const k of ["kdr", "adr", "fk", "kast", "rating", "swing"]) close(b[k], a[k], `${k} de ${id}`);
      players++;
    }
  }
  assert.ok(players >= 300, `jogadores conferidos: ${players}`);
});

test(
  "Coringa = 1º do Desempenho no mix (média dos mixes anteriores, 40 mixes)",
  { skip: !file || !historyFile },
  () => {
    const shown = coringaShown(JSON.parse(readFileSync(historyFile!, "utf8")));
    let checked = 0;
    for (const c of cases) {
      const avg = averagesFromRpc(c.rpc ?? []);
      let best: { ids: string[]; pct: number } | null = null;
      for (const r of c.now ?? []) {
        const row = {
          k: r.kills ?? 0,
          d: r.deaths ?? 0,
          fk: r.firstKills ?? 0,
          adr: r.adr == null ? null : Number(r.adr),
          kast: r.kast == null ? null : Number(r.kast),
        };
        const v = overall(row, avg[r.userId])?.value;
        if (v == null) continue;
        if (!best || v > best.pct + 1e-9) best = { ids: [r.userId], pct: v };
        else if (Math.abs(v - best.pct) <= 1e-9) best.ids.push(r.userId);
      }
      const js = shown[c.matchId] ?? null;
      assert.deepEqual(js?.ids.sort() ?? null, best?.ids.sort() ?? null, `Coringa do mix ${c.matchId}`);
      if (js && best) close(js.pct, best.pct, `% do mix ${c.matchId}`);
      checked++;
    }
    assert.ok(checked >= 30);
  },
);

test("bordas da conta em JavaScript (sem dados da GC, sem ADR, sem mortes)", () => {
  const r = averagesFromRows(
    [
      { user_id: "u1", kills: 10, deaths: 0, first_kills: null, adr: null, kast: "80" },
      { user_id: "u1", kills: 5, deaths: 0, first_kills: 2, adr: "70.5", kast: null },
      { user_id: "x", kills: 99, deaths: 1, first_kills: 9, adr: 1, kast: 1 },
    ],
    [
      { rounds: [], scoreA: 13, scoreB: 7, players: [{ userId: "u1", rating: 1.2, swing: null }] },
      {
        rounds: [1, 2, 3, 4],
        players: [
          { userId: "u1", rating: null, swing: 0.5 },
          { userId: null, rating: 2, swing: 1 },
        ],
      },
    ],
    ["u1"],
  );
  assert.deepEqual(Object.keys(r), ["u1"], "só quem foi pedido");
  assert.equal(r.u1.mixes, 2);
  assert.equal(r.u1.kdr, 15, "sem mortes: o KDR é o total de kills");
  assert.equal(r.u1.adr, 70.5);
  assert.equal(r.u1.kast, 80);
  assert.equal(r.u1.fk, 1, "FK sem valor conta como 0");
  close(r.u1.rating, 1.2, "rating (placar, 20 rounds)");
  close(r.u1.swing, 0, "swing ausente conta como 0");
});
