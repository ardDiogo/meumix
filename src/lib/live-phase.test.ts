import { test } from "node:test";
import assert from "node:assert/strict";
import { effectivePhase, LIVE_TIMING, livePhase, liveTiming } from "./live-phase";
import { createRefreshThrottle } from "./refresh-throttle";
import { fakeClock } from "./refresh-sim";

const base = { window: "not_open" as const, draftStatus: null, tiebreakVoting: false, finalized: false };

test("fases: inscrições, votação, desempate, PPT e PICK são críticas", () => {
  assert.equal(livePhase({ ...base, window: "open" }), "critical");
  assert.equal(livePhase({ ...base, window: "open", tiebreakVoting: true }), "critical");
  assert.equal(livePhase({ ...base, window: "open", draftStatus: "ppt" }), "critical");
  assert.equal(livePhase({ ...base, window: "open", draftStatus: "draft" }), "critical");
  assert.equal(livePhase({ ...base, window: "closed", draftStatus: "draft" }), "critical");
});

test("fases: antes de abrir, times definidos e finalizado são tranquilas", () => {
  assert.equal(livePhase(base), "calm");
  assert.equal(livePhase({ ...base, window: "open", draftStatus: "completed" }), "calm");
  assert.equal(livePhase({ ...base, window: "open", draftStatus: "draft", finalized: true }), "calm");
  assert.equal(livePhase({ ...base, window: "closed" }), "calm");
});

test("a página já entra na fase crítica 1 min antes da abertura, sem esperar recarga", () => {
  const opensAt = 1_000_000;
  assert.equal(effectivePhase("calm", opensAt, opensAt - 61_000), "calm");
  assert.equal(effectivePhase("calm", opensAt, opensAt - 60_000), "critical");
  assert.equal(effectivePhase("calm", opensAt, opensAt + 5_000), "critical");
  assert.equal(effectivePhase("calm", null, opensAt), "calm");
  assert.equal(effectivePhase("critical", null), "critical");
});

function sim(phase: "critical" | "calm", rnd = () => 1) {
  const clock = fakeClock();
  const runs: number[] = [];
  const th = createRefreshThrottle(() => runs.push(clock.now()), LIVE_TIMING[phase], { ...clock, random: rnd });
  return { th, runs, advance: clock.advance, now: clock.now, clock };
}

test("PICK (crítica): cada escolha do outro capitão chega em até 1 s, mesmo com o maior atraso sorteado", () => {
  const { th, runs, advance, now } = sim("critical", () => 1);
  for (const gap of [5000, 4000, 6000, 4500, 5000, 4000, 5500, 4200]) {
    advance(gap);
    const at = now();
    th.request();
    advance(1000);
    const r = runs.filter((x) => x >= at);
    assert.ok(r.length >= 1 && r[0]! - at <= 1000, `escolha em ${at}: recarga em ${r[0]}`);
  }
});

test("abertura (crítica): 20 inscrições em 2 s viram 1 recarga, a última depois da última inscrição", () => {
  const { th, runs, advance } = sim("critical");
  for (let i = 0; i < 20; i++) {
    th.request();
    advance(100);
  }
  advance(10_000);
  assert.equal(runs.length, 1, `recargas: ${runs.length}`);
  assert.ok(runs[0]! >= 1900, "depois da última inscrição");
});

test("tranquila: no mínimo 3 s entre recargas", () => {
  const { th, runs, advance } = sim("calm");
  for (let i = 0; i < 100; i++) {
    th.request();
    advance(200);
  }
  advance(10_000);
  for (let k = 1; k < runs.length; k++) assert.ok(runs[k]! - runs[k - 1]! >= 3000);
});

test("mudar a fase no meio vale para a rajada em espera", () => {
  const { th, runs, advance } = sim("calm", () => 0);
  th.request(); // calma: sairia em 800
  advance(100);
  th.configure(LIVE_TIMING.critical); // o PICK começou: 0 + 300
  advance(1000);
  assert.deepEqual(runs, [300]);
});

test("abertura: de 1 min antes até 3 min depois, o ritmo espaçado; fora disso, o da fase", () => {
  const at = 1_000_000;
  assert.equal(liveTiming("critical", null, at, at - 61_000), LIVE_TIMING.critical);
  assert.equal(liveTiming("calm", null, at, at - 60_000), LIVE_TIMING.opening);
  assert.equal(liveTiming("critical", null, at, at + 10_000), LIVE_TIMING.opening);
  assert.equal(liveTiming("critical", null, at, at + 3 * 60_000), LIVE_TIMING.critical);
  assert.equal(liveTiming("calm", null, null, at), LIVE_TIMING.calm);
});

test("abertura: 10 inscrições espalhadas em 10 s, no máximo 1 recarga a cada 4 s", () => {
  const clock = fakeClock();
  const runs: number[] = [];
  const th = createRefreshThrottle(() => runs.push(clock.now()), LIVE_TIMING.opening, { ...clock, random: () => 1 });
  for (let i = 0; i < 10; i++) {
    th.request();
    clock.advance(1000);
  }
  clock.advance(20_000);
  assert.ok(runs.length <= 4, `recargas: ${runs.length}`);
  for (let k = 1; k < runs.length; k++) assert.ok(runs[k]! - runs[k - 1]! >= 4000);
  assert.ok(runs.at(-1)! >= 9000, "a última depois da última inscrição");
});
