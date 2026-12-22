/**
 * Hora de chegada do pedido na porta do servidor.
 *
 * Na VPS o Caddy recebe todo pedido e grava neste cabeçalho a hora em que ele chegou (em ms),
 * antes da fila interna do site e da checagem do login. É essa hora que decide a ordem da
 * lista de inscritos: quem chegou primeiro fica na frente, mesmo que o servidor demore mais
 * para processar o seu pedido do que o de outra pessoa.
 *
 * Ninguém consegue forjar o valor: o site só aceita conexões da própria máquina
 * (`next start -H 127.0.0.1`) e o Caddy sempre substitui o cabeçalho que vier de fora.
 */
export const ARRIVAL_HEADER = "x-mm-chegada";

/** Diferença máxima aceita entre a chegada e o processamento (fila muito longa = valor suspeito). */
const MAX_QUEUE_MS = 15_000;
/** O Caddy e o site usam o mesmo relógio; uma pequena folga cobre arredondamentos. */
const MAX_AHEAD_MS = 1_000;

/**
 * Devolve a hora de chegada (ms) se o cabeçalho for válido e plausível; senão, `now`
 * (sem o Caddy, ex.: desenvolvimento, vale a hora em que o site começou a processar).
 */
export function arrivalTime(header: string | null | undefined, now: number): number {
  if (!header || !/^\d{13}$/.test(header.trim())) return now;
  const at = Number(header.trim());
  if (at > now + MAX_AHEAD_MS || now - at > MAX_QUEUE_MS) return now;
  return Math.min(at, now);
}
