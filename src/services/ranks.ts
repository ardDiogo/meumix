import "server-only";
import { cache } from "react";
import { buildRanks, parseRankMins, type RankDef } from "@/lib/ranks";
import { cachedRankMins } from "./cached-reads";
import { getFeatures } from "./features";
import { getAppSetting } from "./settings";

/** Faixas das patentes salvas no admin (padrão se não houver). */
export const getRankMins = cache(async (): Promise<number[]> => {
  const cached = await cachedRankMins();
  return parseRankMins(cached ? cached.value : await getAppSetting("rank_mins").catch(() => null));
});

/** Patentes, se ligadas no admin; `null` = desligadas (o site mostra o nível, como antes). */
export const getRanks = cache(async (): Promise<RankDef[] | null> => {
  const features = await getFeatures();
  if (!features.ranks) return null;
  return buildRanks(await getRankMins());
});
