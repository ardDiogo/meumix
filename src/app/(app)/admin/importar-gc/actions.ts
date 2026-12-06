"use server";

import type { GcMapStored } from "@/lib/gc-api";
import { mergeBackfill, parseBackfillPayload } from "@/lib/gc-profile-backfill";
import { revalidatePath } from "@/lib/shared-cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";
import { inChunks } from "@/services/db-batch";

export interface BackfillResult {
  ok: boolean;
  message: string;
  /** Mapas que ganharam o radar, mapas sem dados na GC e jogadores completados. */
  maps?: number;
  noData?: number;
  players?: number;
}

/**
 * Recebe o que o botão "Completar perfis" trouxe da GC e acrescenta o radar e o selo
 * aos mapas já guardados (só acrescenta: placar, kills, ELO e PTS não mudam). Só o super admin.
 */
export async function applyGcProfileBackfill(payload: string): Promise<BackfillResult> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return { ok: false, message: "Apenas o super admin pode completar os perfis." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  let found;
  try {
    found = payload.length <= 2_000_000 ? parseBackfillPayload(JSON.parse(payload)) : null;
  } catch {
    found = null;
  }
  if (!found?.size) return { ok: false, message: "Os dados chegaram incompletos. Clique no botão de novo na GC." };

  type Row = { match_id: string; map_order: number; gc_match_id: string; data: GcMapStored };
  let rows: Row[];
  try {
    rows = await inChunks<Row>([...found.keys()], 100, (chunk) =>
      admin.from("match_gc_maps").select("match_id, map_order, gc_match_id, data").in("gc_match_id", chunk),
    );
  } catch {
    return { ok: false, message: "Não foi possível ler os mapas guardados." };
  }

  let maps = 0;
  let noData = 0;
  let players = 0;
  let failed = 0;
  for (const r of rows) {
    if (!r.data || !Array.isArray(r.data.players)) continue;
    const { data, filled } = mergeBackfill(r.data, found.get(r.gc_match_id) ?? null);
    const { error } = await admin
      .from("match_gc_maps")
      .update({ data })
      .eq("match_id", r.match_id)
      .eq("map_order", r.map_order);
    if (error) {
      failed++;
      continue;
    }
    if (filled) {
      maps++;
      players += filled;
    } else noData++;
  }
  await audit({
    action: "admin.gc_profile_backfill",
    outcome: failed ? "failure" : "success",
    actorId: session.id,
    detail: { received: found.size, rows: rows.length, maps, no_data: noData, players, failed },
  });
  revalidatePath("/", "layout");
  const message =
    `${maps} ${maps === 1 ? "mapa completado" : "mapas completados"} (${players} jogadores)` +
    (noData ? `, ${noData} sem dados na GC` : "") +
    (failed ? `, ${failed} com erro ao gravar` : "") +
    ".";
  return { ok: failed === 0, message, maps, noData, players };
}
