/**
 * Junta avisos do tempo real em recargas da página: o primeiro aviso agenda uma
 * recarga (depois de `debounceMs`); os que chegam enquanto ela espera já entram nela
 * (a recarga lê o estado de agora); e nunca há duas recargas a menos de `minIntervalMs`.
 * Um aviso que chega depois de uma recarga sempre agenda outra: nada se perde.
 */
export function createRefreshThrottle(
  run: () => void,
  {
    minIntervalMs = 3000,
    debounceMs = 800,
    now = () => Date.now(),
    setTimer = (fn: () => void, ms: number) => setTimeout(fn, ms) as unknown,
    clearTimer = (t: unknown) => clearTimeout(t as ReturnType<typeof setTimeout>),
  }: {
    minIntervalMs?: number;
    debounceMs?: number;
    now?: () => number;
    setTimer?: (fn: () => void, ms: number) => unknown;
    clearTimer?: (t: unknown) => void;
  } = {},
) {
  let timer: unknown = null;
  let last = -Infinity;
  return {
    /** Troca os tempos (ex.: a fase do mix mudou). Vale para a próxima recarga agendada. */
    configure(next: { minIntervalMs?: number; debounceMs?: number }) {
      if (next.minIntervalMs != null) minIntervalMs = next.minIntervalMs;
      if (next.debounceMs != null) debounceMs = next.debounceMs;
    },
    /** Pede uma recarga (agrupada com as que já estão para sair). */
    request() {
      if (timer !== null) return;
      const wait = Math.max(debounceMs, last + minIntervalMs - now());
      timer = setTimer(() => {
        timer = null;
        last = now();
        run();
      }, wait);
    },
    /** Há uma recarga agendada. */
    pending: () => timer !== null,
    cancel() {
      if (timer !== null) clearTimer(timer);
      timer = null;
    },
  };
}
