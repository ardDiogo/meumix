import "server-only";
import { cache } from "react";
import type { Championship } from "@/lib/championship";
import { mvpOf } from "@/lib/championship-stats";
import { mvpMedal, podiumTrophies, type MvpMedal, type Trophy } from "@/lib/trophies";
import { getSummary } from "./championship-summary";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { CHAMPIONSHIP_COLUMNS, listChampionships, toChampionship } from "./championships";
import { championshipLeagues } from "./championship-league";
import { visibleLeagues } from "./league";

/**
 * Troféus e medalha de MVP calculados dos resultados (nada é gravado): a colocação final e o
 * MVP de cada campeonato finalizado, pela mesma conta da página do campeonato (getSummary).
 */
const awardsOf = cache(async (c: Championship): Promise<{ trophies: Trophy[]; mvp: MvpMedal | null }> => {
  if (c.status !== "finished") return { trophies: [], mvp: null };
  const s = await getSummary(c);
  return { trophies: podiumTrophies(c, s.placing, s.teams, s.players), mvp: mvpMedal(c, mvpOf(s.lines)) };
});

const byDateDesc = (a: { date: string | null }, b: { date: string | null }) =>
  (b.date ?? "").localeCompare(a.date ?? "");

/** Campeonatos que ainda vão entregar troféus (nem finalizados nem cancelados), do que começa antes ao depois. */
export async function getContestedChampionships() {
  const { list } = await listChampionships();
  return list
    .filter((c) => c.status !== "finished" && c.status !== "cancelled")
    .sort((a, b) => (a.startsOn ?? "9999").localeCompare(b.startsOn ?? "9999"));
}

/** Sala de troféus: campeonatos finalizados da liga escolhida no topo, do mais recente ao mais antigo. */
export async function getTrophyRoom() {
  const { list } = await listChampionships();
  const finished = list.filter((c) => c.status === "finished");
  const rooms = await Promise.all(finished.map(async (c) => ({ championship: c, ...(await awardsOf(c)) })));
  return rooms
    .filter((r) => r.trophies.length)
    .sort((a, b) => byDateDesc({ date: a.trophies[0]!.date }, { date: b.trophies[0]!.date }));
}

/** Troféus e medalhas de MVP de um jogador, nos campeonatos finalizados que quem está vendo pode ver. */
export async function getPlayerTrophies(userId: string): Promise<{ trophies: Trophy[]; medals: MvpMedal[] }> {
  const none = { trophies: [], medals: [] };
  const supabase = await createSupabaseServerClient();
  if (!supabase) return none;
  // Inscrito ou capitão (o capitão pode não estar na lista de inscritos).
  const [{ data: mine }, { data: led }] = await Promise.all([
    supabase.from("championship_players").select("championship_id").eq("user_id", userId),
    supabase.from("championship_teams").select("championship_id").eq("captain_id", userId),
  ]);
  const ids = [...new Set([...(mine ?? []), ...(led ?? [])].map((r) => r.championship_id as string))];
  if (!ids.length) return none;
  const { data, error } = await supabase
    .from("championships")
    .select(CHAMPIONSHIP_COLUMNS)
    .in("id", ids)
    .eq("status", "finished");
  if (error || !data?.length) return none;
  let list = (data as unknown as Record<string, unknown>[]).map(toChampionship);
  const leagues = await championshipLeagues(list.map((c) => c.id));
  if (leagues) {
    const visible = new Set((await visibleLeagues()).map((l) => l.id));
    list = list.filter((c) => {
      const l = leagues.get(c.id) ?? null;
      return l === null || visible.has(l);
    });
  }
  const all = await Promise.all(list.map(awardsOf));
  return {
    trophies: all
      .flatMap((a) => a.trophies)
      .filter((t) => t.playerIds.includes(userId))
      .sort(byDateDesc),
    medals: all.flatMap((a) => (a.mvp?.userId === userId ? [a.mvp] : [])).sort(byDateDesc),
  };
}
