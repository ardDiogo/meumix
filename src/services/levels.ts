import "server-only";
import { cache } from "react";
import { LEVELS, type LevelDef } from "@/lib/levels";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cachedLevels } from "./cached-reads";

/** Faixas de nível configuradas no admin (`level_configs`); padrão se indisponível. */
export const getLevels = cache(async (): Promise<LevelDef[]> => {
  const rows = (await cachedLevels()) ?? (await readLevels());
  if (rows?.length !== 10) return [...LEVELS];
  return rows.map((r) => ({ level: r.level, min: r.elo_min, max: r.elo_max, color: r.color }));
});

async function readLevels() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase.from("level_configs").select("level, elo_min, elo_max, color").order("level");
  return error ? null : (data as { level: number; elo_min: number; elo_max: number; color: string }[]);
}
