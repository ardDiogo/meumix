import "server-only";
import { canManageAdmins } from "@/lib/auth/permissions";
import { mapName } from "@/lib/maps";
import { buildLeagueRecap, buildPlayerRecap, RECAP_YEAR, type RecapLeague, type RecapPlayer } from "@/lib/recap";
import { rankForElo, type RankDef } from "@/lib/ranks";
import { getDataSource } from "./index";
import { getSession } from "./auth";
import { coringaHistory } from "./coringa";
import { getFeatures } from "./features";
import { getCurrentLeague } from "./league";
import { loadRankingData } from "./queries";
import { getRanks } from "./ranks";

/** Liberado para todos (admin ligou) ou só o super admin, para conferir antes. */
export async function recapAccess() {
  const [features, session] = await Promise.all([getFeatures(), getSession().catch(() => null)]);
  return { open: features.recap, allowed: features.recap || canManageAdmins(session), session };
}

const day = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" })
    : null;

export interface RecapView {
  year: number;
  leagueName: string;
  nickname: string | null;
  me:
    | (Omit<RecapPlayer, "bestGame" | "favoriteMap"> & {
        bestGame: (NonNullable<RecapPlayer["bestGame"]> & { map: string; day: string }) | null;
        favoriteMap: (NonNullable<RecapPlayer["favoriteMap"]> & { map: string }) | null;
        peakDay: string | null;
        bestGainDay: string | null;
      })
    | null;
  league: RecapLeague & { topMapName: string | null; topRank: RankDef | null };
  ranksOn: boolean;
}

/** Recap da liga atual para quem está logado (só leitura). */
export async function getRecapView(): Promise<RecapView> {
  const ds = getDataSource();
  const [data, coringas, ranks, league, me] = await Promise.all([
    loadRankingData(),
    coringaHistory().catch(() => ({}) as Awaited<ReturnType<typeof coringaHistory>>),
    getRanks().catch(() => null),
    getCurrentLeague().catch(() => null),
    ds.getCurrentPlayerId().catch(() => null),
  ]);
  const input = { year: RECAP_YEAR, ...data, coringas, ranks };
  const mine = me ? buildPlayerRecap(input, me) : null;
  const lg = buildLeagueRecap(input);
  return {
    year: RECAP_YEAR,
    leagueName: league?.name ?? "Mix",
    nickname: me ? (data.players.find((p) => p.id === me)?.nickname ?? null) : null,
    me: mine && {
      ...mine,
      bestGame: mine.bestGame && { ...mine.bestGame, map: mapName(mine.bestGame.mapId), day: day(mine.bestGame.date)! },
      favoriteMap: mine.favoriteMap && { ...mine.favoriteMap, map: mapName(mine.favoriteMap.mapId) },
      peakDay: day(mine.elo.peakDate),
      bestGainDay: day(mine.elo.bestGain?.date ?? null),
    },
    league: {
      ...lg,
      topMapName: lg.topMap ? mapName(lg.topMap.mapId) : null,
      topRank: lg.top && ranks ? rankForElo(lg.top.elo, ranks) : null,
    },
    ranksOn: !!ranks,
  };
}
