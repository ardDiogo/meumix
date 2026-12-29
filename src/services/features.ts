import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cachedFeatureRows } from "./cached-reads";

export type FeatureKey =
  | "map_tiebreaker"
  | "captain_proposal"
  | "background_music"
  | "strike_late_leave"
  | "strike_no_show"
  | "ranks"
  | "recap";

/** Padrões usados se a tabela ainda não existir ou não tiver a chave. */
const DEFAULTS: Record<FeatureKey, boolean> = {
  map_tiebreaker: true,
  // Proposta de times para os capitães (regras, seção 7.1).
  captain_proposal: false,
  background_music: false,
  // Faltas (docs/regras-do-mix.md): ligadas até o admin desligar.
  strike_late_leave: true,
  strike_no_show: true,
  // Patentes no lugar do círculo do nível: desligadas até o admin ligar.
  ranks: false,
  // Recap da temporada: escondido até o admin liberar (o super admin já vê antes).
  recap: false,
};

export async function getFeatures(): Promise<Record<FeatureKey, boolean>> {
  // Lida em toda página: vem do cache compartilhado (o admin apaga ao salvar).
  const cached = await cachedFeatureRows();
  const data = cached ?? (await readFeatureRows());
  if (!data) return { ...DEFAULTS };
  const result = { ...DEFAULTS };
  for (const row of data ?? []) {
    if (row.feature_key in result) result[row.feature_key as FeatureKey] = !!row.enabled;
  }
  return result;
}

/** Caminho sem cache (cache desligado ou indisponível). `null` sem Supabase. */
async function readFeatureRows() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data } = await supabase.from("feature_settings").select("feature_key, enabled");
  return data ?? [];
}
