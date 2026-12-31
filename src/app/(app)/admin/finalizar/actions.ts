"use server";

import { canManageLeagueOf } from "@/services/league";
import { recomputeBadgesSafely } from "@/services/badge-sync";
import { aliasKey } from "@/lib/alias";
import { revalidatePath } from "@/lib/shared-cache";
import { after } from "next/server";
import { canManageMixes } from "@/lib/auth/permissions";
import { pickMvpAndLanterna } from "@/lib/match-rules";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";
import { notifyMixResult } from "@/services/notify";
import { generateChronicle } from "@/services/chronicle";
import { generateAnalysis } from "@/services/match-analysis";
import type { GcMapStored } from "@/lib/gc-api";
import { gcExtrasLookup } from "@/lib/gc-analysis";
import { MAP_COUNT_MAX } from "@/lib/mix-rules";

export interface FinalizeMap {
  mapId: string;
  scoreA: number;
  scoreB: number;
}

export interface FinalizePlayer {
  userId: string | null;
  name: string;
  team: "A" | "B";
  kills: number;
  deaths: number;
  assists: number;
  firstKills: number;
  adr: number | null;
  kast: number | null;
  rp: number;
  s?: number | null;
  fa?: number;
  mk?: number;
  drop?: number;
  calculateElo: boolean;
}

export type FinalizeResult = { ok: true; matchId: string } | { ok: false; message: string };

const isInt = (n: unknown, min: number, max: number) =>
  Number.isInteger(n) && (n as number) >= min && (n as number) <= max;
const isNum = (n: unknown, min: number, max: number) =>
  n === null || (typeof n === "number" && Number.isFinite(n) && n >= min && n <= max);

/** Finaliza o mix: grava a partida e aplica o ELO (função `finalize_mix` no banco). */
export async function finalizeMix(input: {
  scheduleId: string;
  date: string;
  platform: "manual" | "gc" | "faceit";
  maps: FinalizeMap[];
  players: FinalizePlayer[];
  /** Nicks do print vinculados à mão a jogadores (salvos para as próximas leituras). */
  aliases?: { alias: string; userId: string }[];
  /** Importado da página da GC: estatísticas completas de cada mapa, na ordem dos mapas. */
  gcMaps?: GcMapStored[];
}): Promise<FinalizeResult> {
  const session = await getSession();
  if (!canManageMixes(session) || !(await canManageLeagueOf({ scheduleId: input.scheduleId })))
    return { ok: false, message: "Apenas administradores da liga podem finalizar este mix." };
  const admin = createSupabaseAdminClient();
  if (!admin) return { ok: false, message: "O banco de dados não está configurado no servidor." };

  const { maps, players } = input;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) return { ok: false, message: "Data inválida." };
  if (!maps.length || maps.length > MAP_COUNT_MAX)
    return { ok: false, message: `Informe de 1 a ${MAP_COUNT_MAX} mapas.` };
  for (const m of maps) {
    if (!m.mapId || !isInt(m.scoreA, 0, 60) || !isInt(m.scoreB, 0, 60)) {
      return { ok: false, message: "Confira os placares dos mapas (números inteiros de 0 a 60)." };
    }
  }
  const { data: active } = await admin
    .from("maps")
    .select("id")
    .in("id", [...new Set(maps.map((m) => m.mapId))]);
  if ((active ?? []).length !== new Set(maps.map((m) => m.mapId)).size) return { ok: false, message: "Mapa inválido." };

  if (players.length < 2) return { ok: false, message: "Informe as estatísticas de pelo menos 2 jogadores." };
  const seen = new Set<string>();
  for (const p of players) {
    if (!p.name.trim() || (p.team !== "A" && p.team !== "B"))
      return { ok: false, message: "Jogador sem nome ou time." };
    if (p.userId) {
      if (seen.has(p.userId)) return { ok: false, message: `${p.name} aparece duas vezes.` };
      seen.add(p.userId);
    }
    if (![p.kills, p.deaths, p.assists, p.firstKills].every((n) => isInt(n, 0, 500))) {
      return { ok: false, message: `Confira K, A, D e FK de ${p.name}.` };
    }
    if (![p.fa ?? 0, p.mk ?? 0, p.drop ?? 0].every((n) => isInt(n, 0, 500)) || !(p.s == null || isInt(p.s, 0, 500))) {
      return { ok: false, message: `Confira S, FA, MK e DROP de ${p.name}.` };
    }
    if (!isNum(p.adr, 0, 500) || !isNum(p.kast, 0, 100) || !isInt(p.rp, -200, 200)) {
      return { ok: false, message: `Confira ADR (0–500), KAST (0–100) e RP (−200 a 200) de ${p.name}.` };
    }
  }

  // Estatísticas da GC: um registro por mapa, no tamanho de uma série normal (80 KB por mapa,
  // o mesmo teto de antes para 5 mapas).
  const gcMaps = input.gcMaps?.length === maps.length ? input.gcMaps : [];
  if (gcMaps.length && JSON.stringify(gcMaps).length > 80_000 * Math.max(5, gcMaps.length))
    return { ok: false, message: "Dados da GC grandes demais. Importe de novo." };

  // Dados da GC que entram na PTS (que escolhe o MVP): mortes trocadas, Swing e clutches.
  const extrasOf = gcExtrasLookup(gcMaps);
  const extras = players.map((p) => extrasOf(p.userId, p.name));
  const { mvp, lanterna } = pickMvpAndLanterna(
    players.map((p, i) => ({
      ...p,
      tradedDeaths: extras[i]?.traded ?? null,
      swingRounds: extras[i]?.swingRounds ?? null,
      clutch1v1: extras[i]?.clutch1v1 ?? null,
      clutchNv: extras[i]?.clutchNv ?? null,
    })),
  );
  const { data, error } = await admin.rpc("finalize_mix", {
    p_schedule: input.scheduleId,
    p_date: input.date,
    p_platform: input.platform === "gc" || input.platform === "faceit" ? input.platform : "manual",
    p_maps: maps.map((m) => ({ map_id: m.mapId, score_a: m.scoreA, score_b: m.scoreB })),
    p_players: players.map((p, i) => ({
      user_id: p.userId,
      player_name: p.name.trim(),
      team: p.team,
      kills: p.kills,
      deaths: p.deaths,
      assists: p.assists,
      first_kills: p.firstKills,
      adr: p.adr,
      kast: p.kast,
      rp: p.rp,
      s: p.s ?? null,
      fa: p.fa ?? 0,
      mk: p.mk ?? 0,
      drop: p.drop ?? 0,
      is_mvp: i === mvp,
      is_lanterna: i === lanterna,
      calculate_elo: p.calculateElo,
    })),
    p_by: session!.id,
  });
  if (error?.code === "23505") return { ok: false, message: "Este mix já foi finalizado." };
  if (error) return { ok: false, message: "Não foi possível finalizar o mix." };

  await audit({
    action: "admin.finalize_mix",
    outcome: "success",
    actorId: session!.id,
    scheduleId: input.scheduleId,
    eventDate: input.date,
    detail: { match_id: data, players: players.length, maps: maps.length, platform: input.platform },
  });
  // Apelidos vinculados à mão: só de jogadores deste mix (sem a migração 0030, ignora).
  const inMix = new Set(players.map((p) => p.userId).filter(Boolean));
  const aliasRows = (input.aliases ?? [])
    .map((a) => ({ alias: a.alias.trim().slice(0, 64), alias_norm: aliasKey(a.alias), user_id: a.userId }))
    .filter((a) => a.alias && a.alias_norm && inMix.has(a.user_id))
    .map((a) => ({ ...a, created_by: session!.id }));
  if (aliasRows.length) {
    const { error: aliasError } = await admin.from("player_aliases").upsert(aliasRows, { onConflict: "alias_norm" });
    if (aliasError) console.error("[finalize] apelidos:", aliasError.code, aliasError.message);
  }

  if (gcMaps.length) await saveGcMaps(admin, data as string, gcMaps, inMix as Set<string>, session!.id);
  if (extras.some((t) => t != null)) await saveGcExtras(admin, data as string, players, extras);

  // Insígnias automáticas (Foguinho, Rei do Mix, MVP…) seguem o resultado novo.
  await recomputeBadgesSafely();
  // Depois de responder: avisos no celular, a crônica do mix (IA ou modelo pronto) e a análise com a
  // resenha (IA, mix da GC). Ao mesmo tempo: uma depois da outra estourava o tempo limite do servidor
  // e a análise não era gravada.
  after(async () => {
    await Promise.allSettled([
      notifyMixResult(data as string),
      generateChronicle(data as string, session!.id),
      gcMaps.length ? generateAnalysis(data as string, session!.id) : Promise.resolve(),
    ]);
  });
  for (const path of ["/dashboard", "/rankings", "/mixes", "/jogadores", "/estatisticas"])
    revalidatePath(path, "layout");
  return { ok: true, matchId: data as string };
}

/**
 * Grava os dados da GC de cada registro: mortes trocadas, Swing e clutches (migração 0063).
 * Sem a 0063, grava só as mortes trocadas (0060); sem nenhuma, só avisa no log.
 */
async function saveGcExtras(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  matchId: string,
  players: { userId: string | null; name: string }[],
  extras: ({ traded: number; swingRounds: number | null; clutch1v1: number; clutchNv: number } | null)[],
) {
  const { data: records } = await admin
    .from("player_match_records")
    .select("id, user_id, player_name")
    .eq("match_id", matchId);
  const rows = (records ?? []).flatMap((r) => {
    const i = players.findIndex((p) =>
      r.user_id ? p.userId === r.user_id : !p.userId && p.name.trim() === (r.player_name as string),
    );
    const e = i >= 0 ? extras[i] : null;
    return e
      ? [
          {
            record_id: r.id as string,
            traded: e.traded,
            swing_rounds: e.swingRounds,
            clutch_1v1: e.clutch1v1,
            clutch_nv: e.clutchNv,
          },
        ]
      : [];
  });
  if (!rows.length) return;
  const { error } = await admin.rpc("set_gc_extras", { p_rows: rows });
  if (!error) return;
  // Sem a migração 0063: ao menos as mortes trocadas (0060).
  const { error: old } = await admin.rpc("set_traded_deaths", {
    p_rows: rows.map((r) => ({ record_id: r.record_id, traded: r.traded })),
  });
  if (old) console.error("[finalize] dados da GC:", old.code, old.message);
}

/**
 * Guarda as estatísticas completas da GC (sem a migração 0035, só avisa no log)
 * e os clipes do Allstar que a GC já processou, de jogadores deste mix.
 */
async function saveGcMaps(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  matchId: string,
  gcMaps: GcMapStored[],
  inMix: Set<string>,
  by: string,
) {
  const owned = (id: string | null) => (id && inMix.has(id) ? id : null);
  const rows = gcMaps.map((m, i) => ({
    match_id: matchId,
    map_order: i + 1,
    map_id: String(m.mapId).slice(0, 32),
    gc_match_id: /^\d{1,12}$/.test(m.gcMatchId) ? m.gcMatchId : null,
    data: { ...m, players: m.players.map((p) => ({ ...p, userId: owned(p.userId) })) },
  }));
  // Do 6º mapa em diante, à parte: sem a migração 0076 o banco aceita só os mapas 1 a 5, e
  // a recusa não pode levar junto as estatísticas dos 5 primeiros.
  for (const batch of [rows.slice(0, 5), rows.slice(5)]) {
    if (!batch.length) continue;
    const { error } = await admin.from("match_gc_maps").insert(batch);
    if (error) console.error("[finalize] estatísticas da GC:", error.code, error.message);
  }

  const userOf = new Map(gcMaps.flatMap((m) => m.players.map((p) => [p.gcId, owned(p.userId)] as const)));
  const clips = gcMaps
    .flatMap((m) => m.clips ?? [])
    .flatMap((c) => {
      const userId = userOf.get(c.gcId);
      if (!userId || !/^[A-Za-z0-9_-]{6,64}$/.test(c.clipId)) return [];
      const title = String(c.title).trim().slice(0, 80);
      const kind = /\bace\b/i.test(title) ? "ace" : /clutch|1v\d/i.test(title) ? "clutch" : "clip";
      return [
        { user_id: userId, match_id: matchId, provider: "allstar", clip_id: c.clipId, title, kind, created_by: by },
      ];
    });
  if (clips.length) {
    const { error: clipError } = await admin
      .from("clips")
      .upsert(clips, { onConflict: "provider,clip_id", ignoreDuplicates: true });
    if (clipError) console.error("[finalize] clipes da GC:", clipError.code, clipError.message);
  }
}
