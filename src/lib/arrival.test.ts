import { test } from "node:test";
import assert from "node:assert/strict";
import { arrivalTime } from "./arrival";

const NOW = 1_766_412_000_000;

test("usa a hora de chegada do Caddy quando é válida", () => {
  assert.equal(arrivalTime(String(NOW - 120), NOW), NOW - 120);
  assert.equal(arrivalTime(` ${NOW - 5} `, NOW), NOW - 5);
});

test("sem cabeçalho (sem o Caddy): vale a hora do processamento, como antes", () => {
  assert.equal(arrivalTime(null, NOW), NOW);
  assert.equal(arrivalTime(undefined, NOW), NOW);
  assert.equal(arrivalTime("", NOW), NOW);
});

test("valor inválido ou implausível é ignorado", () => {
  assert.equal(arrivalTime("abc", NOW), NOW);
  assert.equal(arrivalTime("12345", NOW), NOW); // não é ms
  assert.equal(arrivalTime(String(NOW - 60_000), NOW), NOW); // fila de 1 min: suspeito
  assert.equal(arrivalTime(String(NOW + 5_000), NOW), NOW); // no futuro
  assert.equal(arrivalTime(`${NOW - 10},${NOW - 20}`, NOW), NOW); // cabeçalho duplicado
});

test("nunca passa da hora atual (arredondamento do relógio)", () => {
  assert.equal(arrivalTime(String(NOW + 300), NOW), NOW);
});
