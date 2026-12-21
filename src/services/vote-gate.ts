import "server-only";
import { currentOccurrence } from "@/lib/mix-schedule";
import { hasValidCaptainVote, MAP_VOTES_PER_PLAYER } from "@/lib/mix-rules";
import { queueOrder } from "@/lib/strikes";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { cachedScheduleRows } from "./cached-reads";
import { toSchedule, type ScheduleRow } from "./mix-events";

export interface PendingVote {
  /** "Segunda-feira, 23/11 às 21:00" */
  when: string;
  captains: boolean;
  maps: boolean;
}

const TZ = "America/Sao_Paulo";

/**
 * Classificado de um mix com a lista fechada que ainda não votou (capitães e/ou mapas):
 * o site fica bloqueado até votar. Barato para quem não está inscrito (1 consulta).
 * Falha = null (não bloqueia ninguém por erro).
 */
export async function pendingVote(userId: string | null | undefined): Promise<PendingVote | null> {
  try {
    const admin = createSupabaseAdminClient();
    if (!userId || !admin) return null;
    const since = new Date(Date.now() - 36 * 3600_000).toISOString().slice(0, 10);
    const { data: mine } = await admin
      .from("mix_registrations")
      .select("schedule_id, event_date")
      .eq("user_id", userId)
      .gte("event_date", since);
    if (!mine?.length) return null;

    const now = new Date();
    // Os mixes da pessoa ao mesmo tempo; vale o primeiro pendente, na mesma ordem de antes.
    const pending = await Promise.all(
      mine.map((reg) =>
        pendingVoteIn(userId, reg.schedule_id as string, reg.event_date as string, now, { cachedSchedule: true }),
      ),
    );
    return pending.find((p) => p) ?? null;
  } catch (e) {
    console.error("[vote-gate]", e);
    return null;
  }
}

/** O mesmo, num mix específico (ex.: para recusar a saída de quem não votou). */
export async function pendingVoteIn(
  userId: string,
  scheduleId: string,
  date: string,
  now = new Date(),
  /** Aviso de toda página: a agenda vem do cache compartilhado (só agendas ativas; o admin apaga ao salvar). */
  opts: { cachedSchedule?: boolean } = {},
): Promise<PendingVote | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const match = { schedule_id: scheduleId, event_date: date };
  const cachedRows = opts.cachedSchedule ? await cachedScheduleRows() : null;
  // Agenda inativa não entra no cache: dá o mesmo "sem pendência" de antes.
  const cachedRow = cachedRows ? (cachedRows.find((r) => r.id === scheduleId) ?? null) : undefined;
  // Agenda, inscritos e partida ao mesmo tempo (cada consulta é uma ida e volta ao banco, e isto
  // roda em toda página aberta pelos inscritos).
  const [{ data: row }, { data: regs }, { data: done }] = await Promise.all([
    cachedRow !== undefined
      ? { data: cachedRow }
      : admin.from("mix_schedules").select("*").eq("id", scheduleId).maybeSingle(),
    admin.from("mix_registrations").select("*").match(match).order("created_at"),
    admin.from("mix_matches").select("id").match(match).limit(1),
  ]);
  if (!row || row.active === false) return null;
  const schedule = toSchedule(row as ScheduleRow);
  const occurrence = currentOccurrence(schedule, now);
  if (!occurrence || occurrence.date !== date) return null;
  if (done?.length) return null;
  const classified = queueOrder(regs ?? [])
    .slice(0, schedule.maxPlayers)
    .map((r) => r.user_id as string);
  if (classified.length < schedule.maxPlayers || !classified.includes(userId)) return null;

  const [{ data: draft }, { data: rounds }, { data: captainVotes }, { count: mapVotes }] = await Promise.all([
    admin.from("mix_draft_state").select("status").match(match).maybeSingle(),
    admin.from("map_tiebreaker_rounds").select("id").match(match).limit(1),
    admin
      .from("captain_votes")
      .select("candidate_id")
      .match({ ...match, voter_id: userId }),
    admin
      .from("map_votes")
      .select("user_id", { count: "exact", head: true })
      .match({ ...match, user_id: userId }),
  ]);
  // As mesmas regras da janela de votação: capitães até a disputa começar; mapas até fechar.
  // Voto só em quem saiu do mix não conta (a contagem também ignora): precisa votar de novo.
  const captains =
    !draft &&
    !hasValidCaptainVote(
      (captainVotes ?? []).map((v) => v.candidate_id as string),
      classified,
    );
  const maps = !rounds?.length && (mapVotes ?? 0) !== MAP_VOTES_PER_PLAYER;
  if (!captains && !maps) return null;
  const at = occurrence.eventAt;
  const weekday = at.toLocaleDateString("pt-BR", { weekday: "long", timeZone: TZ });
  const when = `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${at.toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    timeZone: TZ,
  })} às ${at.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ })}`;
  return { when, captains, maps };
}
