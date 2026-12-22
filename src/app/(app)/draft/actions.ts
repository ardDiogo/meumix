"use server";

import { canManageLeagueOf } from "@/services/league";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { canManageMixes } from "@/lib/auth/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { audit } from "@/services/audit";
import { getSession } from "@/services/auth";
import { getFeatures } from "@/services/features";
import { syncCaptainProposal } from "@/services/team-suggestion";
import {
  notifyCaptains,
  notifyPicked,
  notifyProposalAccepted,
  notifyProposalRejected,
  notifyPickTurn,
  notifyRepick,
  notifyTeamsDefined,
  notifyTiebreaker,
} from "@/services/notify";
import { detectTiebreaker, mapsPendingForPick, resolveCaptainRounds } from "@/services/tiebreaker";
import { repick } from "@/services/draft-review";
import { teamEditChanges, teamEditError } from "@/lib/team-edit";

export type DraftResult = { ok: true; message: string } | { ok: false; message: string };
const fail = (message: string): DraftResult => ({ ok: false, message });

/** Mensagens das exceções levantadas pelas funções do banco (0005_draft.sql). */
const DB_ERRORS: Record<string, string> = {
  NOT_ENOUGH_PLAYERS: "São necessários 10 jogadores classificados para iniciar a seleção.",
  DRAFT_NOT_STARTED: "A seleção de equipes ainda não começou.",
  PPT_FINISHED: "A disputa de pedra, papel ou tesoura já terminou.",
  NOT_CAPTAIN: "Apenas os capitães podem fazer isso.",
  ALREADY_READY: "Você já confirmou sua jogada. Aguarde o outro capitão.",
  INVALID_CHOICE: "Jogada inválida.",
  NOT_PICKING: "A escolha dos times não está em andamento.",
  NOT_YOUR_TURN: "Não é a sua vez de escolher.",
  PLAYER_TAKEN: "Esse jogador já foi escolhido.",
  NOT_CLASSIFIED: "Só é possível escolher jogadores classificados.",
};
const dbMessage = (msg: string | undefined) =>
  Object.entries(DB_ERRORS).find(([code]) => msg?.includes(code))?.[1] ?? "Não foi possível concluir. Tente novamente.";

function refresh() {
  revalidatePath("/dashboard");
}

/** Inicia a disputa: os 2 mais votados viram capitães. Admin ou automático. */
export async function startDraft(scheduleId: string, date: string): Promise<DraftResult> {
  const session = await getSession();
  if (!canManageMixes(session) || !(await canManageLeagueOf({ scheduleId })))
    return fail("Apenas administradores da liga podem iniciar a seleção.");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.");
  const { error } = await admin.rpc("draft_start", { p_schedule: scheduleId, p_date: date });
  if (error) return fail(dbMessage(error.message));
  // Admin iniciou os capitães: a sugestão pendente deixa de valer.
  await admin
    .from("mix_team_suggestions")
    .update({ status: "rejected", decided_at: new Date().toISOString() })
    .match({ schedule_id: scheduleId, event_date: date })
    .eq("status", "pending");
  if ((await getFeatures()).captain_proposal) await syncCaptainProposal(scheduleId, date, admin);
  after(() => notifyCaptains(scheduleId, date));
  await audit({
    action: "admin.force_start_draft",
    outcome: "success",
    actorId: session!.id,
    scheduleId,
    eventDate: date,
  });
  refresh();
  return { ok: true, message: "Seleção de equipes iniciada!" };
}

/** Capitão envia a jogada do PPT; o banco decide o resultado. */
export async function submitPpt(scheduleId: string, date: string, choice: string): Promise<DraftResult> {
  const session = await getSession();
  if (!session) return fail("Entre na sua conta.");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.");
  // Proposta para os capitães em aberto: o PPT espera as respostas.
  if ((await getFeatures()).captain_proposal) {
    await syncCaptainProposal(scheduleId, date, admin);
    if (await proposalPendingFor(admin, scheduleId, date))
      return fail("Antes do pedra, papel ou tesoura, os capitães respondem a proposta de times.");
  }
  const { data, error } = await admin.rpc("draft_ppt_submit", {
    p_schedule: scheduleId,
    p_date: date,
    p_user: session.id,
    p_choice: choice,
  });
  if (error) return fail(dbMessage(error.message));
  // PPT decidido: na discordância do desempate de mapas, o perdedor fica com o mapa dele.
  if (data === "win") await resolveCaptainRounds(scheduleId, date);
  refresh();
  const messages: Record<string, string> = {
    waiting: "Jogada confirmada! Aguardando o outro capitão.",
    tie: "Empate! Joguem de novo.",
    win: "Disputa encerrada!",
  };
  return { ok: true, message: messages[data as string] ?? "Jogada registrada." };
}

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** A proposta pendente é da dupla de capitães atual (seleção no PPT)? */
async function proposalPendingFor(admin: Admin, scheduleId: string, date: string) {
  const match = { schedule_id: scheduleId, event_date: date };
  const [{ data: draft }, { data: p }] = await Promise.all([
    admin.from("mix_draft_state").select("status, captain_a, captain_b").match(match).maybeSingle(),
    admin.from("mix_team_suggestions").select("team_a, team_b").match(match).eq("status", "pending").maybeSingle(),
  ]);
  return (
    !!draft &&
    !!p &&
    draft.status === "ppt" &&
    (p.team_a as string[])[0] === draft.captain_a &&
    (p.team_b as string[])[0] === draft.captain_b
  );
}

/**
 * Proposta de times para os capitães (regras, 7.1): cada capitão aceita ou recusa.
 * Os dois aceitando, os times da proposta ficam (sem PPT e sem PICK); um recusando,
 * segue o pedra, papel ou tesoura. Sem prazo: espera os dois.
 */
export async function answerCaptainProposal(scheduleId: string, date: string, agree: boolean): Promise<DraftResult> {
  const session = await getSession();
  if (!session) return fail("Entre na sua conta.");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.");
  const match = { schedule_id: scheduleId, event_date: date };
  const [{ data: draft }, { data: proposal }] = await Promise.all([
    admin.from("mix_draft_state").select("status, captain_a, captain_b").match(match).maybeSingle(),
    admin.from("mix_team_suggestions").select("team_a, team_b, status").match(match).maybeSingle(),
  ]);
  if (!draft || draft.status !== "ppt") return fail("A proposta de times já foi encerrada.");
  if (session.id !== draft.captain_a && session.id !== draft.captain_b) return fail(DB_ERRORS.NOT_CAPTAIN!);
  const teamA = (proposal?.team_a as string[] | undefined) ?? [];
  const teamB = (proposal?.team_b as string[] | undefined) ?? [];
  if (!proposal || teamA[0] !== draft.captain_a || teamB[0] !== draft.captain_b)
    return fail("Não há proposta de times para estes capitães.");
  if (proposal.status !== "pending") return fail("A proposta de times já foi encerrada.");

  const { error } = await admin
    .from("mix_team_suggestion_votes")
    .upsert({ ...match, user_id: session.id, agree }, { onConflict: "schedule_id,event_date,user_id" });
  if (error) return fail("Não foi possível registrar sua resposta.");
  await audit({
    action: "vote.captain_proposal",
    outcome: "success",
    actorId: session.id,
    scheduleId,
    eventDate: date,
    detail: { agree },
  });

  if (!agree) {
    // Um recusou: segue o PPT (só a pendente vira recusada; corrida com o aceite não desfaz).
    const { data: closed } = await admin
      .from("mix_team_suggestions")
      .update({ status: "rejected", decided_at: new Date().toISOString() })
      .match(match)
      .eq("status", "pending")
      .select("schedule_id");
    if (closed?.length) after(() => notifyProposalRejected(scheduleId, date, session.id));
    refresh();
    return { ok: true, message: "Proposta recusada. Agora é o pedra, papel ou tesoura." };
  }

  const other = session.id === draft.captain_a ? (draft.captain_b as string) : (draft.captain_a as string);
  const { data: theirs } = await admin
    .from("mix_team_suggestion_votes")
    .select("agree")
    .match({ ...match, user_id: other })
    .maybeSingle();
  if (theirs?.agree !== true) {
    // Falta o outro: avisa no celular que este já aceitou.
    after(() => notifyProposalAccepted(scheduleId, date, session.id));
    refresh();
    return { ok: true, message: "Proposta aceita! Aguardando o outro capitão." };
  }

  // Os dois aceitaram: os times da proposta viram a seleção concluída (só sai do PPT uma vez).
  const { data: done, error: doneError } = await admin
    .from("mix_draft_state")
    .update({
      status: "completed",
      a_ready: true,
      b_ready: true,
      team_a: teamA,
      team_b: teamB,
      current_turn: null,
      updated_at: new Date().toISOString(),
    })
    .match({ ...match, status: "ppt", captain_a: draft.captain_a, captain_b: draft.captain_b })
    .select("schedule_id");
  if (doneError) return fail("Não foi possível fechar os times.");
  if (!done?.length) return fail("A proposta de times já foi encerrada.");
  await admin
    .from("mix_team_suggestions")
    .update({ status: "accepted", decided_at: new Date().toISOString() })
    .match(match);
  await detectTiebreaker(scheduleId, date);
  after(async () => {
    await notifyTeamsDefined(scheduleId, date);
    await notifyTiebreaker(scheduleId, date);
  });
  refresh();
  return { ok: true, message: "Os dois capitães aceitaram! Os times estão definidos." };
}

/** Capitão escolhe um jogador; o banco relê o estado travado e valida a vez. */
export async function pickPlayer(scheduleId: string, date: string, playerId: string): Promise<DraftResult> {
  const session = await getSession();
  if (!session) return fail("Entre na sua conta.");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.");
  // Mapas antes do PICK: com desempate de mapas em aberto, espera.
  if (await mapsPendingForPick(scheduleId, date))
    return fail("Primeiro os capitães definem os mapas do desempate (quadro Mapas do mix).");
  const { data, error } = await admin.rpc("draft_pick", {
    p_schedule: scheduleId,
    p_date: date,
    p_user: session.id,
    p_player: playerId,
  });
  if (error) return fail(dbMessage(error.message));
  type PickState = Parameters<typeof notifyPickTurn>[2] & {
    status: string;
    captain_a: string;
    captain_b: string;
    team_a: string[];
    team_b: string[];
    current_turn: "a" | "b" | null;
  };
  let state = data as PickState | null;
  const picks = [{ player: playerId, by: session.id, state }];
  let autoMessage = "";
  // Sobrou um jogador só: vai direto para o time da vez (a última escolha não tem o que escolher).
  if (state?.status === "draft" && state.current_turn) {
    const { data: classified } = await admin.rpc("mix_classified", { p_schedule: scheduleId, p_date: date });
    const taken = new Set([...(state.team_a ?? []), ...(state.team_b ?? [])]);
    const left = ((classified as string[] | null) ?? []).filter((id) => !taken.has(id));
    if (left.length === 1) {
      const captain = state.current_turn === "a" ? state.captain_a : state.captain_b;
      const last = await admin.rpc("draft_pick", {
        p_schedule: scheduleId,
        p_date: date,
        p_user: captain,
        p_player: left[0],
      });
      if (!last.error && last.data) {
        state = last.data as PickState;
        picks.push({ player: left[0]!, by: captain, state });
        const { data: who } = await admin.from("profiles").select("display_name").eq("id", left[0]!).maybeSingle();
        autoMessage = ` ${(who?.display_name as string | undefined) ?? "O último jogador"} foi para o outro time automaticamente.`;
      }
    }
  }
  // Escolha concluída → checa desempate de mapas (idempotente).
  const completed = state?.status === "completed";
  if (completed) await detectTiebreaker(scheduleId, date);
  after(async () => {
    for (const p of picks) {
      await notifyPicked(scheduleId, date, p.player, p.by);
      if (p.state) await notifyPickTurn(scheduleId, date, p.state, p.by);
    }
    if (completed) await notifyTeamsDefined(scheduleId, date);
    if (completed) await notifyTiebreaker(scheduleId, date);
  });
  refresh();
  return { ok: true, message: `Jogador escolhido!${autoMessage}` };
}

/**
 * Admin: `draft` zera a disputa e as escolhas (mantém os votos de capitão);
 * `all` também apaga os votos de capitão.
 */
export async function resetDraft(scheduleId: string, date: string, scope: "draft" | "all"): Promise<DraftResult> {
  const session = await getSession();
  if (!canManageMixes(session) || !(await canManageLeagueOf({ scheduleId })))
    return fail("Apenas administradores da liga podem reiniciar a seleção.");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.");
  const match = { schedule_id: scheduleId, event_date: date };
  const draft = await admin.from("mix_draft_state").delete().match(match);
  if (draft.error) return fail("Não foi possível reiniciar a seleção.");
  // Times desfeitos: os palpites do bolão deixam de valer (o bolão reabre com os times novos).
  await admin.from("mix_predictions").delete().match(match);
  // Reiniciar a escolha também descarta o desempate de mapas (depende dos times).
  await admin.from("map_tiebreaker_rounds").delete().match(match);
  // A sugestão de times (se houver) é refeita e votada de novo.
  await admin.from("mix_team_suggestions").delete().match(match);
  if (scope === "all") {
    const votes = await admin.from("captain_votes").delete().match(match);
    if (votes.error) return fail("A seleção foi reiniciada, mas os votos de capitão não foram apagados.");
  }
  await audit({
    action: scope === "all" ? "admin.reset_all" : "admin.reset_draft",
    outcome: "success",
    actorId: session!.id,
    scheduleId,
    eventDate: date,
  });
  refresh();
  return { ok: true, message: scope === "all" ? "Seleção e votos de capitão reiniciados." : "Seleção reiniciada." };
}

/**
 * Super admin: define os 2 capitães na mão (para destravar um mix com
 * problema). Desfaz a seleção que houver e recomeça do pedra-papel-tesoura
 * com os capitães escolhidos; os votos de capitão ficam como estão.
 */
export async function setCaptains(
  scheduleId: string,
  date: string,
  captainA: string,
  captainB: string,
): Promise<DraftResult> {
  const session = await getSession();
  if (!session?.isSuperAdmin) return fail("Apenas o super admin pode definir os capitães.");
  if (!captainA || !captainB || captainA === captainB) return fail("Escolha 2 capitães diferentes.");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.");
  const match = { schedule_id: scheduleId, event_date: date };

  const [{ data: classified, error }, { data: finalized }] = await Promise.all([
    admin.rpc("mix_classified", { p_schedule: scheduleId, p_date: date }),
    admin.from("mix_matches").select("id").match(match).limit(1).maybeSingle(),
  ]);
  if (error) return fail("Não foi possível consultar a lista.");
  if (finalized) return fail("Este mix já foi finalizado.");
  const ids = (classified as string[] | null) ?? [];
  const { data: schedule } = await admin.from("mix_schedules").select("max_players").eq("id", scheduleId).maybeSingle();
  if (ids.length < ((schedule?.max_players as number | undefined) ?? 10)) return fail(DB_ERRORS.NOT_ENOUGH_PLAYERS!);
  if (!ids.includes(captainA) || !ids.includes(captainB)) return fail("Os capitães precisam estar classificados.");

  // Desfaz a seleção atual e o que depende dos times (como em resetDraft).
  const draft = await admin.from("mix_draft_state").delete().match(match);
  if (draft.error) return fail("Não foi possível definir os capitães.");
  await Promise.all([
    admin.from("mix_predictions").delete().match(match),
    admin.from("map_tiebreaker_rounds").delete().match(match),
    admin
      .from("mix_team_suggestions")
      .update({ status: "rejected", decided_at: new Date().toISOString() })
      .match(match)
      .eq("status", "pending"),
  ]);
  const { error: insertError } = await admin
    .from("mix_draft_state")
    .insert({ ...match, captain_a: captainA, captain_b: captainB });
  if (insertError) return fail("Não foi possível definir os capitães.");
  // Proposta para os capitães: refeita para a dupla nova.
  if ((await getFeatures()).captain_proposal) await syncCaptainProposal(scheduleId, date, admin);

  after(() => notifyCaptains(scheduleId, date));
  await audit({
    action: "admin.set_captains",
    outcome: "success",
    actorId: session.id,
    scheduleId,
    eventDate: date,
    detail: { captain_a: captainA, captain_b: captainB },
  });
  refresh();
  return { ok: true, message: "Capitães definidos! Agora é o pedra-papel-tesoura." };
}

/**
 * Troca no time tirado (um classificado saiu e o reserva entrou no lugar): cada capitão
 * responde. Os dois mantendo, o time fica; um pedindo para tirar de novo, recomeça.
 */
export async function answerDraftReview(scheduleId: string, date: string, keep: boolean): Promise<DraftResult> {
  const session = await getSession();
  if (!session) return fail("Entre na sua conta.");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.");
  const match = { schedule_id: scheduleId, event_date: date };
  const [{ data: draft }, { data: review }] = await Promise.all([
    admin.from("mix_draft_state").select("captain_a, captain_b, status").match(match).maybeSingle(),
    admin.from("mix_draft_reviews").select("vote_a, vote_b, status").match(match).maybeSingle(),
  ]);
  if (!draft || !review || review.status !== "pending") return fail("Não há troca aguardando resposta.");
  const side = session.id === draft.captain_a ? "a" : session.id === draft.captain_b ? "b" : null;
  if (!side) return fail("Só os capitães respondem.");

  await audit({
    action: "draft.review",
    outcome: "success",
    actorId: session.id,
    scheduleId,
    eventDate: date,
    detail: { decisao: keep ? "manter" : "tirar_novamente" },
  });

  if (!keep) {
    // Recomeça só o PICK: o vencedor do pedra, papel ou tesoura escolhe primeiro de novo.
    const started = await repick(admin, scheduleId, date);
    if (started) after(() => notifyRepick(scheduleId, date));
    refresh();
    return {
      ok: true,
      message: "Vamos tirar o time novamente. Quem venceu o pedra, papel ou tesoura escolhe primeiro.",
    };
  }

  const other = side === "a" ? review.vote_b : review.vote_a;
  const now = new Date().toISOString();
  await admin
    .from("mix_draft_reviews")
    .update({ [`vote_${side}`]: true, status: other === true ? "kept" : "pending", updated_at: now })
    .match(match);
  // Avisa as telas abertas (o painel acompanha a seleção em tempo real).
  await admin.from("mix_draft_state").update({ updated_at: now }).match(match);
  refresh();
  return {
    ok: true,
    message:
      other === true ? "Time mantido! Os dois capitães concordaram." : "Resposta registrada. Falta o outro capitão.",
  };
}

/**
 * Admin da liga ou super admin: muda os times já tirados (arrastando no painel). Vale na hora:
 * os palpites do bolão são zerados (o bolão reabre com os times novos e avisa), uma troca
 * pendente para os capitães deixa de valer e fica no histórico quem mudou de lado.
 * `base` são os times que o admin estava vendo: se alguém mudou antes, recusa.
 */
export async function setTeams(
  scheduleId: string,
  date: string,
  teamA: string[],
  teamB: string[],
  base: { a: string[]; b: string[] },
): Promise<DraftResult> {
  const session = await getSession();
  if (!canManageMixes(session) || !(await canManageLeagueOf({ scheduleId })))
    return fail("Apenas administradores da liga podem mudar os times.");
  const admin = createSupabaseAdminClient();
  if (!admin) return fail("Servidor não configurado.");
  const match = { schedule_id: scheduleId, event_date: date };
  const [{ data: draft }, { data: classified, error }, { data: finalized }] = await Promise.all([
    admin
      .from("mix_draft_state")
      .select("status, captain_a, captain_b, team_a, team_b, updated_at")
      .match(match)
      .maybeSingle(),
    admin.rpc("mix_classified", { p_schedule: scheduleId, p_date: date }),
    admin.from("mix_matches").select("id").match(match).limit(1).maybeSingle(),
  ]);
  if (error) return fail("Não foi possível consultar a lista.");
  if (finalized) return fail("Este mix já foi finalizado.");
  if (!draft || draft.status !== "completed") return fail("Os times só podem ser mudados depois de tirados.");
  const before = { a: (draft.team_a as string[]) ?? [], b: (draft.team_b as string[]) ?? [] };
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((id, i) => id === y[i]);
  if (!same(before.a, base.a) || !same(before.b, base.b))
    return fail("Os times mudaram enquanto você editava. Confira e tente de novo.");
  const problem = teamEditError({
    teamA,
    teamB,
    captainA: draft.captain_a as string,
    captainB: draft.captain_b as string,
    classified: (classified as string[] | null) ?? [],
  });
  if (problem) return fail(problem);
  const moves = teamEditChanges(before, { a: teamA, b: teamB });
  if (!moves.length) return fail("Nenhum jogador mudou de time.");

  const now = new Date().toISOString();
  const { data: saved, error: saveError } = await admin
    .from("mix_draft_state")
    .update({ team_a: teamA, team_b: teamB, updated_at: now })
    .match({ ...match, status: "completed", updated_at: draft.updated_at as string })
    .select("schedule_id");
  if (saveError) return fail("Não foi possível salvar os times.");
  if (!saved?.length) return fail("Os times mudaram enquanto você editava. Confira e tente de novo.");
  // Times novos: os palpites do bolão deixam de valer e a troca pendente dos capitães sai.
  await Promise.all([
    admin.from("mix_predictions").delete().match(match),
    admin.from("mix_draft_reviews").delete().match(match),
  ]);
  await audit({
    action: "admin.set_teams",
    outcome: "success",
    actorId: session!.id,
    scheduleId,
    eventDate: date,
    detail: { antes: before, depois: { a: teamA, b: teamB }, trocas: moves },
  });
  after(() => notifyTeamsDefined(scheduleId, date));
  refresh();
  return {
    ok: true,
    message: `Times salvos (${moves.length} ${moves.length > 1 ? "jogadores mudaram" : "jogador mudou"} de lado).`,
  };
}
