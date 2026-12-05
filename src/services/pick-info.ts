import "server-only";
import { mapName } from "@/lib/maps";
import { formSeries, mapRecords } from "@/lib/player-form";
import { playerResult } from "@/lib/stats";
import type { PickInfo } from "@/lib/pick-types";
import { byPriority, playerBadges } from "./badges";
import { loadRankingData, rankingFrom } from "./queries";
import { getGcCareerCached } from "./gc-maps";

/**
 * Carrega tudo de uma vez para os jogadores do PICK: ranking geral (mesma
 * regra da página Rankings), mixes, mapas e insígnias ativas — sem uma consulta
 * por jogador.
 */
export async function getPickInfo(userIds: string[]): Promise<Record<string, PickInfo>> {
  if (!userIds.length) return {};
  // Uma leva só: os dois rankings e os mixes saem dos mesmos dados (antes eram 3 buscas do histórico).
  // Perfil de jogo: a soma da GC da liga (a mesma das Estatísticas, guardada no cache).
  const [data, badges, gc] = await Promise.all([
    loadRankingData(),
    playerBadges(userIds),
    getGcCareerCached().catch(() => []),
  ]);
  const gcOf = new Map(gc.map((l) => [l.userId, l]));
  const ranking = rankingFrom(data, { period: "all" });
  const monthly = rankingFrom(data, { period: "30d" });
  const { mixes } = data;

  const out: Record<string, PickInfo> = {};
  for (const id of userIds) {
    const row = ranking.rows.find((r) => r.player.id === id);
    const mine = mixes.filter((m) => playerResult(m, id) !== null);
    const form = formSeries(mine, id);
    const lastRatings = form
      .slice(-5)
      .map((p) => p.rating)
      .filter((x): x is number => x != null);
    out[id] = {
      // Sem mix na liga ainda (fora do ranking): o ELO dele na liga (o inicial, pelo nível da GC).
      elo: row?.elo ?? data.elos.get(id) ?? 0,
      position: row?.position ?? null,
      ranked: ranking.total,
      mixes: row?.stats.mixes ?? 0,
      winRate: row?.stats.winRate ?? 0,
      eloChange30d: monthly.rows.find((r) => r.player.id === id)?.eloChange ?? 0,
      recent: mine
        .slice(0, 5)
        .map((m) => playerResult(m, id)!)
        .filter(Boolean),
      rating: lastRatings.length
        ? Math.round((lastRatings.reduce((s, x) => s + x, 0) / lastRatings.length) * 100) / 100
        : null,
      bestMaps: mapRecords(mine, id)
        .filter((m) => m.played >= 3)
        .sort((a, b) => b.winRate - a.winRate || b.played - a.played)
        .slice(0, 2)
        .map((m) => ({ mapId: m.mapId, name: mapName(m.mapId), winRate: m.winRate, played: m.played })),
      badges: byPriority(badges.filter((b) => b.userId === id)).map((b) => ({
        id: b.id,
        name: b.name,
        icon: b.icon,
        color: b.color,
        description: b.description,
        unlock: b.unlock,
        reason: b.reason,
        kind: b.kind,
        since: b.createdAt,
      })),
      profile: (() => {
        const l = gcOf.get(id);
        return l?.profile ? { profile: l.profile, maps: l.profileMaps } : null;
      })(),
    };
  }
  return out;
}
