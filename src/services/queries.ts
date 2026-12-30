import "server-only";
import { findMixBySlug, mixSlug } from "@/lib/mix-slug";
import { eloChangeSince } from "@/lib/elo";
import { aggregatePlayer, buildScoreboard, playerMixResult } from "@/lib/stats";
import { computeRecords, latestBroken } from "@/lib/records";
import type { ID, MapId, Player } from "@/types/domain";
import type { Highlights, PlayerMixResult, PlayerProfile, RankingPeriod, RankingRow } from "@/types/views";
import { getDataSource } from "./index";
import type { GcMapStored } from "@/lib/gc-api";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { playerSlug } from "@/lib/player-slug";
import type { League } from "@/lib/league";
import { getCurrentLeague, playerLeagues, setRequestLeague, setRequestLeagueOfMatch, visibleLeagues } from "./league";

export const RANKING_PERIODS: Record<RankingPeriod, { label: string; days: number | null }> = {
  "7d": { label: "7 dias", days: 7 },
  "30d": { label: "30 dias", days: 30 },
  "90d": { label: "90 dias", days: 90 },
  all: { label: "Geral", days: null },
};

export function parsePeriod(value: unknown): RankingPeriod {
  return typeof value === "string" && value in RANKING_PERIODS ? (value as RankingPeriod) : "30d";
}

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();

function sinceDate(now: Date, period: RankingPeriod) {
  const days = RANKING_PERIODS[period].days;
  return days == null ? null : new Date(now.getTime() - days * 86_400_000);
}

/* -------------------------------- Ranking -------------------------------- */

/** Tudo o que o ranking usa, numa leva só (para montar mais de um período sem buscar de novo). */
export async function loadRankingData() {
  const ds = getDataSource();
  const [players, elos, mixes, history] = await Promise.all([
    ds.listPlayers(),
    ds.getElos(),
    ds.listMixes({ status: "finished" }),
    ds.getEloHistory(),
  ]);
  return { players, elos, mixes, history };
}
export type RankingData = Awaited<ReturnType<typeof loadRankingData>>;

export async function getRanking({ period = "30d", query = "" }: { period?: RankingPeriod; query?: string } = {}) {
  return rankingFrom(await loadRankingData(), { period, query });
}

/** Monta o ranking de um período a partir dos dados já carregados. */
export function rankingFrom(
  { players, elos, mixes, history }: RankingData,
  { period = "30d", query = "" }: { period?: RankingPeriod; query?: string } = {},
) {
  const ds = getDataSource();
  const since = sinceDate(ds.now(), period);
  const inPeriod = (iso: string) => !since || new Date(iso) >= since;
  const periodMixes = mixes.filter((m) => inPeriod(m.scheduledAt));

  const rows: RankingRow[] = players
    .map((player) => ({
      position: 0,
      player,
      elo: elos.get(player.id) ?? 0,
      eloChange: eloChangeSince(
        history.filter((h) => h.playerId === player.id),
        since,
      ),
      stats: aggregatePlayer(player.id, periodMixes),
    }))
    .filter((r) => r.stats.mixes > 0 && elos.has(r.player.id))
    .sort((a, b) => b.elo - a.elo || b.stats.winRate - a.stats.winRate)
    .map((r, i) => ({ ...r, position: i + 1 }));

  // Subiu/caiu: a posição pelo ELO do início do período (ELO de hoje menos a variação nele).
  if (since) {
    const before = [...rows].sort((a, b) => b.elo - b.eloChange - (a.elo - a.eloChange) || a.position - b.position);
    const was = new Map(before.map((r, i) => [r.player.id, i + 1]));
    for (const r of rows) r.positionChange = (was.get(r.player.id) ?? r.position) - r.position;
  }

  const q = normalize(query);
  return {
    kind: ds.kind,
    rows: q ? rows.filter((r) => normalize(r.player.nickname).includes(q)) : rows,
    total: rows.length,
    /** Ids dos mixes do período (ex.: para contar os Coringas). */
    mixIds: periodMixes.map((m) => m.id),
  };
}

/* -------------------------------- Jogador -------------------------------- */

export async function searchPlayers(query: string) {
  const ds = getDataSource();
  const [players, elos] = await Promise.all([ds.listPlayers(), ds.getElos()]);
  const q = normalize(query);
  // Só quem joga na liga atual (quem tem ELO nela).
  return players
    .filter((p) => elos.has(p.id) && (!q || normalize(p.nickname).includes(q)))
    .map((player) => ({ player, elo: elos.get(player.id) ?? 0 }))
    .sort((a, b) => b.elo - a.elo);
}

export async function getPlayerProfile(id: ID): Promise<PlayerProfile | null> {
  const ds = getDataSource();
  const player = await ds.getPlayer(id);
  if (!player) return null;

  const [elos, mixes, eloHistory] = await Promise.all([
    ds.getElos(),
    ds.listMixes({ playerId: id, status: "finished" }),
    ds.getEloHistory(id),
  ]);
  const ordered = [...elos.entries()].sort((a, b) => b[1] - a[1]);
  const index = ordered.findIndex(([pid]) => pid === id);

  return {
    player,
    elo: elos.get(id) ?? 0,
    position: index >= 0 ? index + 1 : null,
    totalPlayers: ordered.length,
    stats: aggregatePlayer(id, mixes),
    eloHistory,
    recentMixes: mixes.map((m) => playerMixResult(m, id)).filter((r): r is PlayerMixResult => r !== null),
  };
}

/** Clutches vencidos pelo jogador nos mapas importados da GC destes mixes (sem a migração 0035: 0). */
async function gcClutchesWon(playerId: string, matchIds: string[]) {
  const ids = matchIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id));
  if (!ids.length) return 0;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return 0;
  const { data, error } = await supabase.from("match_gc_maps").select("data").in("match_id", ids);
  if (error) return 0;
  return (data ?? []).reduce((sum, r) => {
    const p = (r.data as GcMapStored).players?.find((x) => x.userId === playerId);
    return sum + (p?.clutch?.won ?? 0);
  }, 0);
}

/** Destaques individuais com base nos mixes recentes do jogador. */
export async function getPlayerHighlights(profile: PlayerProfile, window = 10): Promise<Highlights> {
  const recent = profile.recentMixes.slice(0, window);
  const lastMvpMix = profile.recentMixes.find((r) => r.isMvp)?.mix ?? null;
  const bestRecent = [...recent].sort((a, b) => b.kills - b.deaths - (a.kills - a.deaths))[0] ?? null;
  const agg = aggregatePlayer(
    profile.player.id,
    recent.map((r) => r.mix),
  );
  return {
    lastMvp: lastMvpMix ? { mix: lastMvpMix, player: profile.player } : null,
    bestRecent,
    // Clutches: os registrados no placar e os dos mapas importados da GC.
    clutchesWon:
      agg.clutchesWon +
      (await gcClutchesWon(
        profile.player.id,
        recent.map((r) => r.mix.id),
      ).catch(() => 0)),
    firstKills: agg.firstKills,
  };
}

/* --------------------------------- Mixes --------------------------------- */

export async function listMixes() {
  const ds = getDataSource();
  const [mixes, players] = await Promise.all([ds.listMixes(), ds.listPlayers()]);
  return { kind: ds.kind, mixes, players: new Map(players.map((p) => [p.id, p])) };
}

/** Mix pelo id ou pelo endereço amigável (/mixes/outubro13). */
export async function getMixDetail(idOrSlug: ID) {
  const ds = getDataSource();
  const param = decodeURIComponent(idOrSlug);
  let all = await ds.listMixes();
  let mix = (await ds.getMix(param)) ?? findMixBySlug(param, all);
  // Mix de outra liga pelo endereço amigável (ex.: link da aba Geral do perfil).
  if (!mix && ds.kind === "supabase") {
    setRequestLeague("geral");
    all = await ds.listMixes();
    mix = findMixBySlug(param, all);
  }
  if (!mix) return null;
  if (ds.kind === "supabase") {
    const league = await setRequestLeagueOfMatch(mix.id);
    // Mix de uma liga em que a pessoa não está: como se não existisse.
    if (league && !(await visibleLeagues()).some((l) => l.id === league.id)) return null;
    // Endereço amigável calculado entre os mixes da liga do mix.
    if (league) all = await ds.listMixes();
  }
  const id = mix.id;
  const [players, highlights] = await Promise.all([ds.listPlayers(), ds.listHighlights()]);
  const byId = new Map(players.map((p) => [p.id, p]));
  return {
    kind: ds.kind,
    mix,
    slug: mixSlug(mix, all),
    players: byId,
    scoreboard: buildScoreboard(mix, byId),
    mapScoreboards: mix.maps.map((m) => ({ map: m, rows: buildScoreboard(mix, byId, m.order) })),
    highlights: highlights.filter((h) => h.mixId === id),
  };
}

/* ------------------------------- Dashboard ------------------------------- */

export async function getDashboard() {
  const ds = getDataSource();
  const playerId = await ds.getCurrentPlayerId();
  const profile = playerId ? await getPlayerProfile(playerId) : null;
  if (!profile) return { kind: ds.kind, profile: null, highlights: null, players: new Map<ID, Player>() };
  const players = await ds.listPlayers();
  const highlights = await getPlayerHighlights(profile);
  return { kind: ds.kind, profile, highlights, players: new Map(players.map((p) => [p.id, p])) };
}

/* ----------------------------- Estatísticas ------------------------------ */

/** Recordes da liga no período (só leitura do histórico). Donos: jogadores com conta. */
export async function getLeagueRecords({ period = "all" }: { period?: RankingPeriod } = {}) {
  const ds = getDataSource();
  const [allMixes, players, history] = await Promise.all([
    ds.listMixes({ status: "finished" }),
    ds.listPlayers(),
    ds.getEloHistory(),
  ]);
  const since = sinceDate(ds.now(), period);
  const mixes = since ? allMixes.filter((m) => new Date(m.scheduledAt) >= since) : allMixes;
  const registered = new Set(players.map((p) => p.id));
  const records = computeRecords(mixes, history, (id) => registered.has(id));
  const now = ds.now();
  // "Novo" e o destaque: recordes da última semana.
  return { records, latest: latestBroken(records, now), newSince: new Date(now.getTime() - 7 * 86_400_000) };
}

export async function getCommunityStats({ period = "all" }: { period?: RankingPeriod } = {}) {
  const ds = getDataSource();
  const [allMixes, players, community] = await Promise.all([
    ds.listMixes({ status: "finished" }),
    ds.listPlayers(),
    ds.getCommunity(),
  ]);
  const since = sinceDate(ds.now(), period);
  const mixes = since ? allMixes.filter((m) => new Date(m.scheduledAt) >= since) : allMixes;
  const maps = new Map<MapId, { played: number; rounds: number; sideAWins: number; diff: number }>();
  for (const mix of mixes) {
    for (const m of mix.maps) {
      const entry = maps.get(m.mapId) ?? { played: 0, rounds: 0, sideAWins: 0, diff: 0 };
      entry.played += 1;
      entry.rounds += (m.scoreA ?? 0) + (m.scoreB ?? 0);
      // Diferença de rounds: quanto o mapa costuma ser equilibrado.
      entry.diff += Math.abs((m.scoreA ?? 0) - (m.scoreB ?? 0));
      if (m.winner === "A") entry.sideAWins += 1;
      maps.set(m.mapId, entry);
    }
  }
  // Quem jogou no período (com conta) e quantos jogaram no total (com convidados).
  const registered = new Set(players.map((p) => p.id));
  const inMixes = new Set(mixes.flatMap((m) => m.teams.flatMap((t) => t.playerIds)));
  // Vitórias de cada jogador em cada mapa (cada mapa vencido conta 1 para os 5 do time).
  const mapWins = new Map<MapId, Map<string, { wins: number; played: number }>>();
  for (const mix of mixes) {
    for (const m of mix.maps) {
      if (!m.winner) continue;
      const per = mapWins.get(m.mapId) ?? new Map<string, { wins: number; played: number }>();
      for (const team of mix.teams) {
        for (const id of team.playerIds) {
          const e = per.get(id) ?? { wins: 0, played: 0 };
          e.played += 1;
          if (team.side === m.winner) e.wins += 1;
          per.set(id, e);
        }
      }
      mapWins.set(m.mapId, per);
    }
  }
  // Mínimo de mixes para entrar nos líderes: 3, ou menos enquanto a comunidade jogou poucos.
  const minMixes = Math.min(3, Math.max(1, mixes.length));
  const leaders = players
    .map((player) => ({ player, stats: aggregatePlayer(player.id, mixes) }))
    .filter((r) => r.stats.mixes >= minMixes);

  return {
    kind: ds.kind,
    community,
    totals: {
      mixes: mixes.length,
      maps: mixes.reduce((s, m) => s + m.maps.length, 0),
      rounds: [...maps.values()].reduce((s, m) => s + m.rounds, 0),
      players: players.length,
      played: [...inMixes].filter((id) => registered.has(id)).length,
    },
    since,
    /** Ids dos mixes do período (ex.: para contar os Coringas). */
    mixIds: mixes.map((m) => m.id),
    maps: [...maps.entries()].map(([mapId, v]) => ({ mapId, ...v })).sort((a, b) => b.played - a.played),
    leaders,
    minMixes,
    players,
    names: Object.fromEntries(players.map((p) => [p.id, p.nickname])) as Record<string, string>,
    avatars: Object.fromEntries(players.map((p) => [p.id, p.avatarUrl])) as Record<string, string | null>,
    mapWinners: [...mapWins.entries()].map(([mapId, per]) => ({
      mapId,
      players: [...per.entries()]
        .map(([playerId, v]) => ({ playerId, ...v }))
        .sort((a, b) => b.wins - a.wins || a.played - b.played),
    })),
  };
}

export async function getHighlightsFeed() {
  const ds = getDataSource();
  const [highlights, mixes, players, league] = await Promise.all([
    ds.listHighlights(),
    ds.listMixes(),
    ds.listPlayers(),
    getCurrentLeague(),
  ]);
  const ids = new Set(mixes.map((m) => m.id));
  // Clipe sem mix: só na liga de quem aparece nele (membro ativo da liga atual). Antes
  // aparecia em todas as ligas para os admins (ex.: clipes do Lanterna no ZamaMIX).
  const members = league ? new Set((await ds.getElos()).keys()) : null;
  return {
    kind: ds.kind,
    // Clipes dos mixes da liga atual (e os sem mix de jogadores da liga).
    highlights: highlights.filter((h) =>
      h.mixId ? ids.has(h.mixId) : !members || (!!h.playerId && members.has(h.playerId)),
    ),
    mixes: new Map(mixes.map((m) => [m.id, m])),
    players: new Map(players.map((p) => [p.id, p])),
  };
}

/** Perfil pelo id ou pelo nick do endereço (/jogadores/barker). */
export async function resolvePlayerProfile(idOrSlug: string): Promise<PlayerProfile | null> {
  const param = decodeURIComponent(idOrSlug);
  const direct = /^[0-9a-f-]{36}$/i.test(param) || !/^[a-z0-9-]+$/.test(param) ? await getPlayerProfile(param) : null;
  if (direct) return direct;
  const slug = playerSlug(param);
  const match = (await getDataSource().listPlayers()).find((p) => playerSlug(p.nickname) === slug || p.id === param);
  return match ? getPlayerProfile(match.id) : null;
}

/** Id do jogador pelo id ou pelo nick do endereço. */
export async function resolvePlayerId(idOrSlug: string): Promise<ID | null> {
  const param = decodeURIComponent(idOrSlug);
  const players = await getDataSource().listPlayers();
  if (players.some((p) => p.id === param)) return param;
  const slug = playerSlug(param);
  return players.find((p) => playerSlug(p.nickname) === slug)?.id ?? null;
}

/**
 * Abas de liga do perfil: as ligas em que o jogador joga e, com mais de uma, "Geral"
 * (todos os mixes, sem ELO). Escolhe a aba das consultas desta página: a pedida em
 * `?liga=`, senão a liga do topo (se ele joga nela), senão a primeira dele.
 */
export async function chooseProfileLeague(
  playerId: ID | null,
  wanted: unknown,
): Promise<{ tabs: League[]; active: string | null }> {
  if (!playerId || getDataSource().kind !== "supabase") return { tabs: [], active: null };
  const leagues = await playerLeagues(playerId);
  if (!leagues.length) return { tabs: [], active: null };
  const current = await getCurrentLeague();
  const active =
    wanted === "geral" && leagues.length > 1
      ? "geral"
      : typeof wanted === "string" && leagues.some((l) => l.slug === wanted)
        ? wanted
        : (leagues.find((l) => l.id === current?.id) ?? leagues[0]!).slug;
  setRequestLeague(active);
  return { tabs: leagues, active };
}
