import type { RefreshTiming } from "./refresh-throttle";

/**
 * Fase do mix para o tempo real (LiveRefresh): na fase crítica a página atualiza
 * rápido (até ~1 s); na tranquila, agrupa mais para gastar menos servidor.
 */
export type LivePhase = "critical" | "calm";

export const LIVE_TIMING: Record<LivePhase | "opening", RefreshTiming> = {
  // Inscrições, votação, desempate, PPT e PICK: um aviso isolado (uma escolha no PICK) chega
  // em até ~1 s (300 ms + até 700 ms espalhados); uma rajada (a abertura) espera os avisos
  // pararem, até 2 s, e vira uma recarga só; no mínimo 2 s entre recargas.
  critical: { quietMs: 300, maxWaitMs: 2000, minIntervalMs: 2000, jitterMs: 700 },
  // Antes de abrir, times definidos esperando o mix, finalizado.
  calm: { quietMs: 800, maxWaitMs: 3000, minIntervalMs: 3000, jitterMs: 1500 },
  // Primeiros minutos da abertura: as inscrições chegam espalhadas por ~10 s e cada recarga de
  // quem só assiste disputa o servidor com as inscrições. Recarga a cada 4 s no máximo, espalhada
  // por até 2 s entre os navegadores (quem se inscreve recebe a página nova na própria resposta).
  opening: { quietMs: 300, maxWaitMs: 4000, minIntervalMs: 4000, jitterMs: 2000 },
};

/** Janela da abertura com o ritmo `opening`: de 1 min antes até 3 min depois. */
export const OPENING_WINDOW_AFTER_MS = 3 * 60_000;

/** Quanto antes da abertura a página já entra na fase crítica (sem esperar uma recarga). */
export const CRITICAL_BEFORE_OPEN_MS = 60_000;

export function livePhase(s: {
  window: "not_open" | "open" | "closed";
  draftStatus: "ppt" | "draft" | "completed" | null;
  tiebreakVoting: boolean;
  finalized: boolean;
}): LivePhase {
  if (s.finalized) return "calm";
  if (s.draftStatus === "ppt" || s.draftStatus === "draft") return "critical";
  if (s.tiebreakVoting) return "critical";
  // Inscrições abertas (e a votação, com a lista cheia, antes do PICK).
  if (s.window === "open" && !s.draftStatus) return "critical";
  return "calm";
}

/** Fase valendo agora: a do servidor, ou crítica a partir de 1 min antes da abertura. */
export function effectivePhase(phase: LivePhase, opensAt: number | null, now = Date.now()): LivePhase {
  if (phase === "critical") return "critical";
  return opensAt != null && now >= opensAt - CRITICAL_BEFORE_OPEN_MS && now < opensAt + 30 * 60_000
    ? "critical"
    : "calm";
}

/**
 * Tempos da recarga agora: o ritmo da abertura nos primeiros minutos, senão o da fase.
 * `openingAt` é o horário da abertura (sempre informado); `opensAt` segue a regra de `effectivePhase`.
 */
export function liveTiming(
  phase: LivePhase,
  opensAt: number | null,
  openingAt: number | null,
  now = Date.now(),
): RefreshTiming {
  if (openingAt != null && now >= openingAt - CRITICAL_BEFORE_OPEN_MS && now < openingAt + OPENING_WINDOW_AFTER_MS)
    return LIVE_TIMING.opening;
  return LIVE_TIMING[effectivePhase(phase, opensAt, now)];
}
