import "server-only";
import { cache } from "react";
import { allstarClipUrl, allstarEmbedUrl } from "@/lib/allstar";
import { twitchClipEmbedUrl, twitchClipUrl } from "@/lib/twitch";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import type { DataSource, ListMixesOptions } from "@/services/data-source";
import type {
  Community,
  EloHistoryEntry,
  Highlight,
  HighlightKind,
  MapId,
  MapResult,
  Mix,
  Player,
  PlayerMapStats,
  TeamSide,
} from "@/types/domain";
import { getSession } from "../auth";
import { profileAvatars } from "../avatars";
import { cachedLeagueEloHistory, cachedLeagueMatches, cachedLeagueMembers, cachedProfiles } from "../cached-reads";
import { allPages, inChunks } from "../db-batch";
import { leagueScope } from "../league";
import type { League } from "@/lib/league";

/**
 * Dados reais (Supabase). Cada partida finalizada (`mix_matches`) vira um `Mix`;
 * as estatísticas por jogador ficam agregadas na partida (mapOrder 0).
 */

interface MatchRow {
  id: string;
  schedule_id: string | null;
  event_date: string;
  maps: { map_id: string; score_a: number; score_b: number }[];
  team_a_name: string | null;
  team_b_name: string | null;
  finalized_at: string;
}

interface RecordRow {
  match_id: string;
  user_id: string | null;
  player_name: string;
  team: TeamSide;
  kills: number;
  deaths: number;
  assists: number;
  first_kills: number;
  adr: number | null;
  kast: number | null;
  is_mvp: boolean;
  is_lanterna?: boolean;
}

async function client() {
  const supabase = await createSupabaseServerClient();
  if (!supabase) throw new Error("Supabase não configurado.");
  return supabase;
}

function toMix(match: MatchRow, records: RecordRow[], names: Map<string, string>): Mix {
  const maps: MapResult[] = match.maps.map((m, i) => ({
    order: i + 1,
    mapId: m.map_id as MapId,
    scoreA: m.score_a,
    scoreB: m.score_b,
    winner: m.score_a === m.score_b ? null : m.score_a > m.score_b ? "A" : "B",
  }));
  const rounds = maps.reduce((s, m) => s + (m.scoreA ?? 0) + (m.scoreB ?? 0), 0);
  const linked = records.filter((r) => r.user_id);
  const side = (s: TeamSide) => linked.filter((r) => r.team === s).map((r) => r.user_id!);
  const teamName = (s: TeamSide, custom: string | null) => {
    const first = side(s)[0];
    return custom || (first ? `Time ${names.get(first) ?? "?"}` : `Time ${s}`);
  };
  const stats: PlayerMapStats[] = linked.map((r) => ({
    playerId: r.user_id!,
    mapOrder: 0,
    side: r.team,
    kills: r.kills,
    assists: r.assists,
    deaths: r.deaths,
    firstKills: r.first_kills,
    ...(r.adr != null && rounds ? { roundsPlayed: rounds, damage: Math.round(Number(r.adr) * rounds) } : {}),
    ...(r.kast != null && rounds ? { roundsPlayed: rounds, kastRounds: Math.round((Number(r.kast) / 100) * rounds) } : {}),
  }));
  const [d, mo] = [match.event_date.slice(8, 10), match.event_date.slice(5, 7)];
  return {
    id: match.id,
    communityId: "principal",
    name: `Mix de ${d}/${mo}`,
    scheduledAt: `${match.event_date}T23:00:00Z`,
    status: "finished",
    organizerIds: [],
    teams: [
      { side: "A", name: teamName("A", match.team_a_name), captainId: side("A")[0] ?? null, playerIds: side("A") },
      { side: "B", name: teamName("B", match.team_b_name), captainId: side("B")[0] ?? null, playerIds: side("B") },
    ],
    maps,
    stats,
    mvpPlayerId: linked.find((r) => r.is_mvp)?.user_id ?? null,
    lanternaPlayerId: linked.find((r) => r.is_lanterna)?.user_id ?? null,
    twitchUrl: null,
    highlightIds: [],
  };
}

type Scope = League | "all" | null;
/**
 * Escopo como texto, para o cache por requisição: "-" (sem as migrações das ligas:
 * sem filtro), "all" (aba Geral do perfil) ou o id da liga. A chave carrega tudo o
 * que a busca usa, então a função em cache não depende de nenhum estado guardado
 * (fora da renderização o `cache` do React não memoriza e só repassa a chamada).
 */
type ScopeKey = string;
const scopeKey = (scope: Scope): ScopeKey => (scope === null ? "-" : scope === "all" ? "all" : scope.id);
/** Id da liga para filtrar, ou null (sem filtro: "-" e "all"). */
const scopeLeagueId = (key: ScopeKey) => (key === "-" || key === "all" ? null : key);

/** Nomes de todos os perfis (uma busca por requisição; entre requisições, no cache). */
const profileNames = cache(async () => {
  const cached = await cachedProfiles();
  if (cached) return new Map(cached.map((p) => [p.id, p.display_name]));
  const supabase = await client();
  const { data } = await supabase.from("profiles").select("id, display_name");
  return new Map((data ?? []).map((p) => [p.id as string, p.display_name as string]));
});

/**
 * Mixes, deduplicados por requisição (React `cache`): o dashboard e o PICK pediam
 * o mesmo histórico várias vezes. A chave inclui a liga do escopo, então trocar
 * de liga no meio da página busca de novo.
 */
async function loadMixes(filter?: { id?: string; playerId?: string }) {
  // Mix aberto pelo id: aparece em qualquer liga (o escopo não entra).
  const key = filter?.id ? "-" : scopeKey(await leagueScope());
  return loadMixesCached(key, filter?.id ?? null, filter?.playerId ?? null);
}

const loadMixesCached = cache(async (key: ScopeKey, id: string | null, playerId: string | null) => {
  // Mixes de uma liga (a do escopo, que a pessoa pode ver): do cache entre requisições.
  // O mix aberto pelo id e a aba Geral continuam lendo com o cliente do usuário.
  const leagueId = scopeLeagueId(key);
  if (leagueId && !id) {
    const [cached, names] = await Promise.all([cachedLeagueMatches(leagueId), profileNames()]);
    if (cached) return mixesFromRows(cached.matches, cached.records, names, playerId);
  }
  return loadMixesRaw({ id: id ?? undefined, playerId: playerId ?? undefined }, leagueId);
});

/** Monta os mixes a partir das linhas (com `playerId`: só os mixes em que ele jogou). */
function mixesFromRows(matches: MatchRow[], records: RecordRow[], names: Map<string, string>, playerId: string | null) {
  const byMatch = new Map<string, RecordRow[]>();
  for (const r of records) {
    const list = byMatch.get(r.match_id);
    if (list) list.push(r);
    else byMatch.set(r.match_id, [r]);
  }
  return matches
    .filter((m) => !playerId || (byMatch.get(m.id) ?? []).some((r) => r.user_id === playerId))
    .map((m) => toMix(m, byMatch.get(m.id) ?? [], names));
}

async function loadMixesRaw(filter: { id?: string; playerId?: string }, leagueId: string | null) {
  const supabase = await client();
  // Tudo em partes: o Supabase corta em 1000 linhas sem avisar, e filtros `in` com
  // centenas de ids passam do tamanho de endereço.
  let matchIds: string[] | null = null;
  if (filter.playerId) {
    const mine = await allPages<{ match_id: string }>((from, to) =>
      supabase
        .from("player_match_records")
        .select("match_id")
        .eq("user_id", filter.playerId!)
        .order("match_id")
        .range(from, to),
    );
    matchIds = [...new Set(mine.map((r) => r.match_id))];
    if (!matchIds.length) return [];
  }
  const base = () => {
    let q = supabase.from("mix_matches").select("*");
    if (filter.id) q = q.eq("id", filter.id);
    // Só os mixes da liga atual (o mix aberto pelo endereço aparece em qualquer liga).
    else if (leagueId) q = q.eq("league_id", leagueId);
    return q;
  };
  let matches: MatchRow[];
  try {
    matches = matchIds
      ? await inChunks<MatchRow>(matchIds, 100, (ids) => base().in("id", ids))
      : await allPages<MatchRow>((from, to) =>
          base().order("event_date", { ascending: false }).order("id").range(from, to),
        );
  } catch (error) {
    throw new Error(`Falha ao carregar partidas: ${error instanceof Error ? error.message : error}`);
  }
  if (!matches.length) return [];
  matches.sort((a, b) => (a.event_date < b.event_date ? 1 : a.event_date > b.event_date ? -1 : 0));

  const [records, names] = await Promise.all([
    inChunks<RecordRow>(
      matches.map((m) => m.id),
      50,
      (ids) =>
        supabase
          .from("player_match_records")
          .select(
            "match_id, user_id, player_name, team, kills, deaths, assists, first_kills, adr, kast, is_mvp, is_lanterna",
          )
          .in("match_id", ids),
    ),
    profileNames(),
  ]);
  return mixesFromRows(matches, records, names, null);
}

/** Histórico de ELO numa liga (recalculado pelo banco a cada mix). */
const leagueEloHistory = cache(leagueEloHistoryRaw);

async function leagueEloHistoryRaw(leagueId: string, playerId?: string): Promise<EloHistoryEntry[]> {
  const cached = await cachedLeagueEloHistory(leagueId);
  if (cached) {
    const outcome = new Map(
      cached.outcomes.map((r) => [
        `${r.match_id}:${r.user_id}`,
        r.wins > r.losses ? "win" : r.wins < r.losses ? "loss" : "draw",
      ]),
    );
    return cached.rows
      .filter((h) => !playerId || h.user_id === playerId)
      .map(
        (h): EloHistoryEntry => ({
          playerId: h.user_id,
          communityId: leagueId,
          mixId: h.match_id,
          date: `${h.event_date}T23:00:00Z`,
          eloBefore: h.elo_before,
          eloAfter: h.elo_after,
          result: (outcome.get(`${h.match_id}:${h.user_id}`) as EloHistoryEntry["result"]) ?? "draw",
        }),
      );
  }
  const supabase = await client();
  // Em páginas (uma linha por jogador e mix: passa de 1000), com uma consulta nova por página.
  const data = await allPages<Record<string, unknown>>((from, to) => {
    let query = supabase
      .from("league_elo_history")
      .select("user_id, match_id, event_date, elo_before, elo_after, record_id")
      .eq("league_id", leagueId);
    if (playerId) query = query.eq("user_id", playerId);
    return query.order("event_date", { ascending: true }).order("user_id").range(from, to);
  }).catch(() => []);
  const rows = data.filter((h) => h.elo_before !== h.elo_after);
  const ids = [...new Set(rows.map((h) => h.match_id as string))];
  const records = await inChunks<Record<string, unknown>>(ids, 50, (chunk) =>
    supabase.from("player_match_records").select("match_id, user_id, wins, losses").in("match_id", chunk),
  ).catch(() => []);
  const result = new Map(
    records.map((r) => [
      `${r.match_id}:${r.user_id}`,
      (r.wins as number) > (r.losses as number) ? "win" : (r.wins as number) < (r.losses as number) ? "loss" : "draw",
    ]),
  );
  return rows.map(
    (h): EloHistoryEntry => ({
      playerId: h.user_id as string,
      communityId: leagueId,
      mixId: h.match_id as string,
      date: `${h.event_date as string}T23:00:00Z`,
      eloBefore: h.elo_before as number,
      eloAfter: h.elo_after as number,
      result: (result.get(`${h.match_id}:${h.user_id}`) as EloHistoryEntry["result"]) ?? "draw",
    }),
  );
}

/** ELO dos jogadores no escopo (uma busca por requisição e liga). */
const elosCached = cache(async (key: ScopeKey): Promise<Map<string, number>> => {
  if (key === "all") return new Map();
  const leagueId = scopeLeagueId(key);
  const cached = leagueId ? await cachedLeagueMembers(leagueId) : null;
  if (cached) return new Map(cached.filter((m) => m.active !== false).map((m) => [m.user_id, m.elo]));
  const supabase = await client();
  if (leagueId) {
    // Só os membros ativos (quem saiu da liga some do ranking e da lista dela).
    const { data, error } = await supabase
      .from("league_members")
      .select("user_id, elo, active")
      .eq("league_id", leagueId);
    const rows = error
      ? ((await supabase.from("league_members").select("user_id, elo").eq("league_id", leagueId)).data ?? [])
      : (data ?? []).filter((p) => p.active !== false);
    return new Map(rows.map((p) => [p.user_id as string, p.elo as number]));
  }
  const { data } = await supabase.from("profiles").select("id, elo");
  return new Map((data ?? []).map((p) => [p.id as string, p.elo as number]));
});

export const supabaseDataSource: DataSource = {
  kind: "supabase",
  now: () => new Date(),

  async getCommunity(): Promise<Community> {
    const supabase = await client();
    const scope = await leagueScope();
    if (scope && scope !== "all") {
      return { id: scope.id, slug: scope.slug, name: scope.name, startingElo: 0, createdAt: new Date().toISOString() };
    }
    const { data } = await supabase
      .from("communities")
      .select("id, slug, name, description, created_at")
      .eq("slug", "principal").maybeSingle();
    return {
      id: data?.id ?? "principal",
      slug: data?.slug ?? "principal",
      name: data?.name ?? "MeuMix",
      description: data?.description ?? undefined,
      startingElo: 0,
      createdAt: data?.created_at ?? new Date().toISOString(),
    };
  },

  async getCurrentPlayerId() {
    return (await getSession())?.id ?? null;
  },

  listPlayers: cache(async (): Promise<Player[]> => {
    const cached = await cachedProfiles();
    if (cached)
      return cached.map((p) => ({
        id: p.id,
        nickname: p.display_name,
        avatarUrl: p.avatar_url,
        steamId: p.steam_id,
        createdAt: p.created_at,
      }));
    const supabase = await client();
    const [{ data }, steam] = await Promise.all([
      supabase.from("profiles").select("id, display_name, faceit_player_id, created_at"),
      profileAvatars(),
    ]);
    return (data ?? []).map((p) => ({
      id: p.id as string,
      nickname: p.display_name as string,
      avatarUrl: steam.get(p.id as string)?.avatarUrl ?? null,
      steamId: steam.get(p.id as string)?.steamId ?? null,
      createdAt: p.created_at as string,
    }));
  }),

  async getPlayer(id) {
    const supabase = await client();
    const [{ data: p }, steam] = await Promise.all([
      supabase.from("profiles").select("id, display_name, created_at").eq("id", id).maybeSingle(),
      profileAvatars([id]),
    ]);
    return p
      ? {
          id: p.id as string,
          nickname: p.display_name as string,
          avatarUrl: steam.get(id)?.avatarUrl ?? null,
          steamId: steam.get(id)?.steamId ?? null,
          createdAt: p.created_at as string,
        }
      : null;
  },

  async getElos() {
    return elosCached(scopeKey(await leagueScope()));
  },

  async listMixes({ playerId, status, limit }: ListMixesOptions = {}) {
    const statuses = status == null ? null : Array.isArray(status) ? status : [status];
    if (statuses && !statuses.includes("finished")) return [];
    const mixes = await loadMixes({ playerId });
    return limit ? mixes.slice(0, limit) : mixes;
  },

  async getMix(id) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
    // Mix da liga atual: já está no cache da liga (sem ir ao banco de novo). De outra
    // liga (link da aba Geral), lê direto com o cliente do usuário, como antes.
    const scope = await leagueScope();
    if (scope && scope !== "all") {
      const [cached, names] = await Promise.all([cachedLeagueMatches(scope.id), profileNames()]);
      const match = cached?.matches.find((m) => m.id === id);
      if (cached && match) return mixesFromRows([match], cached.records, names, null)[0] ?? null;
    }
    return (await loadMixes({ id }))[0] ?? null;
  },

  async getEloHistory(playerId) {
    const supabase = await client();
    const scope = await leagueScope();
    if (scope === "all") return [];
    if (scope) return leagueEloHistory(scope.id, playerId);
    let query = supabase
      .from("elo_change_logs")
      .select("user_id, match_id, old_elo, new_elo, created_at")
      .order("created_at", { ascending: true });
    if (playerId) query = query.eq("user_id", playerId);
    const { data } = await query;
    const { data: records } = await supabase.from("player_match_records").select("match_id, user_id, wins, losses");
    const result = new Map(
      (records ?? []).map((r) => [
        `${r.match_id}:${r.user_id}`,
        (r.wins as number) > (r.losses as number) ? "win" : (r.wins as number) < (r.losses as number) ? "loss" : "draw",
      ]),
    );
    return (data ?? []).map(
      (h): EloHistoryEntry => ({
        playerId: h.user_id as string,
        communityId: "principal",
        mixId: (h.match_id as string) ?? "",
        date: h.created_at as string,
        eloBefore: h.old_elo as number,
        eloAfter: h.new_elo as number,
        result: (result.get(`${h.match_id}:${h.user_id}`) as EloHistoryEntry["result"]) ?? "draw",
      }),
    );
  },

  async listHighlights() {
    const supabase = await client();
    const { data, error } = await supabase
      .from("clips")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(300);
    // Sem a migração 0018 ainda: só não mostra clipes.
    if (error || !data) return [];
    return data.map((c): Highlight => {
      const twitch = c.provider === "twitch";
      return {
        id: c.id as string,
        mixId: (c.match_id as string | null) ?? "",
        playerId: c.user_id as string,
        kind: c.kind as HighlightKind,
        title: c.title as string,
        url: twitch ? twitchClipUrl(c.clip_id as string) : allstarClipUrl(c.clip_id as string),
        embedUrl: twitch ? twitchClipEmbedUrl(c.clip_id as string) : allstarEmbedUrl(c.clip_id as string),
        videoUrl: (c.video_url as string | null | undefined) ?? null,
        thumbnailUrl: (c.thumbnail_url as string | null | undefined) ?? null,
        createdBy: (c.created_by as string | null) ?? null,
        createdAt: c.created_at as string,
        source: twitch ? "twitch" : "allstar",
      };
    });
  },
};
