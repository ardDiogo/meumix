import "server-only";
import { eloInLeague, getCurrentLeague, leagueOfSchedule } from "./league";
import { ACCEPT_RATIO, playerStrength, suggestTeams, winProbability, type BalancePlayer } from "@/lib/team-balance";
import { captainSplit } from "@/lib/team-sim";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { readClient } from "./read-client";

export interface SuggestionView {
  teamA: string[];
  teamB: string[];
  scoreA: number;
  scoreB: number;
  /** Chance do time A (0–1). */
  probA: number;
  status: "pending" | "accepted" | "rejected";
  agree: number;
  disagree: number;
  needed: number;
  myVote: boolean | null;
  /** Ajuste do CSRep usado no cálculo. */
  usesCsrep: boolean;
}

type Client = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

/** Dados de cada jogador para o balanceamento (ELO, nível, histórico e HLTV do CSRep). */
export async function loadBalancePlayers(
  client: Client,
  ids: string[],
  scheduleId: string | null = null,
): Promise<BalancePlayer[]> {
  if (!ids.length) return [];
  const [{ data: profiles }, analyses] = await Promise.all([
    client
      .from("profiles")
      .select("id, elo, level, mixes_played, total_wins, mvp_count, lanterna_count, avg_adr, avg_kast")
      .in("id", ids),
    client
      .from("player_ai_analyses")
      .select("user_id, metrics, created_at")
      .in("user_id", ids)
      .order("created_at", { ascending: false }),
  ]);
  const hltv = new Map<string, number>();
  if (!analyses.error) {
    for (const a of analyses.data ?? []) {
      const v = (a.metrics as { hltv_rating?: number | null })?.hltv_rating;
      if (!hltv.has(a.user_id as string) && typeof v === "number") hltv.set(a.user_id as string, v);
    }
  }
  const byId = new Map((profiles ?? []).map((p) => [p.id as string, p]));
  // ELO e nível da liga do mix (pela agenda; sem agenda, a liga do topo).
  const leagueId = scheduleId ? await leagueOfSchedule(scheduleId) : ((await getCurrentLeague())?.id ?? null);
  const elos = await eloInLeague(client, leagueId, ids);
  return ids.map((id) => {
    const p = byId.get(id);
    return {
      id,
      elo: elos.get(id)?.elo ?? (p?.elo as number) ?? 0,
      level: elos.get(id)?.level ?? (p?.level as number) ?? 1,
      games: (p?.mixes_played as number) ?? 0,
      wins: (p?.total_wins as number) ?? 0,
      mvps: (p?.mvp_count as number) ?? 0,
      lanterns: (p?.lanterna_count as number) ?? 0,
      adr: p?.avg_adr == null ? null : Number(p.avg_adr),
      kast: p?.avg_kast == null ? null : Number(p.avg_kast),
      hltv: hltv.get(id) ?? null,
    };
  });
}

/** Chance do time A com os dados atuais dos jogadores. */
export async function teamWinProbability(teamA: string[], teamB: string[], scheduleId: string | null = null) {
  const client = await readClient();
  if (!client || !teamA.length || !teamB.length) return null;
  const players = await loadBalancePlayers(client, [...teamA, ...teamB], scheduleId);
  const by = new Map(players.map((p) => [p.id, p]));
  return winProbability(
    teamA.map((id) => by.get(id)!),
    teamB.map((id) => by.get(id)!),
  );
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/**
 * Garante a sugestão quando há 10 classificados, a função está ligada e a
 * escolha de times não começou. Se os classificados mudarem, refaz.
 * Falha aberta: sem a migração 0014, simplesmente não há sugestão.
 */
export async function syncSuggestion(opts: {
  scheduleId: string;
  date: string;
  classified: string[];
  maxPlayers: number;
  enabled: boolean;
  draftStarted: boolean;
}) {
  const admin = createSupabaseAdminClient();
  if (!admin) return;
  const match = { schedule_id: opts.scheduleId, event_date: opts.date };
  const { data: current, error } = await admin
    .from("mix_team_suggestions")
    .select("team_a, team_b, status")
    .match(match)
    .maybeSingle();
  if (error) return;
  const members = current ? [...(current.team_a as string[]), ...(current.team_b as string[])] : [];
  const valid = current && sameSet(members, opts.classified);

  if (current && !valid && current.status !== "accepted") {
    await admin.from("mix_team_suggestions").delete().match(match);
  }
  if (valid || opts.draftStarted || !opts.enabled) return;
  if (opts.maxPlayers !== 10 || opts.classified.length !== 10) return;

  const players = await loadBalancePlayers(admin, opts.classified, opts.scheduleId);
  const s = suggestTeams(players);
  if (!s) return;
  const by = new Map(players.map((p) => [p.id, p]));
  const probA = winProbability(
    s.teamA.map((id) => by.get(id)!),
    s.teamB.map((id) => by.get(id)!),
  );
  await admin.from("mix_team_suggestions").upsert(
    {
      ...match,
      team_a: s.teamA,
      team_b: s.teamB,
      score_a: s.scoreA,
      score_b: s.scoreB,
      win_prob_a: probA,
      status: "pending",
    },
    { onConflict: "schedule_id,event_date", ignoreDuplicates: true },
  );
}

export async function loadSuggestion(
  scheduleId: string,
  date: string,
  viewerId: string | null,
  classified: string[],
): Promise<SuggestionView | null> {
  const client = await readClient();
  if (!client) return null;
  const match = { schedule_id: scheduleId, event_date: date };
  const [{ data: s, error }, { data: votes }] = await Promise.all([
    client.from("mix_team_suggestions").select("*").match(match).maybeSingle(),
    client.from("mix_team_suggestion_votes").select("user_id, agree").match(match),
  ]);
  if (error || !s) return null;
  const counted = (votes ?? []).filter((v) => classified.includes(v.user_id as string));
  const players = await loadBalancePlayers(client, [...(s.team_a as string[]), ...(s.team_b as string[])], scheduleId);
  return {
    teamA: s.team_a as string[],
    teamB: s.team_b as string[],
    scoreA: Number(s.score_a ?? 0),
    scoreB: Number(s.score_b ?? 0),
    probA: Number(s.win_prob_a ?? 0.5),
    status: s.status as SuggestionView["status"],
    agree: counted.filter((v) => v.agree).length,
    disagree: counted.filter((v) => !v.agree).length,
    needed: Math.ceil(classified.length * ACCEPT_RATIO),
    myVote: viewerId ? ((counted.find((v) => v.user_id === viewerId)?.agree as boolean | undefined) ?? null) : null,
    usesCsrep: players.some((p) => p.hltv != null),
  };
}

/* ----------------- Proposta de times para os capitães (7.1) ---------------- */

/** Proposta para os capitães, como a tela mostra. */
export interface CaptainProposalView {
  teamA: string[];
  teamB: string[];
  /** Chance do time A (0–1). */
  probA: number;
  status: "pending" | "accepted" | "rejected";
  /** Resposta de cada capitão (null: ainda não respondeu). */
  answerA: boolean | null;
  answerB: boolean | null;
}

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/**
 * Com a proposta para os capitães ligada: quando os capitães saem da votação
 * (seleção em "ppt", ninguém jogou ainda), cria a proposta mais perto de 50% × 50%
 * com cada capitão de um lado. Capitães ou classificados trocados antes do PPT
 * refazem a proposta; sem seleção, uma proposta pendente sobrando sai.
 * Devolve true se criou uma proposta nova. Falha aberta (sem a 0014, nada acontece).
 */
export async function syncCaptainProposal(scheduleId: string, date: string, client: Admin | null = null) {
  const admin = client ?? createSupabaseAdminClient();
  if (!admin) return false;
  const match = { schedule_id: scheduleId, event_date: date };
  const [{ data: draft }, { data: current, error }] = await Promise.all([
    admin
      .from("mix_draft_state")
      .select("status, captain_a, captain_b, a_ready, b_ready, tie_count")
      .match(match)
      .maybeSingle(),
    admin.from("mix_team_suggestions").select("team_a, team_b, status").match(match).maybeSingle(),
  ]);
  if (error) return false;
  if (!draft) {
    // Seleção desfeita: a proposta pendente não vale mais.
    if (current?.status === "pending") await admin.from("mix_team_suggestions").delete().match(match);
    return false;
  }
  // Só antes do PPT começar.
  if (draft.status !== "ppt" || draft.a_ready || draft.b_ready || Number(draft.tie_count ?? 0) > 0) return false;
  const capA = draft.captain_a as string;
  const capB = draft.captain_b as string;
  const { data: list } = await admin.rpc("mix_classified", { p_schedule: scheduleId, p_date: date });
  const classified = (list as string[] | null) ?? [];
  if (classified.length !== 10 || !classified.includes(capA) || !classified.includes(capB)) return false;
  if (current) {
    const teamA = current.team_a as string[];
    const teamB = current.team_b as string[];
    const same = teamA[0] === capA && teamB[0] === capB && sameSet([...teamA, ...teamB], classified);
    // Mesma dupla e mesma lista: fica como está (inclusive recusada: segue o PPT).
    if (same) return false;
    await admin.from("mix_team_suggestions").delete().match(match);
  }
  const players = await loadBalancePlayers(admin, classified, scheduleId);
  const split = captainSplit(players, capA, capB);
  if (!split) return false;
  const by = new Map(players.map((p) => [p.id, p]));
  const sum = (ids: string[]) => Math.round(ids.reduce((s, id) => s + playerStrength(by.get(id)!), 0) * 10) / 10;
  const { data: inserted } = await admin
    .from("mix_team_suggestions")
    .upsert(
      {
        ...match,
        team_a: split.teamA,
        team_b: split.teamB,
        score_a: sum(split.teamA),
        score_b: sum(split.teamB),
        win_prob_a: split.probA,
        status: "pending",
      },
      { onConflict: "schedule_id,event_date", ignoreDuplicates: true },
    )
    .select("schedule_id");
  return !!inserted?.length;
}

/** A proposta da dupla de capitães atual (null se não houver). */
export async function loadCaptainProposal(
  scheduleId: string,
  date: string,
  captainA: string,
  captainB: string,
): Promise<CaptainProposalView | null> {
  const client = await readClient();
  if (!client) return null;
  const match = { schedule_id: scheduleId, event_date: date };
  const [{ data: s, error }, { data: votes }] = await Promise.all([
    client.from("mix_team_suggestions").select("*").match(match).maybeSingle(),
    client.from("mix_team_suggestion_votes").select("user_id, agree").match(match),
  ]);
  if (error || !s) return null;
  const teamA = s.team_a as string[];
  const teamB = s.team_b as string[];
  if (teamA[0] !== captainA || teamB[0] !== captainB) return null;
  const answer = (id: string) => ((votes ?? []).find((v) => v.user_id === id)?.agree as boolean | undefined) ?? null;
  return {
    teamA,
    teamB,
    probA: Number(s.win_prob_a ?? 0.5),
    status: s.status as CaptainProposalView["status"],
    answerA: answer(captainA),
    answerB: answer(captainB),
  };
}
