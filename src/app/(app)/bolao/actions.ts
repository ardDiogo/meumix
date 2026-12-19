"use server";

import { revalidatePath } from "next/cache";
import { bolaoClosesAt, CORINGA_MIN_MIXES, coringaActive, type BetKind } from "@/lib/bolao";
import { currentOccurrence } from "@/lib/mix-schedule";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";
import { coringaEligible } from "@/services/coringa";
import { toSchedule, type ScheduleRow } from "@/services/mix-events";

export type BolaoResult = { ok: true; message: string } | { ok: false; message: string };
const fail = (message: string): BolaoResult => ({ ok: false, message });

const KINDS = new Set(["sweep", "close", "draw"]);
const hourMin = (d: Date) =>
  d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const DRAFT_COLS = "status, captain_a, captain_b, team_a, team_b";

/**
 * Palpite no bolão: qualquer usuário cadastrado (jogando ou não), com os times
 * definidos, até 15 minutos depois do fechamento real dos times (nunca antes do horário
 * do mix + 15). Pode mudar até fechar. Esta é a validação definitiva do prazo.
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
    /** Coringa (mixes a partir de 15/12): pode ser o mesmo do MVP ou da lanterna. */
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

  const key = { schedule_id: scheduleId, event_date: date };
  const loadDraft = async () => {
    const withTime = await admin.from("mix_draft_state").select(`${DRAFT_COLS}, completed_at`).match(key).maybeSingle();
    if (!withTime.error) return withTime.data;
    // Sem a migração 0070 (coluna completed_at): fecha no horário do mix + 15.
    const { data } = await admin.from("mix_draft_state").select(DRAFT_COLS).match(key).maybeSingle();
    return data ? { ...data, completed_at: null } : null;
  };
  const [draft, { data: match }] = await Promise.all([
    loadDraft(),
    admin.from("mix_matches").select("id").match(key).maybeSingle(),
  ]);
  if (match) return fail("O bolão fechou: o mix já foi finalizado.");
  if (draft?.status !== "completed") return fail("O bolão abre quando os times estiverem definidos.");
  const closesAt = bolaoClosesAt(occurrence.eventAt, draft.completed_at as string | null);
  if (Date.now() >= closesAt.getTime()) return fail(`O bolão fechou às ${hourMin(closesAt)}.`);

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
  return { ok: true, message: `Palpite salvo! Dá para mudar até ${hourMin(closesAt)}.` };
}
