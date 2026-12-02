import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CacheUnavailable, DATA_TAGS, sharedCache } from "@/lib/shared-cache";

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

/** `in` em lotes: com centenas de mixes, um filtro só passaria do tamanho de endereço. */
async function inChunks<T>(ids: string[], run: (chunk: string[]) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
  const results = await Promise.all(chunks.map(run));
  const failed = results.find((r) => r.error);
  if (failed) throw new Error(`falha no banco: ${JSON.stringify(failed.error)}`);
  return results.flatMap((r) => r.data ?? []);
}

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
    const { data, error } = await db
      .from("league_elo_history")
      .select("user_id, match_id, event_date, elo_before, elo_after")
      .eq("league_id", leagueId)
      .order("event_date", { ascending: true });
    if (error) throw new Error(error.message);
    const rows = ((data ?? []) as CachedEloRow[]).filter((h) => h.elo_before !== h.elo_after);
    const outcomes = await inChunks<{ match_id: string; user_id: string; wins: number; losses: number }>(
      [...new Set(rows.map((h) => h.match_id))],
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
}

/** As ligas e se já existe algum membro (sem membros: as migrações das ligas não rodaram). */
export const cachedLeagues = sharedCache(
  "ligas",
  async () => {
    const db = admin();
    const [{ data, error }, members] = await Promise.all([
      db.from("communities").select("id, slug, name, weekday, sort_order").order("sort_order"),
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
