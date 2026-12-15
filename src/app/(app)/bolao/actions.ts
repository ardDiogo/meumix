"use server";

import { revalidatePath } from "next/cache";
import { CORINGA_MIN_MIXES, coringaActive, type BetKind } from "@/lib/bolao";
import { currentOccurrence } from "@/lib/mix-schedule";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";
import { coringaEligible } from "@/services/coringa";
import { toSchedule, type ScheduleRow } from "@/services/mix-events";

export type BolaoResult = { ok: true; message: string } | { ok: false; message: string };
const fail = (message: string): BolaoResult => ({ ok: false, message });

const KINDS = new Set(["sweep", "close", "draw"]);

/**
 * Palpite no bolão: qualquer usuário cadastrado (jogando ou não), com os times
 * definidos, até o horário de início do mix. Pode mudar até fechar.
 */
export async function savePrediction(
  scheduleId: string,
  date: string,
  input: {
    /** Capitão do time vencedor; null com kind "draw" (empate). */
    winnerCaptain: string | null;
    /** Vitória seca, vitória com deslize ou empate (vale para 2, 3 ou 4 mapas). */
    kind: BetKind;
    mvpId: string | null;
    lanternaId: string | null;
    /** Coringa (mixes a partir de 16/12): pode ser o mesmo do MVP ou da lanterna. */
    coringaId?: string | null;
  },
): Promise<BolaoResult> {
  const session = await getSession();
  if (!session) return fail("Entre na sua conta para palpitar.");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.");

  const { data: row } = await admin.from("mix_schedules").select("*").eq("id", scheduleId).maybeSingle();
  if (!row) return fail("Este mix não está mais disponível.");
  const occurrence = currentOccurrence(toSchedule(row as ScheduleRow), new Date());
  if (!occurrence || occurrence.date !== date) return fail("Este mix não está mais disponível.");
  if (Date.now() >= occurrence.eventAt.getTime()) return fail("O bolão fechou: o mix já começou.");

  const key = { schedule_id: scheduleId, event_date: date };
  const [{ data: draft }, { data: match }] = await Promise.all([
    admin.from("mix_draft_state").select("status, captain_a, captain_b, team_a, team_b").match(key).maybeSingle(),
    admin.from("mix_matches").select("id").match(key).maybeSingle(),
  ]);
  if (match) return fail("O bolão fechou: o mix já foi finalizado.");
  if (draft?.status !== "completed") return fail("O bolão abre quando os times estiverem definidos.");

  const players = new Set([...(draft.team_a as string[]), ...(draft.team_b as string[])]);
  if (!KINDS.has(input.kind)) return fail("Escolha como o mix termina.");
  const winner = input.kind === "draw" ? null : input.winnerCaptain;
  if (input.kind !== "draw" && winner !== draft.captain_a && winner !== draft.captain_b) {
    return fail("Escolha o time vencedor (ou empate).");
  }
  if ((input.mvpId && !players.has(input.mvpId)) || (input.lanternaId && !players.has(input.lanternaId))) {
    return fail("Escolha jogadores deste mix.");
  }
  if (input.mvpId && input.mvpId === input.lanternaId) return fail("MVP e lanterna não podem ser o mesmo jogador.");
  const withCoringa = coringaActive(date);
  const coringaId = withCoringa ? input.coringaId || null : null;
  if (coringaId) {
    if (!players.has(coringaId)) return fail("Escolha jogadores deste mix.");
    if (!(await coringaEligible([coringaId])).length)
      return fail(`Coringa: escolha quem já tem ${CORINGA_MIN_MIXES} mixes (precisa de média para comparar).`);
  }

  const { error } = await admin.from("mix_predictions").upsert(
    {
      ...key,
      user_id: session.id,
      winner_captain: winner,
      kind: input.kind,
      // O placar exato não é mais palpitado (2, 3 ou 4 mapas).
      maps_won: null,
      maps_lost: null,
      mvp_id: input.mvpId || null,
      lanterna_id: input.lanternaId || null,
      // Só nos mixes com Coringa (os anteriores não têm a coluna preenchida).
      ...(withCoringa ? { coringa_id: coringaId } : {}),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "schedule_id,event_date,user_id" },
  );
  if (error) {
    return fail(
      error.code === "42P01"
        ? "Rode a migração 0031_bolao_push.sql no Supabase."
        : withCoringa && (error.code === "PGRST204" || error.code === "42703") && /coringa/.test(error.message)
          ? "Rode a migração 0068_bolao_coringa.sql no Supabase."
          : error.code === "PGRST204" || error.code === "23502" || error.code === "42703"
            ? "Rode a migração 0051_bolao_outcome.sql no Supabase."
            : "Não foi possível salvar.",
    );
  }
  await audit({ action: "vote.bolao", outcome: "success", actorId: session.id, scheduleId, eventDate: date });
  revalidatePath("/dashboard");
  revalidatePath("/bolao");
  return { ok: true, message: "Palpite salvo! Dá para mudar até o mix começar." };
}
