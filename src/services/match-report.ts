import "server-only";
import type { StatRow } from "@/lib/match-highlights";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { profileAvatars } from "./avatars";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { CacheUnavailable, DATA_TAGS, sharedCache } from "@/lib/shared-cache";
import { allPages } from "./db-batch";

export interface MatchReport {
  platform: "manual" | "gc" | "faceit";
  rows: StatRow[];
}

const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

/** RP do MeuMix gravado no recálculo da liga (0057); antes disso, o RP da GC. */
function rpOf(r: Record<string, unknown>, h: Record<string, unknown> | undefined) {
  const gc = num(r.rp) ?? 0;
  if (!h || h.rp_result == null) return { rp: gc, rpGc: null, rpResult: null, rpPerf: null, ptsAvg: null };
  return {
    rp: num(h.rp) ?? 0,
    rpGc: gc,
    rpResult: num(h.rp_result),
    rpPerf: num(h.rp_perf),
    ptsAvg: num(h.pts_avg),
  };
}

/** Estatísticas completas de uma partida finalizada (inclui convidados). */
export async function getMatchReport(matchId: string): Promise<MatchReport | null> {
  if (!/^[0-9a-f-]{36}$/i.test(matchId)) return null;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const [{ data: match }, { data: records, error }] = await Promise.all([
    supabase.from("mix_matches").select("platform").eq("id", matchId).maybeSingle(),
    // `*`: as colunas S/FA/MK/DROP só existem após a migração 0011.
    supabase.from("player_match_records").select("*").eq("match_id", matchId),
  ]);
  if (!match || error) return null;
  const ids = (records ?? []).map((r) => r.user_id as string | null).filter((id): id is string => !!id);
  const [avatars, { data: nicks }] = await Promise.all([
    profileAvatars(ids),
    ids.length ? supabase.from("profiles").select("id, display_name").in("id", ids) : Promise.resolve({ data: [] }),
  ]);
  const nickOf = new Map((nicks ?? []).map((p) => [p.id as string, p.display_name as string]));
  // ELO na liga do mix (sem a migração 0046: o ELO gravado no registro).
  const { data: leagueRows, error: leagueError } = await supabase
    .from("league_elo_history")
    // "*": as colunas do RP do MeuMix só existem após a migração 0056.
    .select("*")
    .eq("match_id", matchId);
  const leagueElo = leagueError ? null : new Map((leagueRows ?? []).map((h) => [h.record_id as string, h]));
  const before = (r: Record<string, unknown>) =>
    leagueElo ? num(leagueElo.get(r.id as string)?.elo_before) : num(r.elo_before);
  const after = (r: Record<string, unknown>) =>
    leagueElo ? num(leagueElo.get(r.id as string)?.elo_after) : num(r.elo_after);
  return {
    platform: (match.platform as MatchReport["platform"]) ?? "manual",
    rows: (records ?? []).map((r, i) => ({
      key: (r.id as string) ?? `r${i}`,
      userId: (r.user_id as string | null) ?? null,
      name: r.player_name as string,
      team: r.team as "A" | "B",
      elo: after(r) ?? before(r),
      eloDelta: r.calculate_elo !== false && after(r) != null && before(r) != null ? after(r)! - before(r)! : null,
      profileNick: r.user_id ? (nickOf.get(r.user_id as string) ?? null) : null,
      avatarUrl: r.user_id ? (avatars.get(r.user_id as string)?.avatarUrl ?? null) : null,
      k: r.kills ?? 0,
      a: r.assists ?? 0,
      d: r.deaths ?? 0,
      adr: num(r.adr),
      kast: num(r.kast),
      s: num(r.s),
      fa: r.fa ?? 0,
      mk: r.mk ?? 0,
      fk: r.first_kills ?? 0,
      tradedDeaths: num(r.traded_deaths),
      swingRounds: num(r.swing_rounds),
      clutch1v1: num(r.clutch_1v1_won),
      clutchNv: num(r.clutch_nv_won),
      ...rpOf(r, leagueElo?.get(r.id as string)),
      drop: r.drop_count ?? 0,
      isMvp: !!r.is_mvp,
      isLanterna: !!r.is_lanterna,
    })),
  };
}

/** Médias de um jogador nas outras partidas (base de comparação do mix). */
export interface PlayerAverage {
  mixes: number;
  kdr: number;
  adr: number | null;
  fk: number;
  kast: number | null;
  /** GC Rating e Swing médios nos mixes anteriores importados da GC (pelos rounds); null sem nenhum. */
  rating?: number | null;
  swing?: number | null;
}

type GcPlayerRow = { userId: string | null; rating: number | null; swing: number | null };

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/** Linhas usadas nas médias (do banco ou da função `player_averages`). */
type AvgRecord = {
  user_id: string;
  kills: number | null;
  deaths: number | null;
  first_kills: number | null;
  adr: unknown;
  kast: unknown;
};
type AvgGcMap = { rounds?: unknown[]; scoreA?: number; scoreB?: number; players?: GcPlayerRow[] };

/** A conta das médias (a mesma de sempre), a partir das linhas. */
export function averagesFromRows(
  records: AvgRecord[],
  gcMaps: AvgGcMap[],
  userIds: string[],
): Record<string, PlayerAverage> {
  const gcAcc = new Map<string, { rating: number; swing: number; rounds: number }>();
  const wanted = new Set(userIds);
  for (const m of gcMaps) {
    const rounds = m.rounds?.length || (m.scoreA ?? 0) + (m.scoreB ?? 0);
    for (const p of m.players ?? []) {
      if (!p.userId || !wanted.has(p.userId) || p.rating == null || !rounds) continue;
      const a = gcAcc.get(p.userId) ?? { rating: 0, swing: 0, rounds: 0 };
      a.rating += p.rating * rounds;
      a.swing += (p.swing ?? 0) * rounds;
      a.rounds += rounds;
      gcAcc.set(p.userId, a);
    }
  }
  const byUser = new Map<string, AvgRecord[]>();
  for (const r of records) {
    if (!wanted.has(r.user_id)) continue;
    const list = byUser.get(r.user_id);
    if (list) list.push(r);
    else byUser.set(r.user_id, [r]);
  }
  return Object.fromEntries(
    [...byUser].map(([id, rows]) => {
      const kills = rows.reduce((a, r) => a + (r.kills ?? 0), 0);
      const deaths = rows.reduce((a, r) => a + (r.deaths ?? 0), 0);
      const nums = (k: "adr" | "kast") => rows.map((r) => num(r[k])).filter((v): v is number => v != null);
      return [
        id,
        {
          mixes: rows.length,
          kdr: deaths ? kills / deaths : kills,
          adr: mean(nums("adr")),
          fk: mean(rows.map((r) => r.first_kills ?? 0)) ?? 0,
          kast: mean(nums("kast")),
          rating: gcAcc.has(id) ? gcAcc.get(id)!.rating / gcAcc.get(id)!.rounds : null,
          swing: gcAcc.has(id) ? gcAcc.get(id)!.swing / gcAcc.get(id)!.rounds : null,
        },
      ];
    }),
  );
}

/** Resposta da função `player_averages` (migração 0066) no mesmo formato. */
export function averagesFromRpc(
  rows: {
    user_id: string;
    mixes: number;
    kills: number;
    deaths: number;
    adr: number | null;
    fk: number | null;
    kast: number | null;
    gc_rating: number | null;
    gc_swing: number | null;
    gc_rounds: number | null;
  }[],
): Record<string, PlayerAverage> {
  return Object.fromEntries(
    rows.map((r) => {
      const kills = Number(r.kills);
      const deaths = Number(r.deaths);
      const gc = r.gc_rounds != null && Number(r.gc_rounds) > 0;
      return [
        r.user_id,
        {
          mixes: Number(r.mixes),
          kdr: deaths ? kills / deaths : kills,
          adr: r.adr == null ? null : Number(r.adr),
          fk: r.fk == null ? 0 : Number(r.fk),
          kast: r.kast == null ? null : Number(r.kast),
          rating: gc ? Number(r.gc_rating) / Number(r.gc_rounds) : null,
          swing: gc ? Number(r.gc_swing) / Number(r.gc_rounds) : null,
        },
      ];
    }),
  );
}

/**
 * Média de cada jogador nos mixes ANTERIORES a este (de todas as ligas), na mesma ordem do
 * Coringa: data, finalized_at, id. É a média "esperada" no dia do mix, que não muda com os
 * mixes seguintes; assim o "Geral" do Desempenho no mix e o Coringa são a mesma conta. O banco
 * faz a conta (função `player_averages_before`, migração 0069); sem ela, faz aqui.
 */
export async function playerAverages(matchId: string, userIds: string[]): Promise<Record<string, PlayerAverage>> {
  if (!userIds.length) return {};
  const ids = [...new Set(userIds)].sort();
  const cached = await cachedPlayerAverages(matchId, ids.join(","));
  if (cached) return cached;
  const supabase = await createSupabaseServerClient();
  if (!supabase) return {};
  return computeAverages(supabase, matchId, ids);
}

type Db = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

type MatchOrder = { id: string; event_date: string; finalized_at: string | null };
/** Ordem do Coringa (src/lib/coringa.ts): data, finalized_at, id. */
const orderKey = (m: MatchOrder) => [m.event_date, m.finalized_at ?? "", m.id] as const;
const before = (a: MatchOrder, b: MatchOrder) => {
  const [x, y] = [orderKey(a), orderKey(b)];
  return x[0] !== y[0] ? x[0] < y[0] : x[1] !== y[1] ? x[1] < y[1] : x[2] < y[2];
};

export async function computeAverages(db: Db, matchId: string, ids: string[]) {
  const rpc = await db.rpc("player_averages_before", { p_users: ids, p_match: matchId });
  if (!rpc.error) return averagesFromRpc(rpc.data ?? []);
  // Sem a função: os mixes anteriores e as linhas em partes (o Supabase corta em 1000 sem avisar).
  const matches = await allPages<MatchOrder>((from, to) =>
    db.from("mix_matches").select("id, event_date, finalized_at").order("id").range(from, to),
  ).catch(() => [] as MatchOrder[]);
  const cur = matches.find((m) => m.id === matchId);
  if (!cur) return {};
  const prev = new Set(matches.filter((m) => before(m, cur)).map((m) => m.id));
  const [records, gcRows] = await Promise.all([
    allPages<AvgRecord & { match_id: string }>((from, to) =>
      db
        .from("player_match_records")
        .select("match_id, user_id, kills, deaths, first_kills, adr, kast")
        .in("user_id", ids)
        .order("id")
        .range(from, to),
    ).catch(() => [] as (AvgRecord & { match_id: string })[]),
    // Rating e Swing: dos mixes anteriores importados da GC (sem a migração 0035, ficam sem).
    allPages<{ match_id: string; data: AvgGcMap }>((from, to) =>
      db.from("match_gc_maps").select("match_id, data").order("match_id").order("map_order").range(from, to),
    ).catch(() => [] as { match_id: string; data: AvgGcMap }[]),
  ]);
  return averagesFromRows(
    records.filter((r) => prev.has(r.match_id)),
    gcRows.filter((g) => prev.has(g.match_id)).map((g) => g.data),
    ids,
  );
}

/** As médias de um mix finalizado mudam só quando algum mix muda: guardadas por mix. */
const cachedPlayerAverages = sharedCache(
  // Nome novo: agora é a média dos mixes anteriores (antes: todos os outros).
  "mix:medias-antes",
  async (matchId: string, ids: string) => {
    const db = createSupabaseAdminClient();
    if (!db) throw new CacheUnavailable("sem a chave do servidor");
    return computeAverages(db as unknown as Db, matchId, ids.split(","));
  },
  { ttl: 600, tags: [DATA_TAGS.history] },
);
