/**
 * Junta avisos do tempo real em recargas da página, pensado para muita gente conectada
 * ao mesmo tempo (todo mundo recebe o mesmo aviso no mesmo instante):
 *
 * - Rajada: espera os avisos pararem por `quietMs`, mas nunca mais que `maxWaitMs`
 *   desde o primeiro aviso da rajada (20 inscrições em 2 s viram 1–2 recargas).
 * - Espalha: cada navegador soma um atraso aleatório de até `jitterMs` (sorteado por
 *   rajada), para as recargas de todos não baterem no servidor no mesmo instante.
 * - Nunca duas recargas a menos de `minIntervalMs`.
 * - Nada se perde: a recarga lê o estado do momento, e um aviso que chega depois
 *   que ela saiu abre uma nova rajada (outra recarga depois dele).
 */
export interface RefreshTiming {
  quietMs: number;
  maxWaitMs: number;
  minIntervalMs: number;
  jitterMs: number;
}

export function createRefreshThrottle(
  run: () => void,
  timing: RefreshTiming,
  {
    now = () => Date.now(),
    random = () => Math.random(),
    setTimer = (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown,
    clearTimer = (t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>),
  }: {
    now?: () => number;
    random?: () => number;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (t: unknown) => void;
  } = {},
) {
  let t: RefreshTiming = { ...timing };
  let timer: unknown = null;
  let last = -Infinity; // última recarga
  let first: number | null = null; // primeiro aviso da rajada em espera
  let lastEvent = 0;
  let jitter = 0;

  const fire = () => {
    timer = null;
    first = null;
    last = now();
    run();
  };
  const schedule = () => {
    if (first === null) return;
    const due = Math.max(last + t.minIntervalMs, Math.min(lastEvent + t.quietMs, first + t.maxWaitMs)) + jitter;
    if (timer !== null) clearTimer(timer);
    timer = setTimer(fire, Math.max(0, due - now()));
  };

  return {
    /** Troca os tempos (ex.: a fase do mix mudou); a rajada em espera é reagendada. */
    configure(next: RefreshTiming) {
      t = { ...next };
      schedule();
    },
    /** Um aviso chegou: entra na rajada em espera (ou abre uma nova). */
    request() {
      const at = now();
      if (first === null) {
        first = at;
        jitter = Math.round(random() * t.jitterMs);
      }
      lastEvent = at;
      schedule();
    },
    pending: () => timer !== null,
    cancel() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      first = null;
    },
  };
}
