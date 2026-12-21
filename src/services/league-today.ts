import "server-only";
import { cache } from "react";
import { leagueToday } from "@/lib/league";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cachedActiveSchedules } from "./cached-reads";

/**
 * Ligas com mix hoje pela agenda (semanal no dia de hoje ou data avulsa hoje), para
 * abrir o site nelas: um jogo da Lanterna numa quinta abre na Lanterna.
 */
export const leagueIdsWithMixToday = cache(async (): Promise<Set<string>> => {
  const today = leagueToday();
  // As agendas ativas de todas as ligas vêm do cache compartilhado; quem usa só cruza o
  // resultado com ligas que a pessoa já vê (o filtro do dia é feito aqui, a cada requisição).
  const cached = await cachedActiveSchedules();
  const data = cached ?? (await readActiveSchedules());
  if (!data) return new Set();
  return new Set(
    (data ?? [])
      .filter((r) => (r.recurrence_kind === "weekly" ? r.weekday === today.weekday : r.event_date === today.date))
      .map((r) => r.community_id as string),
  );
});

/** Caminho sem cache: as agendas que a pessoa pode ver. `null` sem Supabase ou com erro. */
async function readActiveSchedules() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("mix_schedules")
    .select("community_id, recurrence_kind, weekday, event_date")
    .eq("active", true);
  return error ? null : (data ?? []);
}
