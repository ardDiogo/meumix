"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { isLocalActionEcho } from "@/lib/local-action";
import { createRefreshThrottle } from "@/lib/refresh-throttle";
import { LIVE_TIMING, liveTiming, type LivePhase } from "@/lib/live-phase";
import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

const TABLES = [
  "mix_registrations",
  "map_votes",
  "captain_votes",
  "mix_draft_state",
  "map_tiebreaker_rounds",
  "mix_team_suggestions",
  "mix_team_suggestion_votes",
] as const;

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
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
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

    const channel = supabase.channel(`mix-${scheduleId}`);
    for (const table of TABLES) {
      // Filtros não se aplicam a DELETE no Supabase Realtime: exclusões chegam sem filtro.
      for (const event of ["INSERT", "UPDATE"] as const) {
        channel.on(
          "postgres_changes",
          { event, schema: "public", table, filter: `schedule_id=eq.${scheduleId}` },
          refresh,
        );
      }
      // A exclusão só traz a chave primária. Onde ela inclui o schedule_id (votos, PICK,
      // sugestão), a de outro mix é ignorada; sem ele (ex.: inscrições), atualiza sempre.
      channel.on("postgres_changes", { event: "DELETE", schema: "public", table }, (payload: { old?: unknown }) => {
        const other = (payload.old as { schedule_id?: string } | undefined)?.schedule_id;
        if (other && other !== scheduleId) return;
        refresh();
      });
    }
    // Tabelas sem schedule_id (ou sem filtro útil): qualquer mudança atualiza.
    for (const table of [
      "mix_schedules",
      "map_tiebreaker_votes",
      "feature_settings",
      "maps",
      "mix_cancellations",
      "mix_skips",
    ]) {
      channel.on("postgres_changes", { event: "*", schema: "public", table }, refresh);
    }
    channel.subscribe();

    return () => {
      throttle.cancel();
      document.removeEventListener("visibilitychange", onVisible);
      void supabase.removeChannel(channel);
    };
  }, [router, scheduleId]);

  return null;
}
