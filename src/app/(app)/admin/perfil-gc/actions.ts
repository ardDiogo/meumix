"use server";

import { after } from "next/server";
import type { GcMapStored } from "@/lib/gc-api";
import { mergeExtras, parseBackfillPayload } from "@/lib/gc-backfill";
import { revalidatePath } from "@/lib/shared-cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";

export type BackfillResult = { ok: true; maps: number; matches: number } | { ok: false; message: string };

/**
 * Super admin: completa Fragging e Lurking nos mapas já importados. Só acrescenta os
 * dois eixos ao radar de quem não tem; nenhum outro dado do mapa muda.
 */
export async function applyGcExtras(raw: unknown): Promise<BackfillResult> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return { ok: false, message: "Apenas o super admin pode fazer isso." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };
  const parsed = parseBackfillPayload(raw);
  if (!parsed?.data.size) return { ok: false, message: "Nenhum dado válido recebido da GC." };

  const { data: rows, error } = await admin
    .from("match_gc_maps")
    .select("match_id, map_order, gc_match_id, data")
    .in("gc_match_id", [...parsed.data.keys()]);
  if (error) return { ok: false, message: "Não foi possível ler os mapas guardados." };

  let maps = 0;
  const matches = new Set<string>();
  for (const r of rows ?? []) {
    const extras = parsed.data.get(r.gc_match_id as string);
    const next = extras && mergeExtras(r.data as GcMapStored, extras);
    if (!next) continue;
    const { error: upd } = await admin
      .from("match_gc_maps")
      .update({ data: next })
      .eq("match_id", r.match_id)
      .eq("map_order", r.map_order);
    if (upd) return { ok: false, message: `Parou no meio: ${maps} mapa(s) gravados. Tente de novo.` };
    maps++;
    matches.add(r.match_id as string);
  }
  after(() =>
    audit({
      action: "admin.gc_extras_backfill",
      outcome: "success",
      actorId: session.id,
      detail: { maps, matches: matches.size, gc: parsed.data.size },
    }),
  );
  if (maps) for (const path of ["/jogadores", "/mixes", "/estatisticas"]) revalidatePath(path, "layout");
  return { ok: true, maps, matches: matches.size };
}
