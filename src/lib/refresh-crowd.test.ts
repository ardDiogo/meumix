/**
 * Simulação de multidão: 30 navegadores recebem os mesmos avisos no mesmo instante.
 * Compara a versão de antes de hoje, a das 14:54 (que congestionou o banco na abertura)
 * e a nova. Mede o total de recargas e o pico de recargas que chegam juntas ao servidor.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRefreshThrottle } from "./refresh-throttle";
import { LIVE_TIMING } from "./live-phase";
import { fakeClock, seeded } from "./refresh-sim";

type Client = { request: () => void };
const CLIENTS = 30;

/** Avisos de um dia de mix: abertura (20 inscrições em 2 s), votos (10 × 5 linhas em 60 s), 8 picks. */
function events(rnd: () => number) {
  const ev: number[] = [];
  for (let i = 0; i < 20; i++) ev.push(i * 100);
  for (let p = 0; p < 10; p++) {
    const at = 5000 + Math.round(rnd() * 60_000);
    for (let r = 0; r < 5; r++) ev.push(at + r * 20);
  }
  for (let k = 0; k < 8; k++) ev.push(90_000 + k * 5000);
  return ev.sort((a, b) => a - b);
}

/** Antes de hoje: espera 800 ms sem avisos (cada aviso recomeça a espera). */
function oldDebounce(clock: ReturnType<typeof fakeClock>, run: () => void): Client {
  let t: unknown = null;
  return {
    request() {
      if (t !== null) clock.clearTimer(t);
      t = clock.setTimer(() => ((t = null), run()), 800);
    },
  };
}

/** 14:54: primeira recarga em 200 ms e depois 1 por segundo durante a rajada, todos juntos. */
function throttle1454(clock: ReturnType<typeof fakeClock>, run: () => void): Client {
  let timer: unknown = null;
  let last = -Infinity;
  return {
    request() {
      if (timer !== null) return;
      const wait = Math.max(200, last + 1000 - clock.now());
      timer = clock.setTimer(() => {
        timer = null;
        last = clock.now();
        run();
      }, wait);
    },
  };
}

function simulate(make: (clock: ReturnType<typeof fakeClock>, run: () => void, i: number) => Client) {
  const clock = fakeClock();
  const runs: number[] = [];
  const clients = Array.from({ length: CLIENTS }, (_, i) => make(clock, () => runs.push(clock.now()), i));
  const ev = events(seeded(42));
  let k = 0;
  for (let ms = 0; ms <= 140_000; ms += 10) {
    while (ev[k] !== undefined && ev[k]! <= ms) {
      for (const c of clients) c.request();
      k++;
    }
    clock.advance(10);
  }
  clock.advance(20_000);
  // Pico: recargas que chegam ao servidor na mesma janela de 200 ms.
  let peak = 0;
  for (const r of runs) peak = Math.max(peak, runs.filter((x) => x >= r && x < r + 200).length);
  // Abertura: recargas nos primeiros 5 s.
  const opening = runs.filter((x) => x < 5000).length;
  return { total: runs.length, peak, opening, runs, ev };
}

const report: string[] = [];

test("multidão: a versão nova pede menos e espalha as recargas", () => {
  const old = simulate((c, run) => oldDebounce(c, run));
  const v1454 = simulate((c, run) => throttle1454(c, run));
  const neu = simulate((c, run, i) =>
    createRefreshThrottle(run, LIVE_TIMING.critical, { ...c, random: seeded(1000 + i) }),
  );
  report.push(
    `30 navegadores · total de recargas / na abertura (5 s) / pico em 200 ms`,
    `  antes de hoje: ${old.total} / ${old.opening} / ${old.peak}`,
    `  14:54:         ${v1454.total} / ${v1454.opening} / ${v1454.peak}`,
    `  nova:          ${neu.total} / ${neu.opening} / ${neu.peak}`,
  );
  console.log(report.join("\n"));
  assert.ok(neu.opening <= old.opening, "na abertura, não mais recargas que antes de hoje");
  assert.ok(neu.opening < v1454.opening, "menos recargas na abertura que a das 14:54");
  assert.ok(neu.peak <= Math.ceil(v1454.peak / 2), "pico no mínimo pela metade");
  assert.ok(neu.total <= v1454.total);
});

test("multidão: em cada navegador, todo aviso tem uma recarga depois dele", () => {
  const per: number[][] = Array.from({ length: CLIENTS }, () => []);
  const clock = fakeClock();
  const clients = per.map((runs, i) =>
    createRefreshThrottle(() => runs.push(clock.now()), LIVE_TIMING.critical, { ...clock, random: seeded(7 + i) }),
  );
  const ev = events(seeded(42));
  let k = 0;
  for (let ms = 0; ms <= 140_000; ms += 10) {
    while (ev[k] !== undefined && ev[k]! <= ms) {
      for (const c of clients) c.request();
      k++;
    }
    clock.advance(10);
  }
  clock.advance(20_000);
  for (const runs of per)
    for (const e of ev)
      assert.ok(
        runs.some((r) => r >= e),
        `aviso em ${e} sem recarga`,
      );
});

test("multidão: no PICK, cada escolha chega a todos em até 1 s", () => {
  const per: number[][] = Array.from({ length: CLIENTS }, () => []);
  const clock = fakeClock();
  const clients = per.map((runs, i) =>
    createRefreshThrottle(() => runs.push(clock.now()), LIVE_TIMING.critical, { ...clock, random: seeded(99 + i) }),
  );
  for (let k = 0; k < 8; k++) {
    clock.advance(5000);
    const at = clock.now();
    for (const c of clients) c.request();
    clock.advance(1000);
    for (const runs of per) assert.ok(runs.some((r) => r >= at && r - at <= 1000));
  }
});
