import "server-only";
import { mapRecords } from "@/lib/player-form";
import { playerHref } from "@/lib/player-slug";
import { seriesWinner } from "@/lib/stats";
import type { BalancePlayer } from "@/lib/team-balance";
import type { SimMix, SimPlayer } from "@/lib/team-sim";
import { getGcCareerCached } from "./gc-maps";
import { loadRankingData, rankingFrom } from "./queries";
import { readClient } from "./read-client";
import { loadBalancePlayers } from "./team-suggestion";

/**
 * Dados do "Simular times": os jogadores do ranking da liga (com os mesmos números do
 * sorteio do mix, o radar da GC e os mapas) e os mixes terminados (para entrosamento).
 * Uma leva só; as contas de cada simulação são feitas no navegador.
 */
export async function getSimData(): Promise<{ players: SimPlayer[]; mixes: SimMix[] }> {
  const [data, gc] = await Promise.all([loadRankingData(), getGcCareerCached().catch(() => [])]);
  const rows = rankingFrom(data, { period: "all" }).rows;
  const ids = rows.map((r) => r.player.id);
  const gcOf = new Map(gc.map((l) => [l.userId, l]));

  // A conta do sorteio usa o perfil do banco e a análise do CSRep; sem banco (demonstração),
  // os mesmos campos saem do histórico da liga.
  const client = await readClient().catch(() => null);
  const balance = new Map<string, BalancePlayer>(
    client ? (await loadBalancePlayers(client, ids).catch(() => [])).map((p) => [p.id, p]) : [],
  );

  const players: SimPlayer[] = rows.map((r) => {
    const id = r.player.id;
    const line = gcOf.get(id);
    const maps: SimPlayer["maps"] = {};
    for (const m of mapRecords(data.mixes, id)) maps[m.mapId] = [m.won, m.played];
    return {
      id,
      name: r.player.nickname,
      avatarUrl: r.player.avatarUrl,
      href: playerHref(r.player),
      elo: r.elo,
      balance: balance.get(id) ?? {
        id,
        elo: r.elo,
        level: 1,
        games: r.stats.mixes,
        wins: r.stats.wins,
        mvps: r.stats.mvps,
        lanterns: r.stats.lanterns,
        adr: r.stats.adr,
        kast: r.stats.kast,
      },
      winRate: r.stats.winRate,
      mixes: r.stats.mixes,
      adr: r.stats.adr,
      kast: r.stats.kast,
      rating: line?.rating ?? null,
      profile: line?.profile ? { profile: line.profile, maps: line.profileMaps } : null,
      maps,
    };
  });

  const mixes: SimMix[] = data.mixes
    .filter((m) => m.status === "finished")
    .map((m) => {
      const w = seriesWinner(m);
      const side = (s: "A" | "B") => m.teams.find((t) => t.side === s)?.playerIds ?? [];
      return { a: side("A"), b: side("B"), w: w === "A" ? "a" : w === "B" ? "b" : null };
    });

  return { players, mixes };
}
