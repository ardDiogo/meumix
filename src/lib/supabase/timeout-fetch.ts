/**
 * Tempo limite nas chamadas ao Supabase (incidente de 21/12: com o banco sobrecarregado,
 * cada página esperava 40 s ou mais e as requisições se acumulavam até travar o site).
 * Com o limite, a chamada desiste e a página segue com o que tiver (as leituras já tratam
 * erro como "sem dados"), em vez de ficar presa.
 *
 * Leituras (GET/HEAD) desistem antes; gravações e funções do banco (POST/PATCH/DELETE,
 * incluindo /rpc) têm mais folga, para não cortar uma gravação que só está lenta.
 */
export const READ_TIMEOUT_MS = 10_000;
export const WRITE_TIMEOUT_MS = 30_000;

type FetchFn = typeof fetch;

/** Método da chamada (o do `init`, senão o do `Request`, senão GET). */
export function requestMethod(input: Parameters<FetchFn>[0], init?: RequestInit): string {
  const fromInit = init?.method;
  const fromRequest = typeof Request !== "undefined" && input instanceof Request ? input.method : undefined;
  return (fromInit ?? fromRequest ?? "GET").toUpperCase();
}

export interface TimeoutLimits {
  read: number;
  write: number;
}
const LIMITS: TimeoutLimits = { read: READ_TIMEOUT_MS, write: WRITE_TIMEOUT_MS };

export function timeoutFor(method: string, limits: TimeoutLimits = LIMITS): number {
  return method === "GET" || method === "HEAD" ? limits.read : limits.write;
}

/** `fetch` com tempo limite; respeita o sinal de quem chamou (o primeiro que disparar vale). */
export function fetchWithTimeout(base: FetchFn = fetch, limits: TimeoutLimits = LIMITS): FetchFn {
  return (input, init) => {
    const limit = AbortSignal.timeout(timeoutFor(requestMethod(input, init), limits));
    const signal = init?.signal ? AbortSignal.any([init.signal, limit]) : limit;
    return base(input, { ...init, signal });
  };
}
