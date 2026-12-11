"use server";

import { after } from "next/server";
import type { GcMapStored } from "@/lib/gc-api";
import { mergeDetail, parseBackfillPayload } from "@/lib/gc-backfill";
import { revalidatePath } from "@/lib/shared-cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";

export type BackfillResult = { ok: true; maps: number; matches: number; note: string } | { ok: false; message: string };

/**
 * Super admin: completa o Lurking e os acertos por parte do corpo nos mapas já
 * importados. Só acrescenta esses dados a quem nunca recebeu; nenhum outro dado do
 * mapa muda.
 */
export async function applyGcDetail(raw: unknown): Promise<BackfillResult> {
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
  let sameId = 0;
  let pending = 0;
  const matches = new Set<string>();
  for (const r of rows ?? []) {
    const detail = parsed.data.get(String(r.gc_match_id));
    const stored = (r.data as GcMapStored)?.players ?? [];
    sameId += stored.filter((p) => detail?.has(String(p.gcId))).length;
    pending += stored.filter((p) => p.solo === undefined || p.hits == null).length;
    const next = detail && mergeDetail(r.data as GcMapStored, detail);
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
      action: "admin.gc_detail_backfill",
      outcome: "success",
      actorId: session.id,
      detail: { maps, matches: matches.size, gc: parsed.data.size },
    }),
  );
  // Diagnóstico: o que veio da GC (e, se veio vazio, os campos que a GC mandou).
  const got = [...parsed.data.values()].flatMap((m) => [...m.values()]);
  const withSolo = got.filter((d) => d.solo).length;
  const withHits = got.filter((d) => d.hits).length;
  const shape =
    parsed.shape && (!withSolo || !withHits)
      ? ` Campos da GC: jogador [${parsed.shape.player.join(", ")}], row [${parsed.shape.row.join(", ")}], details [${parsed.shape.details.join(", ")}], resposta [${parsed.shape.top.join(", ")}]. Solo do 1º jogador: ${parsed.shape.solo || "-"}.`
      : "";
  const note = `Da GC: ${got.length} jogador(es), ${withSolo} com Lurking e ${withHits} com acertos.${shape}`;
  if (!maps) {
    return {
      ok: false,
      message: `Nada gravado. ${note} No MeuMix: ${rows?.length ?? 0} mapa(s) dessas partidas, ${pending} jogador(es) ainda sem os dados, ${sameId} com o mesmo ID da GC.`,
    };
  }
  for (const path of ["/jogadores", "/mixes", "/estatisticas"]) revalidatePath(path, "layout");
  return { ok: true, maps, matches: matches.size, note };
}
