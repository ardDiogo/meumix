"use server";

import { isLateLeave, queueOrder, STRIKES_TO_SUSPEND, SUSPENSION_MIXES } from "@/lib/strikes";
import { addStrike, notifyStrike } from "@/services/strikes";
import { canJoinScheduleLeague, canManageLeagueOf } from "@/services/league";
import { reconcileTeams } from "@/services/draft-review";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { ARRIVAL_HEADER, arrivalTime } from "@/lib/arrival";
import { after } from "next/server";
import { canManageMixes } from "@/lib/auth/permissions";
import { currentOccurrence, registrationWindow } from "@/lib/mix-schedule";
import { CAPTAIN_VOTES_PER_PLAYER, hasValidCaptainVote } from "@/lib/mix-rules";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { confirmLinkUser } from "@/services/confirm-links";
import { activePenalties } from "@/services/penalties";
import { getSession } from "@/services/auth";
import { getFeatures } from "@/services/features";
import { pendingVoteIn } from "@/services/vote-gate";
import { starterDelaySeconds } from "@/services/starters";
import { notifyCaptains, notifyDraftReview, notifyRepick, notifyTiebreaker, notifyVoteCall } from "@/services/notify";
import { detectTiebreaker } from "@/services/tiebreaker";
import { startDraftIfReady, toSchedule, type ScheduleRow } from "@/services/mix-events";

/**
 * `code` permite à tela decidir se tenta de novo: só `error` (falha técnica)
 * entra na fila de nova tentativa; erros de regra não são repetidos.
 */
export type ActionResult =
  | { ok: true; message: string }
  | {
      ok: false;
      message: string;
      code?: "too_early" | "penalty" | "closed" | "unavailable" | "denied" | "invalid" | "error";
    };

const fail = (message: string, code?: Extract<ActionResult, { ok: false }>["code"]): ActionResult => ({
  ok: false,
  message,
  code,
});

/** Tolerância da abertura: recusa só se faltar mais de 1s (seção 2). */
const EARLY_TOLERANCE_MS = 1000;

function refresh() {
  revalidatePath("/dashboard");
  revalidatePath("/confirmar");
  revalidatePath("/admin");
}

/** Carrega a agenda e confirma que (agenda, data) é a ocorrência atual. */
async function loadOccurrence(scheduleId: string, date: string) {
  const admin = createSupabaseAdminClient();
  if (!admin) return { error: "Inscrições indisponíveis: servidor não configurado." } as const;
  const { data, error } = await admin
    .from("mix_schedules")
    .select("*")
    .eq("id", scheduleId)
    .eq("active", true)
    .maybeSingle();
  if (error) return { error: "Falha temporária ao consultar o mix.", retryable: true } as const;
  if (!data) return { error: "Este mix não está mais disponível." } as const;
  const schedule = toSchedule(data as ScheduleRow);
  const now = new Date();
  const occurrence = currentOccurrence(schedule, now);
  if (!occurrence || occurrence.date !== date) return { error: "Este mix não está mais disponível." } as const;
  const leagueId = ((data as { community_id?: string | null }).community_id ?? null) as string | null;
  return { admin, schedule, occurrence, now, leagueId, window: registrationWindow(occurrence, now) } as const;
}

/** Lista os inscritos em ordem de chegada (para saber quem é classificado). */
async function orderedRegistrations(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  scheduleId: string,
  date: string,
) {
  const { data } = await admin
    .from("mix_registrations")
    .select("*")
    .eq("schedule_id", scheduleId)
    .eq("event_date", date)
    .order("created_at", { ascending: true });
  return queueOrder(data ?? []).map((r) => r.user_id as string);
}

/* ------------------------------- Inscrição ------------------------------- */

/** Inscreve o usuário logado no mix (seção 2). */
export async function joinMix(
  scheduleId: string,
  date: string,
  device?: string,
  clientTimestamp?: number,
): Promise<ActionResult> {
  // Hora de chegada na porta do servidor (o Caddy marca, antes da fila interna e da checagem do
  // login): é ela que define a ordem da lista (gravada em `created_at`) e se já tinha aberto.
  // Assim, quem chegou primeiro fica na frente mesmo que o servidor processe o pedido de outro
  // antes. Sem o Caddy, vale a hora em que o site começou a processar (como antes).
  const processingTs = Date.now();
  const h = await headers();
  const serverTs = arrivalTime(h.get(ARRIVAL_HEADER), processingTs);
  // Logado, ou reconhecido pelo link pessoal de confirmação (sem login).
  const session = await getSession();
  const linked = session ? null : await confirmLinkUser();
  const userId = session?.id ?? linked?.id;
  if (!userId) return fail("Entre na sua conta para participar do mix.", "denied");
  const base = { action: "registration.join", actorId: userId, scheduleId, eventDate: date };
  // Dados da tentativa para o log (seção 1.2: inscription_audit_logs).
  const meta = {
    via: linked ? "personal_link" : "session",
    device: device ?? null,
    client_timestamp: Number.isFinite(clientTimestamp) ? new Date(clientTimestamp!).toISOString() : null,
    server_timestamp: new Date(serverTs).toISOString(),
    time_diff_ms: Number.isFinite(clientTimestamp) ? serverTs - clientTimestamp! : null,
    // Quanto o pedido esperou dentro do servidor entre chegar e começar a ser processado.
    fila_ms: processingTs - serverTs,
    user_agent: h.get("user-agent")?.slice(0, 200) ?? null,
    ip: h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || null,
  };

  // Tudo o que só depende de quem é e de qual mix sai ao mesmo tempo (cada consulta é uma ida e
  // volta ao banco; em fila, a inscrição levava ~1 s com o servidor livre). As regras abaixo são
  // aplicadas na mesma ordem de antes, sobre esses resultados.
  const occurrenceP = loadOccurrence(scheduleId, date);
  const [ctx, member, { data: existing }, penalties, starterDelay] = await Promise.all([
    occurrenceP,
    canJoinScheduleLeague(userId, scheduleId),
    createSupabaseAdminClient()
      ?.from("mix_registrations")
      .select("id")
      .eq("schedule_id", scheduleId)
      .eq("event_date", date)
      .eq("user_id", userId)
      .maybeSingle() ?? Promise.resolve({ data: null }),
    activePenalties([userId]),
    occurrenceP.then((c) => ("error" in c ? 0 : starterDelaySeconds(c.leagueId, userId))),
  ]);
  if ("error" in ctx) {
    after(() => audit({ ...base, outcome: "error", detail: { ...meta, reason: ctx.error } }));
    return fail(ctx.error!, "retryable" in ctx ? "error" : "unavailable");
  }

  // 0. Só quem é da liga do mix (o convite da liga coloca a pessoa nela).
  if (!member.ok) {
    after(() => audit({ ...base, outcome: "denied", detail: { ...meta, reason: "not_league_member" } }));
    return fail(`Este mix é do ${member.league}. Peça o link de convite da liga ao admin.`, "denied");
  }

  // 1. Já inscrito → sucesso (não duplica).
  if (existing) {
    after(() => audit({ ...base, outcome: "already_registered", detail: meta }));
    return { ok: true, message: "Você já está inscrito neste mix." };
  }

  // 2. Punição ativa: atraso a partir do horário de liberação (fail-open em erro).
  //    Quem não é titular da liga (com o atraso ligado) abre depois; a punição soma.
  // Atraso silencioso: o jogador segue as regras de todo mundo; só no fim (passo 3b) o
  // servidor segura a inscrição pelos segundos do atraso, sem mensagem nenhuma.
  const found = penalties.get(userId);
  const silentDelay = found?.silent ? found.delaySeconds : 0;
  const penalty = found?.silent ? undefined : found;
  if (starterDelay > 0) {
    const releaseAt = ctx.occurrence.opensAt.getTime() + (starterDelay + (penalty?.delaySeconds ?? 0)) * 1000;
    const remaining = releaseAt - serverTs;
    if (remaining > EARLY_TOLERANCE_MS) {
      after(() =>
        audit({
          ...base,
          outcome: "too_early",
          detail: { ...meta, reason: "not_starter", seconds_remaining: Math.ceil(remaining / 1000) },
        }),
      );
      const at = new Date(releaseAt).toLocaleTimeString("pt-BR", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Sao_Paulo",
      });
      return fail(`Os titulares entram primeiro. Sua inscrição abre às ${at}.`, "too_early");
    }
  } else if (penalty) {
    const releaseAt = ctx.occurrence.opensAt.getTime() + penalty.delaySeconds * 1000;
    const remaining = releaseAt - serverTs;
    if (remaining > 0) {
      after(() =>
        audit({
          ...base,
          outcome: "penalty",
          detail: { ...meta, penalty_id: penalty.id, seconds_remaining: Math.ceil(remaining / 1000) },
        }),
      );
      return fail(
        `Você está com uma punição ativa. Sua inscrição libera em ${Math.ceil(remaining / 1000)}s.`,
        "penalty",
      );
    }
  }

  // 3. Cedo demais (relógio do servidor, tolerância de 1s).
  const msToOpen = ctx.occurrence.opensAt.getTime() - serverTs;
  if (msToOpen > EARLY_TOLERANCE_MS) {
    after(() => audit({ ...base, outcome: "too_early", detail: { ...meta, ms_to_open: msToOpen } }));
    return fail(`As inscrições abrem em ${Math.ceil(msToOpen / 1000)}s.`, "too_early");
  }
  if (ctx.window === "closed") {
    after(() => audit({ ...base, outcome: "closed", detail: meta }));
    return fail("As inscrições para este mix já foram encerradas.", "closed");
  }

  // 3b. Atraso silencioso: conta da liberação dele; a inscrição entra com a hora de chegada
  //     depois do atraso (atrás de quem clicou no mesmo instante). Parece só lentidão.
  let arrivedAt = serverTs;
  if (silentDelay > 0) {
    const silentRelease = ctx.occurrence.opensAt.getTime() + (starterDelay + silentDelay) * 1000;
    if (serverTs < silentRelease) {
      await new Promise((r) => setTimeout(r, silentRelease - Date.now()));
      arrivedAt = silentRelease;
      after(() =>
        audit({ ...base, outcome: "penalty", detail: { ...meta, silent: true, held_ms: silentRelease - serverTs } }),
      );
    }
  }

  // 4. Cliques simultâneos: a chave única do banco impede duplicidade.
  //    `created_at` = hora de chegada (acima), não a hora em que a gravação terminou.
  const { data: inserted, error } = await ctx.admin
    .from("mix_registrations")
    .insert({
      created_at: new Date(arrivedAt).toISOString(),
      schedule_id: scheduleId,
      event_date: date,
      user_id: userId,
      device: device === "mobile" || device === "desktop" ? device : null,
    })
    .select("*")
    .maybeSingle();
  if (error?.code === "23505") {
    after(() => audit({ ...base, outcome: "already_registered", detail: meta }));
    return { ok: true, message: "Você já está inscrito neste mix." };
  }
  if (error) {
    after(() => audit({ ...base, outcome: "error", detail: { ...meta, code: error.code, message: error.message } }));
    return fail("Falha temporária ao registrar a inscrição.", "error");
  }

  // O log é gravado depois da resposta; `ms_servidor` guarda quanto a inscrição levou aqui
  // (da chegada até a gravação).
  const msServer = Date.now() - arrivedAt;
  after(() => audit({ ...base, outcome: "success", detail: { ...meta, ms_servidor: msServer } }));
  // Vaga aberta no time tirado (alguém saiu sem reserva): quem entrou ocupa a vaga.
  await afterRosterChange(ctx.admin, scheduleId, date);
  refresh();
  // Suspenso por faltas: a inscrição vale, mas atrás de todos os outros.
  if (inserted?.reserve_only)
    return { ok: true, message: "Inscrição confirmada como reserva: você está suspenso por faltas." };
  return { ok: true, message: "Inscrição confirmada!" };
}

/** Depois de entrar ou sair alguém: ajusta o time tirado e avisa os capitães se precisar. */
async function afterRosterChange(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  scheduleId: string,
  date: string,
) {
  // Lista cheia: chama para votar quem ainda não foi chamado (os 10, o reserva que subiu…).
  after(() => notifyVoteCall(scheduleId, date));
  try {
    const r = await reconcileTeams(admin, scheduleId, date);
    if (r?.kind === "review") after(() => notifyDraftReview(scheduleId, date, r.captains, r.changes));
    if (r?.kind === "redraft") after(() => notifyCaptains(scheduleId, date));
    if (r?.kind === "repick") after(() => notifyRepick(scheduleId, date));
  } catch (e) {
    console.error("[draft] ajuste do time:", e);
  }
}

async function deleteRegistration(
  admin: NonNullable<ReturnType<typeof createSupabaseAdminClient>>,
  filter: { id?: string; scheduleId?: string; date?: string; userId?: string },
  cancelledBy: string,
) {
  let query = admin.from("mix_registrations").select("id, schedule_id, event_date, user_id, created_at");
  if (filter.id) query = query.eq("id", filter.id);
  if (filter.scheduleId) query = query.eq("schedule_id", filter.scheduleId);
  if (filter.date) query = query.eq("event_date", filter.date);
  if (filter.userId) query = query.eq("user_id", filter.userId);
  const { data: reg } = await query.maybeSingle();
  if (!reg) return { found: false as const };

  const { error } = await admin.from("mix_registrations").delete().eq("id", reg.id);
  if (error) return { found: true as const, error };
  // Time tirado: reserva saindo não muda nada; um dos classificados saindo é trocado
  // pelo reserva que sobe e os capitães decidem manter ou tirar de novo.
  await afterRosterChange(admin, reg.schedule_id as string, reg.event_date as string);
  await admin.from("mix_cancellations").insert({
    schedule_id: reg.schedule_id,
    event_date: reg.event_date,
    user_id: reg.user_id,
    registered_at: reg.created_at,
    cancelled_by: cancelledBy,
  });
  return { found: true as const, reg };
}

/** Cancela a inscrição do usuário logado (até o início do mix). */
export async function leaveMix(scheduleId: string, date: string): Promise<ActionResult> {
  const session = await getSession();
  const userId = session?.id ?? (await confirmLinkUser())?.id;
  if (!userId) return fail("Entre na sua conta para gerenciar sua inscrição.", "denied");

  const ctx = await loadOccurrence(scheduleId, date);
  if ("error" in ctx) return fail(ctx.error!, "unavailable");
  if (ctx.window === "closed") return fail("O mix já começou; a inscrição não pode mais ser cancelada.", "closed");

  // Classificado com a lista fechada só sai depois de votar (capitães e mapas).
  const owed = await pendingVoteIn(userId, scheduleId, date);
  if (owed) {
    const what = [owed.captains && "capitães", owed.maps && "mapas"].filter(Boolean).join(" e ");
    return fail(`Vote nos ${what} antes de sair do mix.`, "denied");
  }

  // Classificado saindo a menos de 3h do mix: 1 falta (2 faltas = só reserva por 2 mixes).
  const [order, features] = await Promise.all([orderedRegistrations(ctx.admin, scheduleId, date), getFeatures()]);
  const late =
    features.strike_late_leave &&
    isLateLeave(order.slice(0, ctx.schedule.maxPlayers).includes(userId), ctx.occurrence.eventAt.getTime(), Date.now());

  const result = await deleteRegistration(ctx.admin, { scheduleId, date, userId }, userId);
  if (result.found && "error" in result) return fail("Não foi possível cancelar a inscrição.", "error");
  await audit({
    action: "registration.leave",
    outcome: "success",
    actorId: userId,
    scheduleId,
    eventDate: date,
    detail: late ? { late_leave: true } : undefined,
  });

  let message = "Inscrição cancelada.";
  if (late && result.found) {
    const strike = { userId, scheduleId, date, kind: "late_leave" as const };
    const r = await addStrike({ ...strike, by: userId });
    if (r) {
      after(() => notifyStrike(strike, r));
      message = r.suspended
        ? `Inscrição cancelada. Saída a menos de 3h: com ${STRIKES_TO_SUSPEND} faltas, você entra só como reserva nos próximos ${SUSPENSION_MIXES} mixes.`
        : `Inscrição cancelada. Saída a menos de 3h: falta registrada (${r.points}/${STRIKES_TO_SUSPEND}).`;
    }
  }

  refresh();
  return { ok: true, message };
}

/** Admin: remove um inscrito. Com `noShow`, ele não compareceu: 2 faltas (suspensão direta). */
export async function removeRegistration(registrationId: string, noShow = false): Promise<ActionResult> {
  const session = await getSession();
  if (noShow && !(await getFeatures()).strike_no_show)
    return fail("A punição por não comparecer está desligada (Admin → Configurações → Punições).", "denied");
  if (!canManageMixes(session) || !(await canManageLeagueOf({ registrationId })))
    return fail("Apenas administradores da liga podem remover inscritos.", "denied");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.", "unavailable");

  const result = await deleteRegistration(admin, { id: registrationId }, session!.id);
  if (result.found && "error" in result) return fail("Não foi possível remover o inscrito.", "error");
  await audit({
    action: "admin.remove_registration",
    outcome: "success",
    actorId: session!.id,
    scheduleId: result.found && "reg" in result ? result.reg!.schedule_id : null,
    eventDate: result.found && "reg" in result ? result.reg!.event_date : null,
    detail: { user_id: result.found && "reg" in result ? result.reg!.user_id : null, no_show: noShow || undefined },
  });
  if (noShow && result.found && "reg" in result && result.reg) {
    const strike = {
      userId: result.reg.user_id as string,
      scheduleId: result.reg.schedule_id as string,
      date: result.reg.event_date as string,
      kind: "no_show" as const,
    };
    const r = await addStrike({ ...strike, by: session!.id });
    refresh();
    if (!r) return { ok: true, message: "Inscrito removido, mas não foi possível registrar a falta." };
    after(() => notifyStrike(strike, r));
    return {
      ok: true,
      message: r.suspended
        ? `Removido por não comparecer: suspenso (só reserva) nos próximos ${SUSPENSION_MIXES} mixes.`
        : `Removido por não comparecer: ${r.points} falta(s).`,
    };
  }
  refresh();
  return { ok: true, message: "Inscrito removido." };
}

/**
 * Super admin: inscreve um jogador cadastrado no mix atual (entra no fim da
 * lista, como uma inscrição normal). Passa por cima da janela de inscrição e
 * de punições, mas não depois do mix finalizado.
 */
export async function addPlayerToMix(scheduleId: string, date: string, userId: string): Promise<ActionResult> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return fail("Apenas o super admin pode incluir jogadores.", "denied");
  const ctx = await loadOccurrence(scheduleId, date);
  if ("error" in ctx) return fail(ctx.error!, "unavailable");

  const [{ data: profile }, { data: finalized }] = await Promise.all([
    ctx.admin.from("profiles").select("id, display_name").eq("id", userId).maybeSingle(),
    ctx.admin
      .from("mix_matches")
      .select("id")
      .match({ schedule_id: scheduleId, event_date: date })
      .limit(1)
      .maybeSingle(),
  ]);
  if (!profile) return fail("Jogador não encontrado.", "invalid");
  if (finalized) return fail("Este mix já foi finalizado.", "closed");
  const name = profile.display_name as string;
  // Só quem é membro da liga do mix entra na lista.
  const member = await canJoinScheduleLeague(userId, scheduleId);
  if (!member.ok) return fail(`${name} não é membro do ${member.league}.`, "denied");

  const { error } = await ctx.admin
    .from("mix_registrations")
    .insert({ schedule_id: scheduleId, event_date: date, user_id: userId, device: null });
  if (error?.code === "23505") return { ok: true, message: `${name} já está na lista.` };
  if (error) return fail("Não foi possível incluir o jogador.", "error");
  await afterRosterChange(ctx.admin, scheduleId, date);

  await audit({
    action: "admin.add_registration",
    outcome: "success",
    actorId: session.id,
    scheduleId,
    eventDate: date,
    detail: { user_id: userId },
  });
  const { count } = await ctx.admin
    .from("mix_registrations")
    .select("id", { count: "exact", head: true })
    .match({ schedule_id: scheduleId, event_date: date });
  refresh();
  const reserve = (count ?? 0) > ctx.schedule.maxPlayers;
  return { ok: true, message: `${name} incluído na lista${reserve ? " como reserva" : ""}.` };
}

/** Admin: apaga todas as inscrições e votos da ocorrência atual. */
export async function resetRegistrations(scheduleId: string, date: string): Promise<ActionResult> {
  const session = await getSession();
  if (!canManageMixes(session) || !(await canManageLeagueOf({ scheduleId })))
    return fail("Apenas administradores da liga podem reiniciar o mix.", "denied");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.", "unavailable");

  const match = { schedule_id: scheduleId, event_date: date };
  const draft = await admin.from("mix_draft_state").delete().match(match);
  if (draft.error) return fail("Não foi possível reiniciar o mix.", "error");
  // Times desfeitos: os palpites do bolão deixam de valer.
  await admin.from("mix_predictions").delete().match(match);
  const results = await Promise.all([
    admin.from("mix_registrations").delete().match(match),
    admin.from("map_votes").delete().match(match),
    admin.from("captain_votes").delete().match(match),
    // Lista nova: o registro de saídas recomeça junto (o reinício fica no audit_log).
    admin.from("mix_cancellations").delete().match(match),
  ]);
  if (results.some((r) => r.error)) return fail("Não foi possível reiniciar o mix.", "error");
  await audit({ action: "admin.reset_mix", outcome: "success", actorId: session!.id, scheduleId, eventDate: date });
  refresh();
  return { ok: true, message: "Mix reiniciado: inscrições e votos apagados." };
}

/* -------------------------------- Votações ------------------------------- */

async function requireClassifiedVoter(scheduleId: string, date: string) {
  const session = await getSession();
  if (!session) return { error: fail("Entre na sua conta para votar.", "denied") } as const;
  const ctx = await loadOccurrence(scheduleId, date);
  if ("error" in ctx) return { error: fail(ctx.error!, "unavailable") } as const;
  const order = await orderedRegistrations(ctx.admin, scheduleId, date);
  const classified = order.slice(0, ctx.schedule.maxPlayers);
  if (!classified.includes(session.id)) {
    return { error: fail("Só jogadores classificados podem votar.", "denied") } as const;
  }
  return { session, ctx, classified } as const;
}

/** Vota em exatamente a quantidade de mapas do mix (2 a 10; padrão 4); substitui o voto anterior (seção 3). */
export async function submitMapVotes(scheduleId: string, date: string, mapIds: string[]): Promise<ActionResult> {
  const v = await requireClassifiedVoter(scheduleId, date);
  if ("error" in v) return v.error!;
  // Sequencial: primeiro os capitães (enquanto a disputa não começou).
  const occ = { schedule_id: scheduleId, event_date: date };
  const [{ data: started }, { data: myCaptainVotes }] = await Promise.all([
    v.ctx.admin.from("mix_draft_state").select("status").match(occ).maybeSingle(),
    v.ctx.admin
      .from("captain_votes")
      .select("candidate_id")
      .match({ ...occ, voter_id: v.session.id }),
  ]);
  // Voto só em quem saiu do mix não vale (a contagem ignora): vota de novo nos capitães.
  const votedCaptain = hasValidCaptainVote(
    (myCaptainVotes ?? []).map((c) => c.candidate_id as string),
    v.classified,
  );
  if (!started && !votedCaptain) return fail("Vote primeiro nos capitães.", "invalid");

  // Desempate aberto (ou votação encerrada pelo admin): os votos de mapas não mudam mais.
  const { data: rounds } = await v.ctx.admin
    .from("map_tiebreaker_rounds")
    .select("id")
    .match({ schedule_id: scheduleId, event_date: date })
    .limit(1);
  if (rounds?.length) return fail("A votação de mapas já foi encerrada.", "closed");
  const unique = [...new Set(mapIds)];
  const need = v.ctx.schedule.mapCount;
  if (unique.length !== need) {
    return fail(`Escolha exatamente ${need} mapas.`, "invalid");
  }
  const { data: active } = await v.ctx.admin.from("maps").select("id").eq("active", true).in("id", unique);
  if ((active ?? []).length !== unique.length) return fail("Algum mapa escolhido não está disponível.", "invalid");

  const match = { schedule_id: scheduleId, event_date: date, user_id: v.session.id };
  const del = await v.ctx.admin.from("map_votes").delete().match(match);
  const ins = del.error
    ? del
    : await v.ctx.admin.from("map_votes").insert(unique.map((map_id) => ({ ...match, map_id })));
  if (ins.error) return fail("Não foi possível registrar seu voto.", "error");

  await audit({
    action: "vote.maps",
    outcome: "success",
    actorId: v.session.id,
    scheduleId,
    eventDate: date,
    detail: { maps: unique },
  });
  // Times já definidos: com este voto, os mapas mais votados podem ter ficado decididos (ou empatados com todos votando).
  const { data: draft } = await v.ctx.admin
    .from("mix_draft_state")
    .select("status")
    .match({ schedule_id: scheduleId, event_date: date })
    .maybeSingle();
  // Lista fechada: este voto pode ter definido os mapas (ou aberto o desempate) e liberado o PICK.
  if (v.classified.length >= v.ctx.schedule.maxPlayers) {
    await detectTiebreaker(scheduleId, date);
    after(() => notifyTiebreaker(scheduleId, date));
    if (!draft) await startDraftIfReady(scheduleId, date, v.classified);
  }
  refresh();
  return { ok: true, message: "Voto de mapas registrado!" };
}

/** Vota em até 2 capitães classificados, nunca em si mesmo (seção 4). */
export async function submitCaptainVotes(
  scheduleId: string,
  date: string,
  candidateIds: string[],
): Promise<ActionResult> {
  const v = await requireClassifiedVoter(scheduleId, date);
  if ("error" in v) return v.error!;
  const unique = [...new Set(candidateIds)];
  if (!unique.length || unique.length > CAPTAIN_VOTES_PER_PLAYER) {
    return fail(`Escolha 1 ou ${CAPTAIN_VOTES_PER_PLAYER} capitães.`, "invalid");
  }
  if (unique.includes(v.session.id)) return fail("Você não pode votar em si mesmo.", "invalid");
  if (unique.some((id) => !v.classified.includes(id)))
    return fail("Só é possível votar em jogadores classificados.", "invalid");

  const occurrence = { schedule_id: scheduleId, event_date: date };
  const { data: draft } = await v.ctx.admin.from("mix_draft_state").select("status").match(occurrence).maybeSingle();
  if (draft) return fail("A seleção de equipes já começou: os votos de capitão estão encerrados.", "closed");

  const match = { ...occurrence, voter_id: v.session.id };
  const del = await v.ctx.admin.from("captain_votes").delete().match(match);
  const ins = del.error
    ? del
    : await v.ctx.admin.from("captain_votes").insert(unique.map((candidate_id) => ({ ...match, candidate_id })));
  if (ins.error) return fail("Não foi possível registrar seu voto.", "error");

  await audit({
    action: "vote.captains",
    outcome: "success",
    actorId: v.session.id,
    scheduleId,
    eventDate: date,
    detail: { candidates: unique },
  });

  // Capitães e mapas decididos (os votos que faltam não mudam nada): a disputa começa sozinha.
  if (v.classified.length >= v.ctx.schedule.maxPlayers) await startDraftIfReady(scheduleId, date, v.classified);
  refresh();
  return { ok: true, message: "Voto de capitães registrado!" };
}
