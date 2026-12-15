import "server-only";
import { CORINGA_MIN_MIXES, CORINGA_SINCE, type CoringaResult } from "@/lib/bolao";
import { coringaByMatch, type CoringaRecord } from "@/lib/coringa";
import { CacheUnavailable, DATA_TAGS, sharedCache } from "@/lib/shared-cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { allPages } from "./db-batch";

/**
 * Coringa do bolão de cada mix (com a média de cada jogador nos mixes anteriores, de
 * todas as ligas, como no Desempenho no mix). Antes do primeiro mix com Coringa, não lê
 * nada. Guardado até algum mix mudar (mesma etiqueta do histórico).
 */
type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** Coringa de todos os mixes (histórico) e quais valem no bolão (a partir de `CORINGA_SINCE`). */
interface Coringas {
  all: Record<string, CoringaResult | null>;
  active: string[];
}

async function computeCoringas(admin: Admin): Promise<Coringas> {
  const matches = await allPages<{ id: string; event_date: string; finalized_at: string }>((from, to) =>
    admin.from("mix_matches").select("id, event_date, finalized_at").order("id").range(from, to),
  );
  const records = await allPages<{
    match_id: string;
    user_id: string | null;
    kills: number | null;
    deaths: number | null;
    first_kills: number | null;
    adr: number | string | null;
    kast: number | string | null;
  }>((from, to) =>
    admin
      .from("player_match_records")
      .select("match_id, user_id, kills, deaths, first_kills, adr, kast")
      .not("user_id", "is", null)
      .order("id")
      .range(from, to),
  );
  const byMatch = new Map<string, CoringaRecord[]>();
  for (const r of records) {
    if (!r.user_id) continue;
    const list = byMatch.get(r.match_id) ?? [];
    list.push({
      userId: r.user_id,
      kills: r.kills,
      deaths: r.deaths,
      firstKills: r.first_kills,
      adr: r.adr,
      kast: r.kast,
    });
    byMatch.set(r.match_id, list);
  }
  const all = coringaByMatch(
    matches.map((m) => ({
      id: m.id,
      eventDate: m.event_date,
      createdAt: m.finalized_at,
      records: byMatch.get(m.id) ?? [],
    })),
    { all: true },
  );
  return { all, active: matches.filter((m) => m.event_date >= CORINGA_SINCE).map((m) => m.id) };
}

const cachedCoringas = sharedCache(
  // Nome novo: o valor guardado mudou de formato (histórico + os que valem no bolão).
  "coringa:historico",
  async () => {
    const admin = createSupabaseAdminClient();
    if (!admin) throw new CacheUnavailable("sem a chave do servidor");
    return computeCoringas(admin);
  },
  { ttl: 600, tags: [DATA_TAGS.history] },
);

async function loadCoringas(): Promise<Coringas> {
  const cached = await cachedCoringas();
  if (cached) return cached;
  const admin = createSupabaseAdminClient();
  if (!admin) return { all: {}, active: [] };
  return computeCoringas(admin).catch(() => ({ all: {}, active: [] }));
}

/**
 * Coringa de cada mix que vale no bolão (a partir de `CORINGA_SINCE`; chave: id do mix).
 * Falha aberta: sem dados, sem Coringa.
 */
export async function coringaResults(): Promise<Record<string, CoringaResult | null>> {
  const { all, active } = await loadCoringas();
  return Object.fromEntries(active.filter((id) => id in all).map((id) => [id, all[id] ?? null]));
}

/** Coringa de todos os mixes, inclusive os antigos (só para mostrar: destaques, tabela e perfil). */
export async function coringaHistory(): Promise<Record<string, CoringaResult | null>> {
  return (await loadCoringas()).all;
}

/** Quem pode ser Coringa no próximo mix: quem já tem `CORINGA_MIN_MIXES` mixes (qualquer liga). */
export async function coringaEligible(ids: string[]): Promise<string[]> {
  const admin = createSupabaseAdminClient();
  if (!admin || !ids.length) return [];
  const rows = await allPages<{ user_id: string }>((from, to) =>
    admin.from("player_match_records").select("user_id").in("user_id", ids).order("id").range(from, to),
  ).catch(() => [] as { user_id: string }[]);
  const count = new Map<string, number>();
  for (const r of rows) count.set(r.user_id, (count.get(r.user_id) ?? 0) + 1);
  return ids.filter((id) => (count.get(id) ?? 0) >= CORINGA_MIN_MIXES);
}
