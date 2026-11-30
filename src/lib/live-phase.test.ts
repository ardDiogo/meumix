import { test } from "node:test";
import assert from "node:assert/strict";
import { effectivePhase, LIVE_TIMING, livePhase } from "./live-phase";
import { createRefreshThrottle } from "./refresh-throttle";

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

function sim(phase: "critical" | "calm") {
  let t = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const runs: number[] = [];
  const th = createRefreshThrottle(() => runs.push(t), {
    ...LIVE_TIMING[phase],
    now: () => t,
    setTimer: (fn, ms) => (timers.push({ at: t + ms, fn }), timers.length),
    clearTimer: () => undefined,
  });
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const n = timers[0];
      if (!n || n.at > end) break;
      timers.shift();
      t = n.at;
      n.fn();
    }
    t = end;
  };
  return { th, runs, advance, now: () => t };
}

test("PICK (crítica): cada escolha do outro capitão dispara a busca em até 1 s", () => {
  const { th, runs, advance, now } = sim("critical");
  // 8 escolhas, com 4–6 s entre elas (o tempo de um capitão escolher).
  for (const gap of [5000, 4000, 6000, 4500, 5000, 4000, 5500, 4200]) {
    advance(gap);
    const at = now();
    th.request();
    advance(1000);
    const r = runs.filter((x) => x >= at);
    assert.ok(r.length >= 1 && r[0]! - at <= 1000, `escolha em ${at}: recarga em ${r[0]}`);
  }
});

test("abertura (crítica): 20 inscrições em 2 s viram poucas recargas, a última depois da última inscrição", () => {
  const { th, runs, advance } = sim("critical");
  const avisos: number[] = [];
  for (let i = 0; i < 20; i++) {
    avisos.push(i * 100);
    th.request();
    advance(100);
  }
  advance(5000);
  assert.ok(runs.length <= 4, `recargas: ${runs.length}`);
  for (const a of avisos) assert.ok(runs.some((r) => r >= a));
  for (let k = 1; k < runs.length; k++) assert.ok(runs[k]! - runs[k - 1]! >= 1000);
});

test("tranquila: continua no máximo 1 a cada 3 s", () => {
  const { th, runs, advance } = sim("calm");
  for (let i = 0; i < 100; i++) {
    th.request();
    advance(200);
  }
  advance(5000);
  for (let k = 1; k < runs.length; k++) assert.ok(runs[k]! - runs[k - 1]! >= 3000);
});

test("mudar a fase no meio vale para a próxima recarga", () => {
  let t = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const runs: number[] = [];
  const th = createRefreshThrottle(() => runs.push(t), {
    ...LIVE_TIMING.calm,
    now: () => t,
    setTimer: (fn, ms) => (timers.push({ at: t + ms, fn }), 1),
    clearTimer: () => undefined,
  });
  const advance = (ms: number) => {
    const end = t + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const n = timers[0];
      if (!n || n.at > end) break;
      timers.shift();
      t = n.at;
      n.fn();
    }
    t = end;
  };
  th.request();
  advance(800); // calma: 800
  th.configure(LIVE_TIMING.critical); // o PICK começou
  advance(200);
  th.request(); // em 1000: crítica → a partir de 800 + 1000 = 1800
  advance(1000);
  assert.deepEqual(runs, [800, 1800]);
});
