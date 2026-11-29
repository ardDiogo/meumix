/**
 * Ação feita nesta aba (ex.: um pick): a resposta dela já traz a página nova,
 * então o aviso do tempo real que chega junto não precisa recarregar de novo.
 */
let inFlight = 0;
let quietUntil = 0;

export function localActionStart() {
  inFlight++;
}

export function localActionEnd(quietMs = 1500) {
  inFlight = Math.max(0, inFlight - 1);
  quietUntil = Date.now() + quietMs;
}

/** Há uma ação desta aba em andamento ou acabou de terminar. */
export function isLocalActionEcho() {
  return inFlight > 0 || Date.now() < quietUntil;
}
