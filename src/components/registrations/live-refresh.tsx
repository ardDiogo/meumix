"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { isLocalActionEcho } from "@/lib/local-action";
import { createRefreshThrottle } from "@/lib/refresh-throttle";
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
export function LiveRefresh({ scheduleId, pollMs }: { scheduleId: string; pollMs?: number }) {
  const router = useRouter();

  // Quem não recebe o tempo real (link pessoal sem login): atualiza a cada `pollMs`, só com a aba visível.
  useEffect(() => {
    if (!pollMs) return;
    const t = setInterval(() => document.visibilityState === "visible" && router.refresh(), pollMs);
    return () => clearInterval(t);
  }, [router, pollMs]);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    // No máximo uma recarga a cada 3 s, juntando os avisos (no dia do mix chegam dezenas:
    // inscrições, cada voto, cada pick). A ação do próprio jogador já volta com a página nova.
    const throttle = createRefreshThrottle(() => router.refresh());
    // Aba escondida: não refaz a página no servidor; atualiza uma vez ao voltar.
    let missed = false;
    const refresh = () => {
      // Eco da própria ação (ex.: o seu pick): a resposta dela já atualizou a página.
      if (isLocalActionEcho()) return;
      if (document.visibilityState !== "visible") {
        missed = true;
        return;
      }
      throttle.request();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && missed) {
        missed = false;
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
