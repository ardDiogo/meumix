import "server-only";
import { CORINGA_MIN_MIXES, type CoringaResult } from "@/lib/bolao";
import { coringaByMatch, coringaShown, type CoringaRecord, type CoringaMatch } from "@/lib/coringa";
import { CacheUnavailable, DATA_TAGS, sharedCache } from "@/lib/shared-cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { allPages } from "./db-batch";

/**
 * Coringa do bolão de cada mix (com a média de cada jogador nos mixes anteriores, de
 * todas as ligas, como no Desempenho no mix). Antes do primeiro mix com Coringa, não lê
 * nada. Guardado até algum mix mudar (mesma etiqueta do histórico).
 */
type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** Coringa de cada mix para mostrar (todos) e o do bolão (a partir de `CORINGA_SINCE`, congelado). */
interface Coringas {
  all: Record<string, CoringaResult | null>;
  bolao: Record<string, CoringaResult | null>;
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
  const list: CoringaMatch[] = matches.map((m) => ({
    id: m.id,
    eventDate: m.event_date,
    createdAt: m.finalized_at,
    records: byMatch.get(m.id) ?? [],
  }));
  // Os dois com a média dos mixes anteriores; o do bolão exige CORINGA_MIN_MIXES e só a partir de 15/12.
  return { all: coringaShown(list), bolao: coringaByMatch(list) };
}

const cachedCoringas = sharedCache(
  // Nome novo: o valor guardado mudou de formato (para mostrar + o do bolão).
  "coringa:v4",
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
  if (!admin) return { all: {}, bolao: {} };
  return computeCoringas(admin).catch(() => ({ all: {}, bolao: {} }));
}

/**
 * Coringa de cada mix que vale no bolão (a partir de `CORINGA_SINCE`; chave: id do mix).
 * Falha aberta: sem dados, sem Coringa.
 */
export async function coringaResults(): Promise<Record<string, CoringaResult | null>> {
  return (await loadCoringas()).bolao;
}

/** Coringa de cada mix para mostrar: o 1º do Desempenho no mix (destaques, tabela, imagem, perfil). */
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
