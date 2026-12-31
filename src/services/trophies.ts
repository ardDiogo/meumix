import "server-only";
import { cache } from "react";
import type { Championship } from "@/lib/championship";
import { standings } from "@/lib/championship-standings";
import { finalPlacing } from "@/lib/championship-stats";
import { podiumTrophies, type Trophy } from "@/lib/trophies";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  CHAMPIONSHIP_COLUMNS,
  getMapResults,
  getMatches,
  getRoster,
  listChampionships,
  toChampionship,
} from "./championships";
import { championshipLeagues } from "./championship-league";
import { visibleLeagues } from "./league";

/**
 * Troféus calculados dos resultados (nada é gravado): a colocação final de cada
 * campeonato finalizado, pela mesma conta da página do campeonato (getSummary).
 */
const trophiesOf = cache(async (c: Championship): Promise<Trophy[]> => {
  if (c.status !== "finished") return [];
  const [{ teams, players }, { matches }, { maps }] = await Promise.all([
    getRoster(c.id),
    getMatches(c.id),
    getMapResults(c.id),
  ]);
  const mapsOf = (matchId: string) => maps.filter((x) => x.matchId === matchId).sort((a, b) => a.order - b.order);
  const table = standings(
    teams.map((t) => t.id),
    matches
      .filter((m) => m.stage === "group" && m.homeTeam && m.awayTeam)
      .map((m) => ({ home: m.homeTeam!, away: m.awayTeam!, bestOf: m.bestOf, maps: mapsOf(m.id) })),
    { pointsWin: c.pointsWin, pointsLoss: c.pointsLoss },
  );
  const placing = finalPlacing(
    c.playoffFormat,
    table.map((r) => r.team),
    matches.map((m) => ({
      stage: m.stage,
      round: m.round,
      homeTeam: m.homeTeam,
      awayTeam: m.awayTeam,
      winnerTeam: m.winnerTeam,
    })),
  );
  return podiumTrophies(c, placing, teams, players);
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
  const rooms = await Promise.all(finished.map(async (c) => ({ championship: c, trophies: await trophiesOf(c) })));
  return rooms
    .filter((r) => r.trophies.length)
    .sort((a, b) => byDateDesc({ date: a.trophies[0]!.date }, { date: b.trophies[0]!.date }));
}

/** Troféus de um jogador, nos campeonatos finalizados que quem está vendo pode ver. */
export async function getPlayerTrophies(userId: string): Promise<Trophy[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  // Inscrito ou capitão (o capitão pode não estar na lista de inscritos).
  const [{ data: mine }, { data: led }] = await Promise.all([
    supabase.from("championship_players").select("championship_id").eq("user_id", userId),
    supabase.from("championship_teams").select("championship_id").eq("captain_id", userId),
  ]);
  const ids = [...new Set([...(mine ?? []), ...(led ?? [])].map((r) => r.championship_id as string))];
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from("championships")
    .select(CHAMPIONSHIP_COLUMNS)
    .in("id", ids)
    .eq("status", "finished");
  if (error || !data?.length) return [];
  let list = (data as unknown as Record<string, unknown>[]).map(toChampionship);
  const leagues = await championshipLeagues(list.map((c) => c.id));
  if (leagues) {
    const visible = new Set((await visibleLeagues()).map((l) => l.id));
    list = list.filter((c) => {
      const l = leagues.get(c.id) ?? null;
      return l === null || visible.has(l);
    });
  }
  const all = (await Promise.all(list.map(trophiesOf))).flat();
  return all.filter((t) => t.playerIds.includes(userId)).sort(byDateDesc);
}
