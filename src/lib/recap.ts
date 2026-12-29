/**
 * Recap da temporada (estilo "stories"): só leitura dos dados que o site já tem.
 * Usa as mesmas contas do ranking (aggregatePlayer) para os números baterem.
 * Não muda ELO, ranking nem pontuação.
 */
import type { CoringaResult } from "./bolao";
import { rankForElo, type RankDef } from "./ranks";
import { aggregatePlayer, playerResult, playerSide } from "./stats";
import type { EloHistoryEntry, ID, MapId, Mix, Player } from "@/types/domain";
import type { PlayerAggregate } from "@/types/views";

export const RECAP_YEAR = 2026;

/** Ano do mix no horário de Brasília (UTC−3). */
export function seasonYear(iso: string) {
  return new Date(new Date(iso).getTime() - 3 * 3_600_000).getUTCFullYear();
}

export interface RecapInput {
  year: number;
  players: Player[];
  /** ELO atual na liga. */
  elos: Map<ID, number>;
  /** Mixes finalizados da liga (qualquer ordem). */
  mixes: Mix[];
  /** Histórico de ELO da liga. */
  history: EloHistoryEntry[];
  /** Coringa de cada mix (chave: id do mix). */
  coringas: Record<string, CoringaResult | null>;
  /** Patentes, se ligadas. */
  ranks: RankDef[] | null;
}

export interface RecapPerson {
  id: ID;
  nickname: string;
}

export interface RecapPlayer {
  stats: PlayerAggregate;
  killsPerMix: number;
  /** Resultado de cada mix, do primeiro ao último. */
  results: ("win" | "loss" | "draw")[];
  /** % dos jogadores da liga na temporada que jogaram menos mixes. */
  presencePct: number;
  elo: {
    start: number;
    end: number;
    peak: number;
    peakDate: string | null;
    /** Pontos do gráfico: o ELO inicial e o depois de cada mix. */
    series: { date: string | null; elo: number }[];
    bestGain: { delta: number; date: string } | null;
  };
  /** Com patentes ligadas. */
  rank: { current: RankDef; peak: RankDef; visited: number; lowest: RankDef } | null;
  bestGame: {
    mapId: MapId;
    date: string;
    kills: number;
    deaths: number;
    score: [number, number] | null;
    won: boolean | null;
  } | null;
  favoriteMap: { mapId: MapId; played: number; wins: number } | null;
  partner: { player: RecapPerson; together: number; wins: number } | null;
  nemesis: { player: RecapPerson; losses: number; meetings: number } | null;
  coringas: number;
}

export interface RecapLeague {
  mixes: number;
  players: number;
  top: { player: RecapPerson; elo: number } | null;
  mostMvps: { player: RecapPerson; value: number } | null;
  bestKd: { player: RecapPerson; value: number } | null;
  biggestGain: { player: RecapPerson; value: number } | null;
  mostPresent: { player: RecapPerson; value: number } | null;
  mostCoringas: { player: RecapPerson; value: number } | null;
  topMap: { mapId: MapId; played: number } | null;
}

const byDate = (a: { scheduledAt: string }, b: { scheduledAt: string }) => a.scheduledAt.localeCompare(b.scheduledAt);

/** Mixes finalizados da temporada, do mais antigo ao mais recente. */
export function seasonMixes(mixes: Mix[], year: number) {
  return mixes.filter((m) => m.status === "finished" && seasonYear(m.scheduledAt) === year).sort(byDate);
}

function person(players: Map<ID, Player>, id: ID): RecapPerson {
  return { id, nickname: players.get(id)?.nickname ?? "Jogador" };
}

/** Maior valor; empate: mais mixes, depois o apelido. */
function leader(ids: ID[], value: (id: ID) => number, mixesOf: (id: ID) => number, players: Map<ID, Player>, min = 1) {
  let best: ID | null = null;
  for (const id of ids) {
    const v = value(id);
    if (!(v >= min)) continue;
    if (best == null) {
      best = id;
      continue;
    }
    const bv = value(best);
    const nick = (x: ID) => players.get(x)?.nickname ?? "";
    if (
      v > bv ||
      (v === bv && (mixesOf(id) > mixesOf(best) || (mixesOf(id) === mixesOf(best) && nick(id) < nick(best))))
    ) {
      best = id;
    }
  }
  return best == null ? null : { player: person(players, best), value: value(best) };
}

function eloSeries(history: EloHistoryEntry[], playerId: ID, mixIds: Set<ID>, current: number | undefined) {
  const rows = history
    .filter((h) => h.playerId === playerId && mixIds.has(h.mixId))
    .sort((a, b) => a.date.localeCompare(b.date));
  const start = rows[0]?.eloBefore ?? current ?? 0;
  const series: { date: string | null; elo: number }[] = [{ date: null, elo: start }];
  let peak = start;
  let peakDate: string | null = null;
  let bestGain: { delta: number; date: string } | null = null;
  for (const r of rows) {
    series.push({ date: r.date, elo: r.eloAfter });
    if (r.eloAfter > peak) {
      peak = r.eloAfter;
      peakDate = r.date;
    }
    const delta = r.eloAfter - r.eloBefore;
    if (delta > 0 && (!bestGain || delta > bestGain.delta)) bestGain = { delta, date: r.date };
  }
  const end = current ?? rows.at(-1)?.eloAfter ?? start;
  if (end > peak) {
    peak = end;
    peakDate = rows.at(-1)?.date ?? null;
  }
  return { start, end, peak, peakDate, series, bestGain };
}

export function buildPlayerRecap(input: RecapInput, playerId: ID): RecapPlayer | null {
  const players = new Map(input.players.map((p) => [p.id, p]));
  const season = seasonMixes(input.mixes, input.year);
  const mine = season.filter((m) => playerSide(m, playerId));
  if (!mine.length) return null;

  const stats = aggregatePlayer(playerId, season);
  const results = mine.map((m) => playerResult(m, playerId)).filter((r): r is "win" | "loss" | "draw" => r != null);

  // Presença: quantos jogaram menos mixes na temporada.
  const counts = new Map<ID, number>();
  for (const m of season)
    for (const t of m.teams) for (const id of t.playerIds) counts.set(id, (counts.get(id) ?? 0) + 1);
  const others = [...counts.entries()].filter(([id]) => id !== playerId);
  const fewer = others.filter(([, n]) => n < mine.length).length;
  const presencePct = others.length ? Math.round((fewer / others.length) * 100) : 100;

  const elo = eloSeries(input.history, playerId, new Set(season.map((m) => m.id)), input.elos.get(playerId));

  let rank: RecapPlayer["rank"] = null;
  if (input.ranks) {
    const seen = elo.series.map((p) => rankForElo(p.elo, input.ranks!));
    seen.push(rankForElo(elo.end, input.ranks));
    const visited = new Set(seen.map((r) => r.rank)).size;
    const lowest = seen.reduce((a, b) => (b.rank < a.rank ? b : a));
    rank = { current: rankForElo(elo.end, input.ranks), peak: rankForElo(elo.peak, input.ranks), visited, lowest };
  }

  // Melhor jogo: o mapa com mais kills (empate: melhor saldo, depois o mais recente).
  let bestGame: RecapPlayer["bestGame"] = null;
  let bestKey = [-1, -Infinity, ""] as [number, number, string];
  const mapTally = new Map<MapId, { played: number; wins: number }>();
  for (const m of mine) {
    const side = playerSide(m, playerId)!;
    for (const row of m.stats.filter((s) => s.playerId === playerId)) {
      const map = m.maps.find((x) => x.order === row.mapOrder);
      if (!map) continue;
      const won = map.winner == null ? null : map.winner === side;
      const t = mapTally.get(map.mapId) ?? { played: 0, wins: 0 };
      t.played++;
      if (won) t.wins++;
      mapTally.set(map.mapId, t);
      const key: [number, number, string] = [row.kills, row.kills - row.deaths, m.scheduledAt];
      if (
        key[0] > bestKey[0] ||
        (key[0] === bestKey[0] && (key[1] > bestKey[1] || (key[1] === bestKey[1] && key[2] > bestKey[2])))
      ) {
        bestKey = key;
        const mineScore = side === "A" ? map.scoreA : map.scoreB;
        const theirs = side === "A" ? map.scoreB : map.scoreA;
        bestGame = {
          mapId: map.mapId,
          date: m.scheduledAt,
          kills: row.kills,
          deaths: row.deaths,
          score: mineScore != null && theirs != null ? [mineScore, theirs] : null,
          won,
        };
      }
    }
  }
  let favoriteMap: RecapPlayer["favoriteMap"] = null;
  for (const [mapId, t] of mapTally) {
    if (
      !favoriteMap ||
      t.played > favoriteMap.played ||
      (t.played === favoriteMap.played && t.wins / t.played > favoriteMap.wins / favoriteMap.played)
    ) {
      favoriteMap = { mapId, ...t };
    }
  }

  // Parceiro mais frequente e "carrasco" (quem mais te venceu, no time adversário).
  const mates = new Map<ID, { together: number; wins: number }>();
  const rivals = new Map<ID, { losses: number; meetings: number }>();
  for (const m of mine) {
    const side = playerSide(m, playerId)!;
    const result = playerResult(m, playerId);
    for (const t of m.teams) {
      for (const id of t.playerIds) {
        if (id === playerId) continue;
        if (t.side === side) {
          const x = mates.get(id) ?? { together: 0, wins: 0 };
          x.together++;
          if (result === "win") x.wins++;
          mates.set(id, x);
        } else {
          const x = rivals.get(id) ?? { losses: 0, meetings: 0 };
          x.meetings++;
          if (result === "loss") x.losses++;
          rivals.set(id, x);
        }
      }
    }
  }
  const nick = (id: ID) => players.get(id)?.nickname ?? "";
  const partnerId = [...mates.entries()].sort(
    ([a, x], [b, y]) => y.together - x.together || y.wins - x.wins || nick(a).localeCompare(nick(b)),
  )[0];
  const nemesisId = [...rivals.entries()]
    .filter(([, x]) => x.losses >= 2)
    .sort(([a, x], [b, y]) => y.losses - x.losses || x.meetings - y.meetings || nick(a).localeCompare(nick(b)))[0];

  const coringas = mine.filter((m) => input.coringas[m.id]?.ids.includes(playerId)).length;

  return {
    stats,
    killsPerMix: Math.round(stats.kills / mine.length),
    results,
    presencePct,
    elo,
    rank,
    bestGame,
    favoriteMap,
    partner: partnerId ? { player: person(players, partnerId[0]), ...partnerId[1] } : null,
    nemesis: nemesisId ? { player: person(players, nemesisId[0]), ...nemesisId[1] } : null,
    coringas,
  };
}

export function buildLeagueRecap(input: RecapInput): RecapLeague {
  const players = new Map(input.players.map((p) => [p.id, p]));
  const season = seasonMixes(input.mixes, input.year);
  const ids = [...new Set(season.flatMap((m) => m.teams.flatMap((t) => t.playerIds)))];
  const agg = new Map(ids.map((id) => [id, aggregatePlayer(id, season)]));
  const mixesOf = (id: ID) => agg.get(id)?.mixes ?? 0;
  const seasonIds = new Set(season.map((m) => m.id));

  const withElo = ids.filter((id) => input.elos.has(id));
  const topId = [...withElo].sort(
    (a, b) => input.elos.get(b)! - input.elos.get(a)! || agg.get(b)!.winRate - agg.get(a)!.winRate,
  )[0];

  const gain = new Map(
    withElo.map((id) => {
      const s = eloSeries(input.history, id, seasonIds, input.elos.get(id));
      return [id, s.end - s.start] as const;
    }),
  );
  const coringas = new Map<ID, number>();
  for (const m of season) for (const u of input.coringas[m.id]?.ids ?? []) coringas.set(u, (coringas.get(u) ?? 0) + 1);

  const maxMixes = Math.max(0, ...ids.map(mixesOf));
  const kdMin = Math.max(3, Math.ceil(maxMixes * 0.3));
  const kdIds = ids.filter((id) => mixesOf(id) >= kdMin);

  const mapCount = new Map<MapId, number>();
  for (const m of season) {
    for (const map of m.maps)
      if (map.winner != null || map.scoreA != null) mapCount.set(map.mapId, (mapCount.get(map.mapId) ?? 0) + 1);
  }
  const topMap = [...mapCount.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];

  return {
    mixes: season.length,
    players: ids.length,
    top: topId ? { player: person(players, topId), elo: input.elos.get(topId)! } : null,
    mostMvps: leader(ids, (id) => agg.get(id)!.mvps, mixesOf, players),
    bestKd: leader(kdIds, (id) => agg.get(id)!.kd, mixesOf, players, 0),
    biggestGain: leader(withElo, (id) => gain.get(id) ?? 0, mixesOf, players),
    mostPresent: leader(ids, mixesOf, mixesOf, players),
    mostCoringas: leader(ids, (id) => coringas.get(id) ?? 0, mixesOf, players),
    topMap: topMap ? { mapId: topMap[0], played: topMap[1] } : null,
  };
}
