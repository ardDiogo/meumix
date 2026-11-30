import { test } from "node:test";
import assert from "node:assert/strict";
import { createRefreshThrottle } from "./refresh-throttle";

/** Relógio e timers simulados (avança o tempo à mão). */
function fakeClock() {
  let t = 0;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let seq = 0;
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = ++seq;
      timers.push({ at: t + ms, fn, id });
      return id;
    },
    clearTimer: (id: unknown) => {
      const i = timers.findIndex((x) => x.id === id);
      if (i >= 0) timers.splice(i, 1);
    },
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift();
        t = next.at;
        next.fn();
      }
      t = end;
    },
  };
}

function setup() {
  const clock = fakeClock();
  const runs: number[] = [];
  const th = createRefreshThrottle(() => runs.push(clock.now()), clock);
  return { clock, runs, th };
}

test("um aviso: recarrega depois de 800 ms", () => {
  const { clock, runs, th } = setup();
  th.request();
  clock.advance(799);
  assert.deepEqual(runs, []);
  clock.advance(1);
  assert.deepEqual(runs, [800]);
});

test("rajada de avisos vira uma recarga só", () => {
  const { clock, runs, th } = setup();
  for (let i = 0; i < 50; i++) {
    th.request();
    clock.advance(10); // 50 avisos em 500 ms (ex.: votos de mapa chegando juntos)
  }
  clock.advance(5000);
  assert.deepEqual(runs, [800]);
});

test("nunca duas recargas a menos de 3 s", () => {
  const { clock, runs, th } = setup();
  // Um aviso a cada 200 ms durante 20 s (abertura das inscrições, PICK).
  for (let i = 0; i < 100; i++) {
    th.request();
    clock.advance(200);
  }
  clock.advance(5000);
  for (let i = 1; i < runs.length; i++) assert.ok(runs[i]! - runs[i - 1]! >= 3000, `${runs[i - 1]} → ${runs[i]}`);
  // 20 s de avisos: ~7 recargas em vez de 100.
  assert.ok(runs.length <= 8, `recargas: ${runs.length}`);
});

test("nenhum aviso fica sem recarga depois dele (nada se perde)", () => {
  const { clock, runs, th } = setup();
  const avisos: number[] = [];
  const at = [0, 50, 900, 1000, 3500, 3600, 3700, 9000, 9100, 15000];
  let i = 0;
  for (let ms = 0; ms <= 20000; ms += 50) {
    if (at[i] === ms) {
      avisos.push(clock.now());
      th.request();
      i++;
    }
    clock.advance(50);
  }
  clock.advance(10000);
  // Para cada aviso existe uma recarga que começou depois dele.
  for (const a of avisos)
    assert.ok(
      runs.some((r) => r >= a),
      `aviso em ${a} sem recarga depois`,
    );
  for (let k = 1; k < runs.length; k++) assert.ok(runs[k]! - runs[k - 1]! >= 3000);
});

test("aviso logo depois de uma recarga espera completar os 3 s", () => {
  const { clock, runs, th } = setup();
  th.request();
  clock.advance(800); // recarga em 800
  clock.advance(100);
  th.request(); // em 900: a próxima só em 3800
  clock.advance(2899);
  assert.deepEqual(runs, [800]);
  clock.advance(1);
  assert.deepEqual(runs, [800, 3800]);
});

test("aviso muito depois da última recarga: volta a ser rápido (800 ms)", () => {
  const { clock, runs, th } = setup();
  th.request();
  clock.advance(800);
  clock.advance(60_000);
  th.request();
  clock.advance(800);
  assert.deepEqual(runs, [800, 61_600]);
});

test("cancelar (sair da página) não dispara recarga", () => {
  const { clock, runs, th } = setup();
  th.request();
  th.cancel();
  clock.advance(5000);
  assert.deepEqual(runs, []);
});
