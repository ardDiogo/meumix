/**
 * Fase do mix para o tempo real (LiveRefresh): na fase crítica a página atualiza
 * rápido (até ~1 s); na tranquila, agrupa mais para gastar menos servidor.
 */
export type LivePhase = "critical" | "calm";

export const LIVE_TIMING: Record<LivePhase, { debounceMs: number; minIntervalMs: number }> = {
  // Inscrições, votação, desempate, PPT e PICK: primeira recarga em 200 ms, no máximo 1 por segundo.
  critical: { debounceMs: 200, minIntervalMs: 1000 },
  // Antes de abrir, times definidos esperando o mix, finalizado: 800 ms e no máximo 1 a cada 3 s.
  calm: { debounceMs: 800, minIntervalMs: 3000 },
};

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
