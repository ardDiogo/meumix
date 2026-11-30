import { test } from "node:test";
import assert from "node:assert/strict";
import { createRefreshThrottle, type RefreshTiming } from "./refresh-throttle";
import { fakeClock } from "./refresh-sim";

const T: RefreshTiming = { quietMs: 300, maxWaitMs: 1200, minIntervalMs: 2000, jitterMs: 0 };

function setup(timing = T, rnd = () => 0) {
  const clock = fakeClock();
  const runs: number[] = [];
  const th = createRefreshThrottle(() => runs.push(clock.now()), timing, { ...clock, random: rnd });
  return { clock, runs, th };
}

test("um aviso isolado: recarrega depois do silêncio (300 ms)", () => {
  const { clock, runs, th } = setup();
  th.request();
  clock.advance(299);
  assert.deepEqual(runs, []);
  clock.advance(1);
  assert.deepEqual(runs, [300]);
});

test("rajada: espera os avisos pararem, mas no máximo 1,2 s", () => {
  const { clock, runs, th } = setup();
  for (let i = 0; i < 20; i++) {
    th.request(); // um aviso a cada 100 ms por 2 s (inscrições na abertura)
    clock.advance(100);
  }
  clock.advance(10_000);
  assert.equal(runs[0], 1200, "a primeira recarga não espera a rajada inteira");
  assert.ok(runs.length <= 2, `recargas: ${runs.length}`);
  assert.ok(runs.at(-1)! >= 1900, "a última recarga vem depois do último aviso");
});

test("nunca duas recargas a menos do intervalo mínimo", () => {
  const { clock, runs, th } = setup();
  for (let i = 0; i < 100; i++) {
    th.request();
    clock.advance(200);
  }
  clock.advance(10_000);
  for (let k = 1; k < runs.length; k++) assert.ok(runs[k]! - runs[k - 1]! >= 2000);
});

test("nenhum aviso fica sem recarga depois dele (nada se perde)", () => {
  const { clock, runs, th } = setup();
  const at = [0, 50, 900, 1000, 3500, 3600, 3700, 9000, 9100, 15000, 15010, 15020];
  const avisos: number[] = [];
  let i = 0;
  for (let ms = 0; ms <= 20000; ms += 10) {
    while (at[i] === ms) {
      avisos.push(clock.now());
      th.request();
      i++;
    }
    clock.advance(10);
  }
  clock.advance(10_000);
  for (const a of avisos)
    assert.ok(
      runs.some((r) => r >= a),
      `aviso em ${a} sem recarga depois`,
    );
});

test("o atraso aleatório é somado uma vez por rajada", () => {
  const { clock, runs, th } = setup({ ...T, jitterMs: 700 }, () => 1);
  th.request();
  clock.advance(1000);
  assert.deepEqual(runs, [1000]); // 300 + 700
});

test("cancelar (sair da página) não dispara recarga", () => {
  const { clock, runs, th } = setup();
  th.request();
  th.cancel();
  clock.advance(5000);
  assert.deepEqual(runs, []);
});
