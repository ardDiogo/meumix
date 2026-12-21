"use client";

import { getSupabaseBrowserClient } from "@/lib/supabase/browser";

/** Evento que o banco manda (migração 0071): só "mudou", sem dados. */
export const LIVE_EVENT = "mudou";

/** Sem o tempo real (canal com erro ou fora do ar): recarrega a cada 20 s, só com a aba à vista. */
export const LIVE_FALLBACK_MS = 20_000;

/**
 * Ouve os avisos do banco nos canais `topics` (Broadcast privado; incidente de 21/12: substitui
 * o Postgres Changes, que fazia o banco ler o próprio log sem parar para cada navegador).
 * O aviso não traz dados: quem recebe chama `onChange` e recarrega pelo caminho normal.
 *
 * Se o canal falhar (ex.: tempo real fora do ar), recarrega de tempos em tempos até voltar,
 * para a tela nunca ficar parada (`fallbackMs` 0 desliga). Devolve a função que fecha os canais.
 */
export function subscribeLive(
  topics: readonly string[],
  onChange: () => void,
  fallbackMs: number = LIVE_FALLBACK_MS,
): () => void {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return () => {};
  let poll: ReturnType<typeof setInterval> | undefined;
  const failing = new Set<string>();
  const startPoll = () => {
    if (fallbackMs <= 0) return;
    poll ??= setInterval(() => document.visibilityState === "visible" && onChange(), fallbackMs);
  };
  const stopPoll = () => {
    if (poll === undefined || failing.size) return;
    clearInterval(poll);
    poll = undefined;
  };

  const channels = topics.map((topic) =>
    supabase
      .channel(topic, { config: { private: true } })
      .on("broadcast", { event: LIVE_EVENT }, () => onChange())
      .subscribe((status: string) => {
        if (status === "SUBSCRIBED") {
          // Voltou depois de uma falha: pode ter perdido avisos; atualiza uma vez.
          if (failing.delete(topic)) onChange();
          stopPoll();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          failing.add(topic);
          startPoll();
        }
      }),
  );

  return () => {
    if (poll !== undefined) clearInterval(poll);
    for (const channel of channels) void supabase.removeChannel(channel);
  };
}
