import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CacheUnavailable, DATA_TAGS, sharedCache } from "@/lib/shared-cache";
import { summarizeGc } from "@/lib/gc-summary";
import { allPages, inChunks } from "./db-batch";

/**
 * Leituras guardadas no cache entre requisições (src/lib/shared-cache.ts). Leem pelo
 * servidor (a mesma resposta serve para todos), então só recebem o que quem chama já
 * validou: o id de uma liga que a pessoa pode ver (`leagueScope`/`getCurrentLeague`
 * só devolvem ligas visíveis) ou dados que qualquer pessoa logada já vê (nomes, ligas,
 * níveis). Cada função devolve `null` se não puder usar o cache; aí vale o caminho antigo.
 */

function admin() {
  const db = createSupabaseAdminClient();
  if (!db) throw new CacheUnavailable("sem a chave do servidor");
  return db;
}

/** Linhas por mix (10 jogadores + reservas): lotes de 50 mixes ficam bem abaixo do limite de 1000. */
const MATCHES_PER_QUERY = 50;

export interface CachedMatchRow {
  id: string;
  schedule_id: string | null;
  event_date: string;
  maps: { map_id: string; score_a: number; score_b: number }[];
  team_a_name: string | null;
  team_b_name: string | null;
  finalized_at: string;
}
export interface CachedRecordRow {
  match_id: string;
  user_id: string | null;
  player_name: string;
  team: "A" | "B";
  kills: number;
  deaths: number;
  assists: number;
  first_kills: number;
  adr: number | null;
  kast: number | null;
  is_mvp: boolean;
  is_lanterna?: boolean;
}

/** Todos os mixes finalizados de uma liga, com as linhas de cada jogador. */
export const cachedLeagueMatches = sharedCache(
  "liga:mixes",
  async (leagueId: string) => {
    const db = admin();
    const { data, error } = await db
      .from("mix_matches")
      .select("id, schedule_id, event_date, maps, team_a_name, team_b_name, finalized_at")
      .eq("league_id", leagueId)
      .order("event_date", { ascending: false });
    if (error) throw new Error(error.message);
    const matches = (data ?? []) as CachedMatchRow[];
    const records = await inChunks<CachedRecordRow>(
      matches.map((m) => m.id),
      MATCHES_PER_QUERY,
      (ids) =>
        db
          .from("player_match_records")
          .select(
            "match_id, user_id, player_name, team, kills, deaths, assists, first_kills, adr, kast, is_mvp, is_lanterna",
          )
          .in("match_id", ids),
    );
    return { matches, records };
  },
  { ttl: 120, tags: [DATA_TAGS.history] },
);

export interface CachedEloRow {
  user_id: string;
  match_id: string;
  event_date: string;
  elo_before: number;
  elo_after: number;
}

/** Histórico de ELO de uma liga (todos os jogadores) e o resultado de cada um em cada mix. */
export const cachedLeagueEloHistory = sharedCache(
  "liga:elo-historico",
  async (leagueId: string) => {
    const db = admin();
    // Uma linha por jogador e mix: passa de 1000 com o tempo, então vem em páginas.
    const all = await allPages<CachedEloRow>((from, to) =>
      db
        .from("league_elo_history")
        .select("user_id, match_id, event_date, elo_before, elo_after")
        .eq("league_id", leagueId)
        .order("event_date", { ascending: true })
        .order("user_id", { ascending: true })
        .range(from, to),
    );
    const rows = all.filter((h) => h.elo_before !== h.elo_after);
    const outcomes = await inChunks<{ match_id: string; user_id: string; wins: number; losses: number }>(
      [...new Set(rows.map((h) => h.match_id))],
      MATCHES_PER_QUERY,
      (ids) => db.from("player_match_records").select("match_id, user_id, wins, losses").in("match_id", ids),
    );
    return { rows, outcomes };
  },
  { ttl: 120, tags: [DATA_TAGS.history, DATA_TAGS.members] },
);

/** Membros de uma liga com o ELO (inclui quem saiu: `active` false). */
export const cachedLeagueMembers = sharedCache(
  "liga:membros",
  async (leagueId: string) => {
    const db = admin();
    const full = await db.from("league_members").select("user_id, elo, active").eq("league_id", leagueId);
    if (!full.error) return (full.data ?? []) as { user_id: string; elo: number; active: boolean | null }[];
    // Sem a migração 0049 (sem a coluna active): todos contam como ativos.
    const basic = await db.from("league_members").select("user_id, elo").eq("league_id", leagueId);
    if (basic.error) throw new Error(basic.error.message);
    return ((basic.data ?? []) as { user_id: string; elo: number }[]).map((m) => ({ ...m, active: null }));
  },
  { ttl: 120, tags: [DATA_TAGS.members] },
);

/** Ligas em que uma pessoa é membro ativo. */
export const cachedMemberLeagueIds = sharedCache(
  "membro:ligas",
  async (userId: string) => {
    const db = admin();
    const active = await db.from("league_members").select("league_id").eq("user_id", userId).eq("active", true);
    const { data, error } = active.error
      ? await db.from("league_members").select("league_id").eq("user_id", userId)
      : active;
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => r.league_id as string);
  },
  { ttl: 120, tags: [DATA_TAGS.members] },
);

export interface CachedProfileRow {
  id: string;
  display_name: string;
  created_at: string;
  avatar_url: string | null;
  steam_id: string | null;
  steam_url: string | null;
}

/** Nome, foto e Steam de todos os perfis (o que as listas e rankings mostram). */
export const cachedProfiles = sharedCache(
  "perfis",
  async () => {
    const db = admin();
    const full = await db.from("profiles").select("id, display_name, created_at, avatar_url, steam_id, steam_url");
    if (!full.error) return (full.data ?? []) as CachedProfileRow[];
    // Sem a migração 0009 (sem foto/Steam): só o nome.
    const basic = await db.from("profiles").select("id, display_name, created_at");
    if (basic.error) throw new Error(basic.error.message);
    return ((basic.data ?? []) as Pick<CachedProfileRow, "id" | "display_name" | "created_at">[]).map((p) => ({
      ...p,
      avatar_url: null,
      steam_id: null,
      steam_url: null,
    }));
  },
  { ttl: 120, tags: [DATA_TAGS.profiles] },
);

export interface CachedLeagueRow {
  id: string;
  slug: string;
  name: string;
  weekday: number | null;
  sort_order: number | null;
  /** Sem a migração 0072: ausente. */
  logo_updated_at?: string | null;
}

/** Linhas das ligas, com a versão da foto (sem a migração 0072, sem ela). */
export async function readLeagueRows(db: { from: ReturnType<typeof admin>["from"] }) {
  const withLogo = await db
    .from("communities")
    .select("id, slug, name, weekday, sort_order, logo_updated_at")
    .order("sort_order");
  if (withLogo.error?.code !== "42703") return withLogo;
  return db.from("communities").select("id, slug, name, weekday, sort_order").order("sort_order");
}

/** As ligas e se já existe algum membro (sem membros: as migrações das ligas não rodaram). */
export const cachedLeagues = sharedCache(
  "ligas",
  async () => {
    const db = admin();
    const [{ data, error }, members] = await Promise.all([
      readLeagueRows(db),
      db.from("league_members").select("league_id", { head: true, count: "exact" }),
    ]);
    if (error) throw new Error(error.message);
    return { rows: (data ?? []) as CachedLeagueRow[], membersTable: !members.error };
  },
  { ttl: 600, tags: [DATA_TAGS.leagues, DATA_TAGS.members] },
);

/** Faixas de nível configuradas no admin. */
export const cachedLevels = sharedCache(
  "niveis",
  async () => {
    const { data, error } = await admin().from("level_configs").select("level, elo_min, elo_max, color").order("level");
    if (error) throw new Error(error.message);
    return (data ?? []) as { level: number; elo_min: number; elo_max: number; color: string }[];
  },
  { ttl: 600, tags: [DATA_TAGS.levels] },
);

/**
 * Dados da GC somados de uma liga (desde `since`, "AAAA-MM-DD", ou "" para todos). O
 * JSON de cada mapa é grande: fica guardada só a soma (pequena), reaproveitada pela
 * página de Estatísticas e pelos perfis (antes, cada abertura de perfil lia a liga inteira).
 */
export const cachedLeagueGcStats = sharedCache(
  "liga:gc-soma",
  async (leagueId: string, since: string) => {
    const db = admin();
    let ids = db.from("mix_matches").select("id").eq("league_id", leagueId);
    if (since) ids = ids.gte("event_date", since);
    const { data: matches, error } = await ids;
    if (error) throw new Error(error.message);
    // Até 5 mapas por mix: lotes de 50 mixes ficam abaixo do limite de 1000 linhas.
    const rows = await inChunks<{ match_id: string; map_order: number; map_id: string; data: unknown }>(
      (matches ?? []).map((m) => m.id as string),
      MATCHES_PER_QUERY,
      (chunk) =>
        db
          .from("match_gc_maps")
          .select("match_id, map_order, map_id, data")
          .in("match_id", chunk)
          .order("match_id")
          .order("map_order"),
    );
    // Na ordem dos mixes e dos mapas (a mesma da leitura antiga, numa consulta só).
    rows.sort((a, b) => (a.match_id < b.match_id ? -1 : a.match_id > b.match_id ? 1 : a.map_order - b.map_order));
    return summarizeGc(rows);
  },
  { ttl: 300, tags: [DATA_TAGS.history] },
);

/* ------------------------------------------------------------------------------------
 * Leituras que TODA página fazia (incidente de 21/12: ~50 consultas por página aberta).
 * São tabelas de leitura pública (feature_settings, app_settings, maps, mix_skips) ou
 * colunas públicas dos perfis: a resposta pelo servidor é a mesma que cada pessoa lia.
 * As ações do admin que gravam nelas usam o `revalidatePath` de shared-cache (apaga na hora).
 * ------------------------------------------------------------------------------------ */

/** Funções ligadas/desligadas (feature_settings). */
export const cachedFeatureRows = sharedCache(
  "config:funcoes",
  async () => {
    const { data, error } = await admin().from("feature_settings").select("feature_key, enabled");
    if (error) throw new Error(error.message);
    return (data ?? []) as { feature_key: string; enabled: boolean }[];
  },
  { ttl: 60, tags: [DATA_TAGS.config] },
);

/** Faixas das patentes (app_settings "rank_mins", JSON). `null` do cache = sem cache. */
export const cachedRankMins = sharedCache(
  "config:patentes",
  async () => {
    const { data, error } = await admin().from("app_settings").select("value").eq("key", "rank_mins").maybeSingle();
    if (error) throw new Error(error.message);
    return { value: ((data?.value as string | null | undefined) ?? null) as string | null };
  },
  { ttl: 60, tags: [DATA_TAGS.config] },
);

/** Música de fundo (app_settings "music_url"). Embrulhado: `null` do cache = sem cache. */
export const cachedMusicUrl = sharedCache(
  "config:musica",
  async () => {
    const { data, error } = await admin().from("app_settings").select("value").eq("key", "music_url").maybeSingle();
    if (error) throw new Error(error.message);
    return { value: ((data?.value as string | null | undefined) ?? null) as string | null };
  },
  { ttl: 60, tags: [DATA_TAGS.config] },
);

export interface CachedMapRow {
  id: string;
  name: string;
  short_name: string | null;
  active: boolean;
  sort_order: number | null;
}

/** Mapas cadastrados, na ordem do admin (sem a migração 0010: caminho antigo). */
export const cachedMaps = sharedCache(
  "config:mapas",
  async () => {
    const { data, error } = await admin()
      .from("maps")
      .select("id, name, short_name, active, sort_order")
      .order("sort_order")
      .order("name");
    if (error) throw new Error(error.message);
    return (data ?? []) as CachedMapRow[];
  },
  { ttl: 120, tags: [DATA_TAGS.config] },
);

/** Mixes cancelados (mix_skips). */
export const cachedSkips = sharedCache(
  "config:cancelados",
  async () => {
    const { data, error } = await admin().from("mix_skips").select("schedule_id, event_date");
    if (error) throw new Error(error.message);
    return (data ?? []) as { schedule_id: string; event_date: string }[];
  },
  { ttl: 120, tags: [DATA_TAGS.config] },
);

/**
 * Agendas ativas de todas as ligas (para "qual liga tem mix hoje"). Quem usa só cruza com
 * ligas que a pessoa já pode ver, então ler todas não mostra nada a mais.
 */
export const cachedActiveSchedules = sharedCache(
  "config:agendas-ativas",
  async () => {
    const { data, error } = await admin()
      .from("mix_schedules")
      .select("community_id, recurrence_kind, weekday, event_date")
      .eq("active", true);
    if (error) throw new Error(error.message);
    return (data ?? []) as {
      community_id: string;
      recurrence_kind: string;
      weekday: number | null;
      event_date: string | null;
    }[];
  },
  { ttl: 120, tags: [DATA_TAGS.config] },
);

/**
 * Agendas ativas completas (as colunas que o mix usa + a liga). Leitura do servidor: quem usa
 * filtra por uma liga que a pessoa já pode ver (a do topo) ou por uma agenda em que ela está
 * inscrita. Só o admin grava agendas, por ações que apagam o cache na hora.
 */
export interface CachedScheduleRow {
  id: string;
  community_id: string;
  recurrence_kind: "weekly" | "once";
  weekday: number | null;
  event_date: string | null;
  event_time: string;
  registration_opens_at: string;
  max_players: number;
  active: boolean;
  created_by: string | null;
  created_at: string;
}
export const cachedScheduleRows = sharedCache(
  "config:agendas-completas",
  async () => {
    const { data, error } = await admin()
      .from("mix_schedules")
      .select(
        "id, community_id, recurrence_kind, weekday, event_date, event_time, registration_opens_at, max_players, active, created_by, created_at",
      )
      .eq("active", true)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as CachedScheduleRow[];
  },
  { ttl: 120, tags: [DATA_TAGS.config] },
);

/** Canal da Twitch de cada perfil que tem um. */
export const cachedTwitchLogins = sharedCache(
  "perfis:twitch",
  async () => {
    const { data, error } = await admin().from("profiles").select("id, twitch_login").not("twitch_login", "is", null);
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; twitch_login: string | null }[];
  },
  { ttl: 120, tags: [DATA_TAGS.profiles] },
);

/** Canal do YouTube de cada perfil que tem um. */
export const cachedYoutubeLinks = sharedCache(
  "perfis:youtube",
  async () => {
    const { data, error } = await admin()
      .from("profiles")
      .select("id, youtube_channel_id, youtube_handle")
      .not("youtube_channel_id", "is", null);
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; youtube_channel_id: string | null; youtube_handle: string | null }[];
  },
  { ttl: 120, tags: [DATA_TAGS.profiles] },
);

/** Nome e papel na plataforma de quem está logado (lido em toda página pela sessão). */
export const cachedSessionProfile = sharedCache(
  "sessao:perfil",
  async (userId: string) => {
    const { data, error } = await admin().from("profiles").select("display_name, role").eq("id", userId).maybeSingle();
    if (error) throw new Error(error.message);
    return { row: (data ?? null) as { display_name: string | null; role: string | null } | null };
  },
  { ttl: 60, tags: [DATA_TAGS.profiles] },
);

export interface CachedMembershipRow {
  league_id: string;
  role: string;
  slug: string;
  sort_order: number | null;
  weekday: number | null;
}

/** Ligas ativas de quem está logado, com o papel em cada uma (lido em toda página pela sessão). */
export const cachedMemberships = sharedCache(
  "sessao:ligas",
  async (userId: string) => {
    const { data, error } = await admin()
      .from("league_members")
      .select("league_id, role, active, communities(slug, sort_order, weekday)")
      .eq("user_id", userId)
      .eq("active", true);
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => {
      const c = (Array.isArray(r.communities) ? r.communities[0] : r.communities) as
        { slug: string; sort_order: number | null; weekday: number | null } | null | undefined;
      return {
        league_id: r.league_id as string,
        role: r.role as string,
        slug: c?.slug ?? "",
        sort_order: c?.sort_order ?? null,
        weekday: c?.weekday ?? null,
      } satisfies CachedMembershipRow;
    });
  },
  { ttl: 60, tags: [DATA_TAGS.members, DATA_TAGS.leagues] },
);
