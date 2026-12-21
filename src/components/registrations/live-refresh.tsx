"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { isLocalActionEcho } from "@/lib/local-action";
import { createRefreshThrottle } from "@/lib/refresh-throttle";
import { LIVE_TIMING, liveTiming, type LivePhase } from "@/lib/live-phase";
import { subscribeLive } from "@/lib/live-channel";

/**
 * Atualiza o painel sozinho quando inscrições ou votos mudam (seção 11).
 * Usa `router.refresh()`: busca os dados de novo sem recarregar a página.
 */
export function LiveRefresh({
  scheduleId,
  pollMs,
  phase = "calm",
  opensAt = null,
  openingAt = null,
}: {
  scheduleId: string;
  pollMs?: number;
  /** Fase do mix (calculada no servidor a cada recarga): crítica = atualização rápida. */
  phase?: LivePhase;
  /** Abertura das inscrições: a partir de 1 min antes, já é fase crítica (sem esperar recarga). */
  opensAt?: number | null;
  /** Horário da abertura (antes e depois dela): nos primeiros minutos, recargas mais espaçadas. */
  openingAt?: number | null;
}) {
  const router = useRouter();
  // Lidas na hora de cada aviso (a fase muda sem recriar o canal do tempo real).
  const timing = useRef({ phase, opensAt, openingAt });
  useEffect(() => {
    timing.current = { phase, opensAt, openingAt };
  }, [phase, opensAt, openingAt]);

  // Quem não recebe o tempo real (link pessoal sem login): atualiza a cada `pollMs`, só com a aba visível.
  useEffect(() => {
    if (!pollMs) return;
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), pollMs);
    return () => clearInterval(t);
  }, [router, pollMs]);

  useEffect(() => {
    // Junta os avisos (no dia do mix chegam dezenas: inscrições, cada voto, cada pick) em poucas
    // recargas. Fase crítica (inscrições, votação, PICK): até ~1 s; tranquila: no máximo 1 a cada 3 s.
    // A ação do próprio jogador já volta com a página nova.
    const throttle = createRefreshThrottle(() => router.refresh(), LIVE_TIMING.calm);
    // Aba escondida: não refaz a página no servidor; atualiza uma vez ao voltar.
    let missed = false;
    const refresh = () => {
      // Eco da própria ação (ex.: o seu pick): a resposta dela já atualizou a página.
      if (isLocalActionEcho()) return;
      if (document.visibilityState !== "visible") {
        missed = true;
        return;
      }
      throttle.configure(liveTiming(timing.current.phase, timing.current.opensAt, timing.current.openingAt));
      throttle.request();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && missed) {
        missed = false;
        throttle.configure(liveTiming(timing.current.phase, timing.current.opensAt, timing.current.openingAt));
        throttle.request();
      }
    };
    document.addEventListener("visibilitychange", onVisible);

    // Avisos do banco (0071): o deste mix e o geral (agendas, mapas, liga/desliga, pulos de data).
    const unsubscribe = subscribeLive([`mix:${scheduleId}`, "geral"], refresh);

    return () => {
      throttle.cancel();
      document.removeEventListener("visibilitychange", onVisible);
      unsubscribe();
    };
  }, [router, scheduleId]);

  return null;
}
