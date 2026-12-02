import "server-only";
import type { GcMapStored } from "@/lib/gc-api";
import type { GcLine } from "@/lib/gc-analysis";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { leagueScope } from "./league";
import { cachedLeagueGcStats } from "./cached-reads";
import { summarizeGc } from "@/lib/gc-summary";
import { allPages, inChunks } from "./db-batch";

/** Estatísticas da GC de um mix, na ordem dos mapas (sem a migração 0035 ou sem importação: vazio). */
export async function getGcMaps(matchId: string): Promise<GcMapStored[]> {
  if (!/^[0-9a-f-]{36}$/i.test(matchId)) return [];
  const supabase = await createSupabaseServerClient();
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("match_gc_maps")
    .select("map_order, map_id, data")
    .eq("match_id", matchId)
    .order("map_order");
  if (error) return [];
  return (data ?? [])
    .map((r) => ({ ...(r.data as GcMapStored), mapId: r.map_id as string }))
    .filter((m) => Array.isArray(m.players) && Array.isArray(m.rounds));
}

/**
 * Dados da GC somados de todos os mixes da liga, um por jogador do MeuMix (convidados
 * ficam de fora). Página Estatísticas; sem a migração 0035, vazio.
 */
export async function getGcCareer(since: Date | null = null): Promise<GcLine[]> {
  return (await getGcStats(since)).lines;
}

/**
 * Dados da GC da liga atual (a partir de `since`): a linha somada de cada jogador e,
 * por mapa, os rounds e quantos o lado CT venceu.
 */
export async function getGcStats(
  since: Date | null = null,
): Promise<{ lines: GcLine[]; sides: Record<string, { rounds: number; ctWins: number }> }> {
  const empty = { lines: [], sides: {} };
  const scope = await leagueScope();
  const day = since ? since.toISOString().slice(0, 10) : "";
  // Liga que a pessoa pode ver: a soma vem do cache entre requisições (a mesma para todos).
  const cached = scope && scope !== "all" ? await cachedLeagueGcStats(scope.id, day) : null;
  if (cached) return cached;
  const rows = await readGcRows(scope, day);
  if (!rows) return empty;
  rows.sort((a, b) => (a.match_id < b.match_id ? -1 : a.match_id > b.match_id ? 1 : a.map_order - b.map_order));
  return summarizeGc(rows);
}

type GcRow = { match_id: string; map_order: number; map_id: string; data: unknown };

/** Caminho sem cache (aba Geral, cache desligado): com o cliente do usuário, em partes. */
async function readGcRows(scope: Awaited<ReturnType<typeof leagueScope>>, day: string): Promise<GcRow[] | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  try {
    if ((scope && scope !== "all") || day) {
      let ids = supabase.from("mix_matches").select("id");
      if (scope && scope !== "all") ids = ids.eq("league_id", scope.id);
      if (day) ids = ids.gte("event_date", day);
      const { data: rows, error } = await ids;
      if (error) return null;
      return await inChunks<GcRow>(
        (rows ?? []).map((r) => r.id as string),
        50,
        (chunk) =>
          supabase
            .from("match_gc_maps")
            .select("match_id, map_order, map_id, data")
            .in("match_id", chunk)
            .order("match_id")
            .order("map_order"),
      );
    }
    return await allPages<GcRow>((from, to) =>
      supabase
        .from("match_gc_maps")
        .select("match_id, map_order, map_id, data")
        .order("match_id")
        .order("map_order")
        .range(from, to),
    );
  } catch {
    return null; // sem a migração 0035: sem dados da GC
  }
}
