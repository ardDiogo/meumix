import "server-only";
import { mapRecords } from "@/lib/player-form";
import { playerHref } from "@/lib/player-slug";
import { aggregatePlayer, seriesWinner } from "@/lib/stats";
import type { BalancePlayer } from "@/lib/team-balance";
import type { SimMix, SimPlayer } from "@/lib/team-sim";
import { getGcCareerCached } from "./gc-maps";
import { getNextMixForRequest } from "./mix-events";
import { loadRankingData, rankingFrom } from "./queries";
import { readClient } from "./read-client";
import { loadBalancePlayers } from "./team-suggestion";

/**
 * Dados do "Simular times": os jogadores do ranking da liga (com os mesmos números do
 * sorteio do mix, o radar da GC e os mapas) e os mixes terminados (para entrosamento).
 * Uma leva só; as contas de cada simulação são feitas no navegador.
 */
export async function getSimData(
  extraIds: string[] | Promise<string[]> = [],
): Promise<{ players: SimPlayer[]; mixes: SimMix[] }> {
  // `extraIds` pode vir de outra busca ainda em andamento (o próximo mix): as duas correm juntas.
  const [data, gc, extra] = await Promise.all([
    loadRankingData(),
    getGcCareerCached().catch(() => []),
    Promise.resolve(extraIds).catch((): string[] => []),
  ]);
  const ranked = rankingFrom(data, { period: "all" }).rows;
  // Quem está no próximo mix mas ainda não jogou nenhum na liga entra com o ELO dele na liga.
  const inRanking = new Set(ranked.map((r) => r.player.id));
  const newcomers = data.players
    .filter((p) => extra.includes(p.id) && !inRanking.has(p.id))
    .map((player) => ({ player, elo: data.elos.get(player.id) ?? 0, stats: aggregatePlayer(player.id, []) }));
  const rows = [...ranked, ...newcomers];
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

const weekdayFmt = new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: "America/Sao_Paulo" });
const hourFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

export interface SimNextMix {
  /** Ex.: "quinta-feira, 21:00". */
  label: string;
  /** Classificados, na ordem da lista. */
  ids: string[];
  needed: number;
  /** Times já propostos ou definidos no mix (proposta para os capitães ou seleção feita). */
  teams: { a: string[]; b: string[]; source: "proposal" | "draft" } | null;
}

/** Próximo mix 5 × 5 com os classificados (null sem mix, sem banco ou fora do 5 × 5). */
export async function getSimNextMix(viewerId: string | null): Promise<SimNextMix | null> {
  const r = await getNextMixForRequest(viewerId).catch(() => null);
  if (r?.status !== "ok") return null;
  const { schedule, occurrence, registrations } = r.mix;
  if (schedule.maxPlayers !== 10) return null;
  return {
    label: `${weekdayFmt.format(occurrence.eventAt)}, ${hourFmt.format(occurrence.eventAt)}`,
    ids: registrations.filter((x) => x.status === "classified").map((x) => x.userId),
    needed: schedule.maxPlayers,
    teams:
      r.mix.draft?.status === "completed"
        ? { a: r.mix.draft.teamA, b: r.mix.draft.teamB, source: "draft" }
        : // Só na fase do PPT (como antes): na escolha dos times, a proposta recusada não é simulada.
          r.mix.captainProposal && r.mix.draft?.status === "ppt"
          ? { a: r.mix.captainProposal.teamA, b: r.mix.captainProposal.teamB, source: "proposal" }
          : null,
  };
}
