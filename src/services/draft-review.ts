import "server-only";
import { pickReplacementCaptain, replacementPool } from "@/lib/captain-replace";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getFeatures } from "./features";
import { loadBalancePlayers, syncCaptainProposal } from "./team-suggestion";

/**
 * Time tirado e mudanças na lista (docs/regras-do-mix.md).
 *
 * - Reserva entra ou sai: nada muda.
 * - Seleção em andamento: se sai alguém já escolhido, o PICK recomeça; se sai alguém
 *   ainda não escolhido, o reserva que sobe entra no pool.
 * - Time tirado: quem sai é trocado pelo reserva que sobe, no mesmo time, e os 2
 *   capitães respondem "manter o time" (os dois) ou "tirar novamente" (basta um).
 *   Sem reserva, a vaga fica aberta até alguém entrar.
 * - "Tirar novamente" recomeça só o PICK: mesmos capitães e o vencedor do pedra, papel
 *   ou tesoura escolhe primeiro de novo (sem jogar outra vez).
 * - Se sai um capitão, o outro continua e o de maior nível do time dele vira capitão
 *   (src/lib/captain-replace.ts), herdando o lado e a vitória no PPT. Time tirado: o time
 *   fica (o reserva entra no lugar) e os 2 capitães respondem, como acima. Escolha em
 *   andamento: recomeça o PICK. Antes do PICK: recomeça do PPT. Saindo os dois: votos.
 */

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;
export interface DraftChange {
  out: string | null;
  in: string | null;
  side: "A" | "B";
}

export interface DraftReviewView {
  changes: DraftChange[];
  voteA: boolean | null;
  voteB: boolean | null;
  status: "pending" | "kept";
}

const occ = (scheduleId: string, date: string) => ({ schedule_id: scheduleId, event_date: date });

/**
 * Recomeça só o PICK: mantém os capitães e o vencedor do pedra, papel ou tesoura (escolhe
 * primeiro de novo), cada time volta a ter só o capitão e os palpites do bolão são zerados.
 * Sem vencedor gravado (não deveria acontecer), recomeça do zero.
 */
export async function repick(admin: Admin, scheduleId: string, date: string) {
  const { data: d } = await admin
    .from("mix_draft_state")
    .select("captain_a, captain_b, winner")
    .match(occ(scheduleId, date))
    .maybeSingle();
  if (!d?.winner) return redraft(admin, scheduleId, date);
  const { error } = await admin
    .from("mix_draft_state")
    .update({
      status: "draft",
      current_turn: d.winner === d.captain_a ? "a" : "b",
      turn_number: 0,
      picks_in_turn: 0,
      team_a: [d.captain_a],
      team_b: [d.captain_b],
      updated_at: new Date().toISOString(),
    })
    .match(occ(scheduleId, date));
  if (error) return false;
  await admin.from("mix_draft_reviews").delete().match(occ(scheduleId, date));
  await admin.from("mix_predictions").delete().match(occ(scheduleId, date));
  return true;
}

/** Recomeça a seleção do zero (capitão novo): apaga o time e os palpites; capitães pelos votos. */
export async function redraft(admin: Admin, scheduleId: string, date: string) {
  await admin.from("mix_draft_state").delete().match(occ(scheduleId, date));
  await admin.from("mix_predictions").delete().match(occ(scheduleId, date));
  const { error } = await admin.rpc("draft_start", { p_schedule: scheduleId, p_date: date });
  return !error;
}

/**
 * Troca um capitão: recomeça do pedra, papel ou tesoura com a dupla nova (como o admin ao
 * definir os capitães). Apaga o time, os palpites, o desempate de mapas e a troca pendente;
 * a proposta de times pendente é recusada e refeita para a dupla nova. Votos continuam.
 */
async function restartWithCaptains(admin: Admin, scheduleId: string, date: string, capA: string, capB: string) {
  const match = occ(scheduleId, date);
  const { error } = await admin.from("mix_draft_state").delete().match(match);
  if (error) return false;
  await Promise.all([
    admin.from("mix_predictions").delete().match(match),
    admin.from("map_tiebreaker_rounds").delete().match(match),
    admin.from("mix_draft_reviews").delete().match(match),
    admin
      .from("mix_team_suggestions")
      .update({ status: "rejected", decided_at: new Date().toISOString() })
      .match(match)
      .eq("status", "pending"),
  ]);
  const { error: insertError } = await admin
    .from("mix_draft_state")
    .insert({ ...match, captain_a: capA, captain_b: capB });
  if (insertError) return false;
  if ((await getFeatures()).captain_proposal) await syncCaptainProposal(scheduleId, date, admin);
  return true;
}

/**
 * Ajusta o time depois de uma mudança na lista. Devolve o que aconteceu, para o
 * aviso no celular: "review" (troca aguardando os capitães), "redraft" ou nada.
 */
export async function reconcileTeams(
  admin: Admin,
  scheduleId: string,
  date: string,
): Promise<
  | { kind: "review"; changes: DraftChange[]; captains: [string, string] }
  | { kind: "redraft" }
  | { kind: "repick" }
  | null
> {
  const { data: d } = await admin.from("mix_draft_state").select("*").match(occ(scheduleId, date)).maybeSingle();
  if (!d) return null;
  const [{ data: cls }, { data: sched }] = await Promise.all([
    admin.rpc("mix_classified", { p_schedule: scheduleId, p_date: date }),
    admin.from("mix_schedules").select("max_players").eq("id", scheduleId).maybeSingle(),
  ]);
  const classified = new Set((cls as string[] | null) ?? []);
  const half = Math.floor(Number(sched?.max_players ?? 10) / 2);
  const a = [...((d.team_a as string[]) ?? [])];
  const b = [...((d.team_b as string[]) ?? [])];
  const captains = [d.captain_a as string, d.captain_b as string] as [string, string];

  const gone = captains.filter((c) => !classified.has(c));
  let newCaptain: { id: string; side: "A" | "B" } | null = null;
  // Os dois capitães fora da lista: tira de novo (com os capitães que os votos apontarem).
  if (gone.length === 2) {
    await redraft(admin, scheduleId, date);
    return { kind: "redraft" };
  }
  // Um capitão saiu: o outro continua e entra o de maior nível do time de quem saiu.
  if (gone.length === 1) {
    const goneIsA = gone[0] === captains[0];
    const stay = goneIsA ? captains[1] : captains[0];
    const order = (cls as string[] | null) ?? [];
    const pool = replacementPool({
      classified: order,
      team: goneIsA ? a : b,
      otherTeam: goneIsA ? b : a,
      gone: gone[0]!,
      stay,
      teamsDone: d.status === "completed",
    });
    const players = await loadBalancePlayers(admin, pool, scheduleId);
    const next = pickReplacementCaptain(players);
    if (!next) {
      await redraft(admin, scheduleId, date);
      return { kind: "redraft" };
    }
    const capA = goneIsA ? next : stay;
    const capB = goneIsA ? stay : next;
    // Antes do PICK (PPT ou proposta): recomeça do pedra, papel ou tesoura com a dupla nova.
    if (d.status === "ppt") {
      if (!(await restartWithCaptains(admin, scheduleId, date, capA, capB))) await redraft(admin, scheduleId, date);
      return { kind: "redraft" };
    }
    // Já houve PPT: o capitão novo herda o lado (e a vitória no PPT, se era de quem saiu).
    const winner = d.winner === gone[0] ? next : (d.winner as string | null);
    const { error: capError } = await admin
      .from("mix_draft_state")
      .update({ captain_a: capA, captain_b: capB, winner, updated_at: new Date().toISOString() })
      .match(occ(scheduleId, date));
    if (capError) {
      await redraft(admin, scheduleId, date);
      return { kind: "redraft" };
    }
    // Escolha em andamento: recomeça o PICK com quem venceu o PPT escolhendo primeiro.
    if (d.status !== "completed") {
      await repick(admin, scheduleId, date);
      return { kind: "repick" };
    }
    // Time tirado: o time fica; o reserva entra no lugar e os 2 capitães respondem (abaixo).
    captains[0] = capA;
    captains[1] = capB;
    newCaptain = { id: next, side: goneIsA ? "A" : "B" };
  }

  if (d.status !== "completed") {
    // Escolha em andamento: saiu alguém já escolhido → recomeça o PICK (mesmo vencedor do
    // pedra, papel ou tesoura); o resto se ajusta sozinho (quem ainda não foi escolhido
    // sai do pool e o reserva que sobe entra nele).
    if ([...a, ...b].some((id) => !classified.has(id))) {
      await repick(admin, scheduleId, date);
      return { kind: "repick" };
    }
    return null;
  }

  const members = new Set([...a, ...b]);
  const out = [...members].filter((id) => !classified.has(id));
  const incoming = [...classified].filter((id) => !members.has(id));
  if (!out.length && !incoming.length) return null;

  const changes: DraftChange[] = [];
  for (const o of out) {
    const side = a.includes(o) ? "A" : "B";
    const team = side === "A" ? a : b;
    const sub = incoming.shift() ?? null;
    if (sub) team[team.indexOf(o)] = sub;
    else team.splice(team.indexOf(o), 1);
    changes.push({ out: o, in: sub, side });
  }
  // Vagas abertas antes (sem reserva na hora) preenchidas por quem entrou agora.
  while (incoming.length && (a.length < half || b.length < half)) {
    const side = a.length < half ? "A" : "B";
    const sub = incoming.shift()!;
    (side === "A" ? a : b).push(sub);
    changes.push({ out: null, in: sub, side });
  }

  // Capitão novo vai para o 1º lugar do time (o capitão é sempre o primeiro).
  if (newCaptain) {
    const team = newCaptain.side === "A" ? a : b;
    const i = team.indexOf(newCaptain.id);
    if (i > 0) team.unshift(...team.splice(i, 1));
  }

  const now = new Date().toISOString();
  await admin.from("mix_draft_state").update({ team_a: a, team_b: b, updated_at: now }).match(occ(scheduleId, date));

  // Só pergunta aos capitães quando alguém entrou no time.
  const entered = changes.filter((c) => c.in);
  if (!entered.length) return null;
  const { data: current } = await admin
    .from("mix_draft_reviews")
    .select("changes")
    .match(occ(scheduleId, date))
    .maybeSingle();
  const all = [...(((current?.changes as DraftChange[] | undefined) ?? []) as DraftChange[]), ...changes];
  await admin.from("mix_draft_reviews").upsert(
    {
      ...occ(scheduleId, date),
      changes: all,
      vote_a: null,
      vote_b: null,
      status: "pending",
      updated_at: now,
    },
    { onConflict: "schedule_id,event_date" },
  );
  return { kind: "review", changes, captains };
}

/** Troca aguardando (ou já decidida) dos capitães. Sem a migração 0050: nenhuma. */
export async function loadReview(
  client: { from: Admin["from"] },
  scheduleId: string,
  date: string,
): Promise<DraftReviewView | null> {
  const { data, error } = await client.from("mix_draft_reviews").select("*").match(occ(scheduleId, date)).maybeSingle();
  if (error || !data) return null;
  return {
    changes: (data.changes as DraftChange[]) ?? [],
    voteA: (data.vote_a as boolean | null) ?? null,
    voteB: (data.vote_b as boolean | null) ?? null,
    status: data.status as DraftReviewView["status"],
  };
}
