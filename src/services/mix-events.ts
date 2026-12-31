import "server-only";
import { cachedProfiles } from "./cached-reads";
import { cache } from "react";
import { viewerDiscipline } from "@/services/strikes";
import { queueOrder } from "@/lib/strikes";
import { currentOccurrence, describeRecurrence, type Occurrence } from "@/lib/mix-schedule";
import { isAuthConfigured } from "@/lib/supabase/config";
import { readClient } from "./read-client";
import { cachedSkips, cachedScheduleRows } from "./cached-reads";
import { allClassifiedVoted, captainsDecided, mapCountOf, MAPS_IN_ROTATION, tally } from "@/lib/mix-rules";
import { loadReview, type DraftReviewView } from "./draft-review";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { after } from "next/server";
import { getFeatures } from "./features";
import { activePenalties, type Penalty } from "./penalties";
import { detectTiebreaker, finalMaps, mapsReady, type RoundRow } from "./tiebreaker";
import type { MixRecurrence, Weekday } from "@/types/domain";
import { profileAvatars } from "./avatars";
import { listAllMaps } from "./maps";
import {
  dropPendingSuggestion,
  loadCaptainProposal,
  syncCaptainProposal,
  teamWinProbability,
  type CaptainProposalView,
} from "./team-suggestion";
import { getCurrentLeague } from "./league";

/** Atraso que o jogador vê no botão (o silencioso não aparece). */
const visibleDelay = (p: Penalty | undefined) => (p && !p.silent ? p.delaySeconds : null);

export const DEFAULT_COMMUNITY_SLUG = "principal";

export interface ScheduleRow {
  id: string;
  recurrence_kind: "weekly" | "once";
  weekday: number | null;
  event_date: string | null;
  event_time: string;
  registration_opens_at: string;
  max_players: number;
  active: boolean;
  created_by: string | null;
  created_at: string;
  /** Liga da agenda (quando a leitura trouxe a coluna). */
  community_id?: string;
  /** Quantidade de mapas (migração 0076; sem ela, 4). */
  map_count?: number | null;
}

export interface Schedule {
  id: string;
  recurrence: MixRecurrence;
  eventTime: string;
  registrationOpensAt: string;
  maxPlayers: number;
  /** Mapas do mix: cada jogador vota nessa quantidade e entram os mais votados até ela. */
  mapCount: number;
  active: boolean;
  createdBy: string | null;
  createdAt: string;
  /** Liga da agenda, quando conhecida (evita perguntar ao banco de novo). */
  leagueId?: string;
}

export function toSchedule(row: ScheduleRow): Schedule {
  return {
    id: row.id,
    recurrence:
      row.recurrence_kind === "weekly"
        ? { kind: "weekly", weekday: row.weekday as Weekday }
        : { kind: "once", date: row.event_date! },
    eventTime: row.event_time.slice(0, 5),
    registrationOpensAt: row.registration_opens_at.slice(0, 5),
    maxPlayers: row.max_players,
    mapCount: mapCountOf(row),
    active: row.active,
    createdBy: row.created_by,
    createdAt: row.created_at,
    ...(row.community_id ? { leagueId: row.community_id } : {}),
  };
}

export interface Registration {
  id: string;
  userId: string;
  displayName: string;
  /** Foto do perfil Steam, se vinculado. */
  avatarUrl: string | null;
  createdAt: string;
  position: number;
  status: "classified" | "reserve";
  device: "mobile" | "desktop" | null;
  /** Já votou nos mapas. */
  mapVoted: boolean;
  /** Votos de capitão dados por este jogador. */
  captainVotesGiven: number;
  /** Votos de capitão recebidos (só contam votos de classificados). */
  captainVotesReceived: number;
  /** Punição ativa (mostrada com ícone na lista). */
  penalty: { reason: string; delaySeconds: number } | null;
  /** Suspenso por faltas: só entra como reserva. */
  reserveOnly: boolean;
}

/** Saída da lista (cancelou ou foi removido por um admin). */
export interface Departure {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  registeredAt: string | null;
  leftAt: string;
  /** Quem tirou o jogador; null quando ele mesmo saiu. */
  removedBy: string | null;
}

/** Quem votou num mapa (foto pequena embaixo do mapa). */
export interface Voter {
  userId: string;
  name: string;
  avatarUrl: string | null;
}

export interface TiebreakerRoundView {
  id: string;
  roundNumber: 1 | 2;
  status: "voting" | "completed" | "resolved_random";
  /** "captains": só os 2 capitães escolhem (discordância → escolha de quem perder o PPT). */
  mode: "players" | "captains";
  /** Capitães, se já escolheram e o que escolheram (só no modo capitães; a escolha só
   * aparece depois que o desempate fecha). */
  captains: { userId: string; name: string; voted: boolean; choice: string[] | null }[];
  /** Capitão que perdeu o pedra-papel-tesoura (vale a escolha dele na discordância). */
  pptLoser: string | null;
  candidates: { id: string; name: string; votes: number; voters: Voter[] }[];
  slots: number;
  votesCast: number;
  myVote: string[];
  winning: string[];
  random: string[];
}

export interface TiebreakerView {
  enabled: boolean;
  rounds: TiebreakerRoundView[];
  /** Mapas definidos para o mix (após a escolha dos times). */
  /** `votes`: votos na votação de mapas; `tiebreakVotes`: no desempate que o definiu (se houve). */
  finalMaps: {
    id: string;
    name: string;
    random: boolean;
    votes: number;
    tiebreakVotes: number | null;
    /** Quem votou nele (na votação de mapas). */
    voters: Voter[];
  }[];
  pending: boolean;
  /** Votação de mapas ainda aberta e os mapas mais votados em aberto: quantos classificados votaram. */
  waiting: { voted: number; total: number } | null;
  /** Apuração ao vivo (com a votação aberta): votos e quem votou em cada mapa. */
  tally: { id: string; name: string; votes: number; voters: Voter[]; locked: boolean }[];
}

export interface VoteSummary {
  maps: { id: string; name: string }[];
  /** Apuração dos mapas (só votos de classificados), do mais votado ao menos. */
  mapTally: { id: string; name: string; votes: number }[];
  captainTally: { userId: string; displayName: string; votes: number }[];
  /** Votos de capitão dados pelos classificados. */
  captainVotesCast: number;
  /** Classificados que já votaram nos capitães (meta: todos os classificados). */
  captainVoters: number;
  mine: { maps: string[]; captains: string[] };
}

export type PptChoice = "rock" | "paper" | "scissors";

export interface DraftView {
  status: "ppt" | "draft" | "completed";
  captainA: string;
  captainB: string;
  aReady: boolean;
  bReady: boolean;
  revealedA: PptChoice | null;
  revealedB: PptChoice | null;
  lastTieChoice: PptChoice | null;
  tieCount: number;
  winner: string | null;
  currentTurn: "a" | "b" | null;
  turnNumber: number;
  picksInTurn: number;
  /** Ordem de escolha (o capitão é o 1º). */
  teamA: string[];
  teamB: string[];
  /** Quando os times foram fechados (ISO; null sem a migração 0070 ou fora do "completed"). */
  completedAt: string | null;
}

export interface NextMix {
  schedule: Schedule;
  occurrence: Occurrence;
  organizer: string | null;
  registrations: Registration[];
  /** Quem saiu da lista desta ocorrência, na ordem das saídas. */
  departures: Departure[];
  votes: VoteSummary;
  draft: DraftView | null;
  tiebreaker: TiebreakerView;
  /** Atraso (s) da punição ativa de quem está vendo, se houver. */
  myPenaltyDelay: number | null;
  /** Faltas ativas de quem está vendo na liga do mix (2 = suspensão). */
  myStrikes: number;
  /** Atraso (s) de quem está vendo por não ser titular da liga (0 = abre na hora). */
  myStarterDelay: number;
  /** Regras de falta ligadas (Admin → Configurações → Punições). */
  strikeRules: { lateLeave: boolean; noShow: boolean };
  /** Suspensão em andamento de quem está vendo (só entra como reserva). */
  mySuspension: { mixes: number; served: number } | null;
  /** Partida finalizada desta ocorrência, se houver. */
  finalizedMatchId: string | null;
  /** Sugestão de times balanceados (seção 7), se ligada. */
  /** Chance do time A vencer, com os times completos. */
  draftProbA: number | null;
  /** Proposta de times para os capitães (regras, 7.1), com a função ligada e a seleção no PPT. */
  captainProposal: CaptainProposalView | null;
  /** Troca no time tirado aguardando (ou decidida pelos) capitães. */
  review: DraftReviewView | null;
}

export type NextMixResult = { status: "not_configured" } | { status: "none" } | { status: "ok"; mix: NextMix };

// Todas as colunas: inclui map_count quando a migração 0076 já rodou, sem falhar antes dela.
const SCHEDULE_COLUMNS = "*";

/**
 * Agendas ativas da liga do topo (sem ligas: todas). Com `leagueIds`, as dessas ligas
 * (ex.: link pessoal sem login: as ligas do jogador).
 */
export async function listSchedules(leagueIds?: string[]): Promise<Schedule[] | null> {
  const supabase = await readClient();
  if (!supabase) return null;
  const league = leagueIds ? null : await getCurrentLeague();
  // Liga do topo (sempre uma que a pessoa pode ver): as agendas dela vêm do cache compartilhado,
  // na mesma ordem (mais nova primeiro). Lida a cada recarga do painel em dia de mix.
  if (league) {
    const cached = await cachedScheduleRows();
    if (cached) return cached.filter((r) => r.community_id === league.id).map(toSchedule);
  }
  let query = supabase
    .from("mix_schedules")
    .select(SCHEDULE_COLUMNS)
    .eq("active", true)
    .order("created_at", { ascending: false });
  if (league) query = query.eq("community_id", league.id);
  if (leagueIds && !leagueIds.length) return [];
  if (leagueIds) query = query.in("community_id", leagueIds);
  const { data, error } = await query;
  if (error) throw new Error(`Falha ao carregar a agenda de mixes: ${error.message}`);
  return (data as ScheduleRow[]).map(toSchedule);
}

/**
 * Nomes para a lista do mix (atualizada a cada aviso em dia de mix): do cache de perfis;
 * só quem não está nele (ex.: conta criada há segundos) é buscado no banco.
 */
async function displayNames(ids: string[]) {
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const cached = await cachedProfiles();
  if (cached) {
    const byId = new Map(cached.map((p) => [p.id, p.display_name]));
    for (const id of ids) {
      const name = byId.get(id);
      if (name) out.set(id, name);
    }
  }
  const missing = ids.filter((id) => !out.has(id));
  if (!missing.length) return out;
  const supabase = await readClient();
  if (!supabase) return out;
  const { data } = await supabase.from("profiles").select("id, display_name").in("id", missing);
  for (const p of data ?? []) out.set(p.id as string, p.display_name as string);
  return out;
}

export async function listRegistrations(
  scheduleId: string,
  date: string,
  maxPlayers: number,
  viewerId: string | null = null,
): Promise<{ registrations: Registration[]; departures: Departure[]; votes: VoteSummary }> {
  const supabase = await readClient();
  const empty = {
    maps: [],
    mapTally: [],
    captainTally: [],
    captainVotesCast: 0,
    captainVoters: 0,
    mine: { maps: [], captains: [] },
  };
  if (!supabase) return { registrations: [], departures: [], votes: empty };
  const match = { schedule_id: scheduleId, event_date: date };

  const [regs, mapVotes, captainVotes, maps, cancels] = await Promise.all([
    supabase.from("mix_registrations").select("*").match(match).order("created_at"),
    supabase.from("map_votes").select("user_id, map_id").match(match),
    supabase.from("captain_votes").select("voter_id, candidate_id").match(match),
    listAllMaps().then((all) => ({ data: all.filter((m) => m.active).map((m) => ({ id: m.id, name: m.name })) })),
    supabase
      .from("mix_cancellations")
      .select("user_id, registered_at, cancelled_at, cancelled_by")
      .match(match)
      .order("cancelled_at"),
  ]);
  if (regs.error) throw new Error(`Falha ao carregar inscrições: ${regs.error.message}`);

  // Suspensos (só reserva) ficam depois de todos os outros.
  const rows = queueOrder(regs.data);
  const leftRows = cancels.data ?? []; // falha = sem o registro de saídas
  const classified = new Set(rows.slice(0, maxPlayers).map((r) => r.user_id as string));
  const people = [...new Set([...rows, ...leftRows].map((r) => r.user_id as string))];
  const [names, avatars] = await Promise.all([
    displayNames(
      [...new Set([...people, ...leftRows.map((c) => c.cancelled_by as string | null)])].filter(
        (id): id is string => !!id,
      ),
    ),
    profileAvatars(people),
  ]);
  const mapRows = (mapVotes.data ?? []).filter((v) => classified.has(v.user_id as string));
  const capRows = (captainVotes.data ?? []).filter(
    (v) => classified.has(v.voter_id as string) && classified.has(v.candidate_id as string),
  );
  const mapNames = new Map((maps.data ?? []).map((m) => [m.id as string, m.name as string]));

  const registrations = rows.map((r, i): Registration => {
    const uid = r.user_id as string;
    return {
      id: r.id as string,
      userId: uid,
      displayName: names.get(uid) ?? "Jogador",
      avatarUrl: avatars.get(uid)?.avatarUrl ?? null,
      createdAt: r.created_at as string,
      position: i + 1,
      status: i < maxPlayers ? "classified" : "reserve",
      device: (r.device as Registration["device"]) ?? null,
      mapVoted: mapRows.some((v) => v.user_id === uid),
      captainVotesGiven: capRows.filter((v) => v.voter_id === uid).length,
      captainVotesReceived: capRows.filter((v) => v.candidate_id === uid).length,
      penalty: null,
      reserveOnly: !!r.reserve_only,
    };
  });

  const departures = leftRows.map((c): Departure => {
    const uid = c.user_id as string;
    const by = c.cancelled_by as string | null;
    return {
      userId: uid,
      displayName: names.get(uid) ?? "Jogador",
      avatarUrl: avatars.get(uid)?.avatarUrl ?? null,
      registeredAt: (c.registered_at as string | null) ?? null,
      leftAt: c.cancelled_at as string,
      removedBy: by && by !== uid ? (names.get(by) ?? "Admin") : null,
    };
  });

  return {
    registrations,
    departures,
    votes: {
      maps: (maps.data ?? []).map((m) => ({ id: m.id as string, name: m.name as string })),
      mapTally: tally(mapRows.map((v) => v.map_id as string)).map(([id, votes]) => ({
        id,
        name: mapNames.get(id) ?? id,
        votes,
      })),
      captainTally: tally(capRows.map((v) => v.candidate_id as string)).map(([userId, votes]) => ({
        userId,
        displayName: names.get(userId) ?? "Jogador",
        votes,
      })),
      captainVotesCast: capRows.length,
      captainVoters: new Set(capRows.map((v) => v.voter_id as string)).size,
      mine: {
        maps: (mapVotes.data ?? []).filter((v) => v.user_id === viewerId).map((v) => v.map_id as string),
        // Só os candidatos que seguem classificados: quem saiu do mix some da escolha (e do 2/2),
        // senão o voto nele trava a troca (ele não aparece na lista para ser desmarcado).
        captains: (captainVotes.data ?? [])
          .filter((v) => v.voter_id === viewerId && classified.has(v.candidate_id as string))
          .map((v) => v.candidate_id as string),
      },
    },
  };
}

/** Datas de mix deletadas pelo admin ("agenda|data"). Falha aberta: sem a migração 0027, nada é pulado. */
async function cancelledOccurrences(): Promise<Set<string>> {
  // Leitura pública lida em toda página do mix: vem do cache compartilhado (o admin apaga ao cancelar).
  const cached = await cachedSkips();
  if (cached) return new Set(cached.map((c) => `${c.schedule_id}|${c.event_date}`));
  const supabase = await readClient();
  if (!supabase) return new Set();
  const { data, error } = await supabase.from("mix_skips").select("schedule_id, event_date");
  if (error) return new Set();
  return new Set((data ?? []).map((c) => `${c.schedule_id}|${c.event_date}`));
}

/**
 * Começa a seleção de equipes se a lista está fechada, os capitães estão decididos (todos
 * os classificados votaram, ou os votos que faltam não mudam os 2 capitães), os mapas
 * estão definidos (idem, ou o desempate terminou).
 * Devolve true se começou.
 */
export async function startDraftIfReady(scheduleId: string, date: string, classified: string[]) {
  const admin = createSupabaseAdminClient();
  if (!admin) return false;
  const occurrence = { schedule_id: scheduleId, event_date: date };
  const { data: votes, error } = await admin.from("captain_votes").select("voter_id, candidate_id").match(occurrence);
  if (error) return false;
  const list = (votes ?? []).map((x) => ({ voter: x.voter_id as string, candidate: x.candidate_id as string }));
  if (!allClassifiedVoted(classified, list) && !captainsDecided(classified, list)) return false;
  // Mapas antes do PICK: com todos votando e empate, abre o desempate e espera por ele.
  await detectTiebreaker(scheduleId, date);
  if (!(await mapsReady(scheduleId, date))) return false;
  const { error: startError } = await admin.rpc("draft_start", { p_schedule: scheduleId, p_date: date });
  if (startError) return false;
  // Proposta para os capitães: nasce antes do aviso (o aviso já fala da proposta).
  if ((await getFeatures()).captain_proposal) await syncCaptainProposal(scheduleId, date, admin);
  after(() =>
    import("./notify").then(async (m) => {
      await m.notifyCaptains(scheduleId, date);
      // Mapas empatados: o desempate é dos capitães (avisa os 2).
      await m.notifyTiebreaker(scheduleId, date);
    }),
  );
  return true;
}

/** Próximo mix (a ocorrência atual mais próxima entre as agendas ativas). */
export async function getNextMix(
  viewerId: string | null = null,
  now = new Date(),
  opts: { leagueIds?: string[] } = {},
): Promise<NextMixResult> {
  if (!isAuthConfigured()) return { status: "not_configured" };
  // Juntas (antes, uma esperava a outra).
  const [schedules, cancelled] = await Promise.all([listSchedules(opts.leagueIds), cancelledOccurrences()]);
  if (!schedules) return { status: "not_configured" };

  const upcoming = schedules
    .map((schedule) => ({
      schedule,
      occurrence: currentOccurrence(schedule, now, (date) => cancelled.has(`${schedule.id}|${date}`)),
    }))
    .filter((x): x is { schedule: Schedule; occurrence: Occurrence } => x.occurrence !== null)
    .sort((a, b) => a.occurrence.eventAt.getTime() - b.occurrence.eventAt.getTime());
  const next = upcoming[0];
  if (!next) return { status: "none" };

  const [{ registrations, departures, votes }, organizers, firstDraft, features] = await Promise.all([
    listRegistrations(next.schedule.id, next.occurrence.date, next.schedule.maxPlayers, viewerId),
    displayNames(next.schedule.createdBy ? [next.schedule.createdBy] : []),
    loadDraft(next.schedule.id, next.occurrence.date),
    getFeatures(),
  ]);

  const classified = registrations.filter((r) => r.status === "classified").map((r) => r.userId);
  // Sugestão de times para os 10 (removida): uma pendente que sobrou não pode travar a seleção.
  if (!firstDraft) await dropPendingSuggestion(next.schedule.id, next.occurrence.date);
  // Proposta para os capitães: refaz se a dupla ou a lista mudou antes do PPT; sem seleção, limpa.
  const { id: scheduleId } = next.schedule;
  const { date } = next.occurrence;
  if (
    features.captain_proposal &&
    (!firstDraft || firstDraft.status === "ppt") &&
    (await syncCaptainProposal(scheduleId, date))
  ) {
    after(() => import("./notify").then((m) => m.notifyCaptains(scheduleId, date)));
  }
  // Lista fechada e todos os classificados já votaram (ou capitães garantidos), mas a
  // seleção não começou (ex.: um reserva subiu depois dos votos): começa agora.
  const draft =
    !firstDraft &&
    classified.length >= next.schedule.maxPlayers &&
    (await startDraftIfReady(next.schedule.id, next.occurrence.date, classified))
      ? await loadDraft(next.schedule.id, next.occurrence.date)
      : firstDraft;
  const ids = [...new Set([...registrations.map((r) => r.userId), ...(viewerId ? [viewerId] : [])])];
  const reviewClient = await readClient();
  const [penalties, tiebreaker, finalizedMatchId, draftProbA, review, discipline, captainProposal] = await Promise.all([
    activePenalties(ids),
    loadTiebreaker(
      next.schedule.id,
      next.occurrence.date,
      votes,
      draft,
      features.map_tiebreaker,
      viewerId,
      {
        voted: registrations.filter((r) => r.status === "classified" && r.mapVoted).length,
        total: classified.length,
        max: next.schedule.maxPlayers,
      },
      new Map(
        registrations
          .filter((r) => r.status === "classified")
          .map((r) => [r.userId, { name: r.displayName, avatarUrl: r.avatarUrl }]),
      ),
      next.schedule.mapCount,
    ),
    loadFinalizedMatch(next.schedule.id, next.occurrence.date),
    draft?.status === "completed" ? teamWinProbability(draft.teamA, draft.teamB, next.schedule.id) : null,
    draft?.status === "completed" && reviewClient
      ? loadReview(reviewClient, next.schedule.id, next.occurrence.date)
      : null,
    viewerDiscipline(viewerId, next.schedule.id, next.schedule.leagueId),
    // Depois da proposta também (escolha e times fechados): diz se os times vieram dela ou do PPT,
    // e mostra quem recusou e os times sugeridos.
    (features.captain_proposal && draft?.status === "ppt") || draft?.status === "draft" || draft?.status === "completed"
      ? loadCaptainProposal(next.schedule.id, next.occurrence.date, draft.captainA, draft.captainB)
      : null,
  ]);
  for (const r of registrations) {
    const p = penalties.get(r.userId);
    // Silenciosa: ninguém vê (nem o próprio jogador); só o servidor segura a inscrição.
    r.penalty = p && !p.silent ? { reason: p.reason, delaySeconds: p.delaySeconds } : null;
  }
  return {
    status: "ok",
    mix: {
      ...next,
      organizer: next.schedule.createdBy ? (organizers.get(next.schedule.createdBy) ?? null) : null,
      registrations,
      departures,
      votes,
      draft,
      tiebreaker,
      myPenaltyDelay: viewerId ? visibleDelay(penalties.get(viewerId)) : null,
      myStrikes: discipline.points,
      myStarterDelay: discipline.starterDelay,
      strikeRules: { lateLeave: features.strike_late_leave, noShow: features.strike_no_show },
      mySuspension: discipline.suspension,
      finalizedMatchId,
      draftProbA,
      captainProposal,
      review,
    },
  };
}

export async function loadDraft(scheduleId: string, date: string): Promise<DraftView | null> {
  const supabase = await readClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("mix_draft_state")
    .select("*")
    .match({ schedule_id: scheduleId, event_date: date })
    .maybeSingle();
  if (!data) return null;
  return {
    status: data.status,
    captainA: data.captain_a,
    captainB: data.captain_b,
    aReady: data.a_ready,
    bReady: data.b_ready,
    revealedA: data.revealed_a,
    revealedB: data.revealed_b,
    lastTieChoice: data.last_tie_choice,
    tieCount: data.tie_count,
    winner: data.winner,
    currentTurn: data.current_turn,
    turnNumber: data.turn_number,
    picksInTurn: data.picks_in_turn,
    teamA: data.team_a ?? [],
    teamB: data.team_b ?? [],
    completedAt: data.completed_at ?? null,
  };
}

export async function loadTiebreaker(
  scheduleId: string,
  date: string,
  votes: VoteSummary,
  draft: DraftView | null,
  enabled: boolean,
  viewerId: string | null,
  /** Classificados que já votaram nos mapas / total (sem isso, conta como todos votaram). */
  mapVoters?: { voted: number; total: number; max?: number },
  /** Classificados (nome e foto) para mostrar quem votou em cada mapa. */
  people?: Map<string, { name: string; avatarUrl: string | null }>,
  /** Mapas do mix (agenda); sem ela, 4. */
  mapCount: number = MAPS_IN_ROTATION,
): Promise<TiebreakerView> {
  const names = new Map(votes.maps.map((m) => [m.id, m.name]));
  const empty: TiebreakerView = { enabled, rounds: [], finalMaps: [], pending: false, waiting: null, tally: [] };
  const supabase = await readClient();
  // Mapas se definem antes do PICK: o quadro aparece com a lista fechada (ou com os times prontos).
  // Com o PICK começado (ou os times prontos), os mapas já estão fechados: uma saída depois
  // disso (lista com 9/10) não pode esconder o quadro nem reabrir a espera por votos.
  const locked = draft?.status === "draft" || draft?.status === "completed";
  const full =
    locked || (mapVoters ? mapVoters.total >= (mapVoters.max ?? mapVoters.total) : draft?.status === "completed");
  if (!supabase || !full) return empty;

  const { data: rounds } = await supabase
    .from("map_tiebreaker_rounds")
    .select("*")
    .match({ schedule_id: scheduleId, event_date: date })
    .order("round_number");
  const rows = (rounds ?? []) as RoundRow[];
  const { data: rvotes } = rows.length
    ? await supabase
        .from("map_tiebreaker_votes")
        .select("round_id, user_id, maps")
        .in(
          "round_id",
          rows.map((r) => r.id),
        )
    : { data: [] };

  // Votos de mapas de cada classificado (para as fotos embaixo de cada mapa).
  const { data: allBallots } = await supabase
    .from("map_votes")
    .select("user_id, map_id, created_at")
    .match({ schedule_id: scheduleId, event_date: date });
  // Só os votos que contam (classificados); sem a lista (finalização), todos.
  const ballots = (allBallots ?? []).filter((b) => !people || people.has(b.user_id as string));
  /**
   * Ordem dos mapas (Mapa 1, 2, 3, 4): mais votos primeiro; empate em votos, vem antes o
   * que chegou primeiro àquele número de votos (o horário do último voto que recebeu).
   */
  const reachedAt = (id: string) =>
    ballots
      .filter((b) => b.map_id === id)
      .map((b) => new Date(b.created_at as string).getTime())
      .reduce((max, t) => Math.max(max, t), 0);
  const votersOf = (rows: { user_id: unknown }[]): Voter[] =>
    rows.flatMap((v) => {
      const p = people?.get(v.user_id as string);
      return p ? [{ userId: v.user_id as string, name: p.name, avatarUrl: p.avatarUrl }] : [];
    });
  const counts = new Map(votes.mapTally.map((m) => [m.id, m.votes]));
  const main = votes.maps.map((m) => ({ id: m.id, votes: counts.get(m.id) ?? 0 }));
  const remaining = mapVoters && !locked ? Math.max(0, mapVoters.total - mapVoters.voted) : 0;
  const result = finalMaps(main, rows, enabled, remaining, mapCount);

  const view: TiebreakerView = {
    enabled,
    pending: result.pending,
    waiting: result.waiting && mapVoters ? { voted: mapVoters.voted, total: mapVoters.total } : null,
    tally: result.waiting
      ? [...main]
          .sort((x, y) => y.votes - x.votes || reachedAt(x.id) - reachedAt(y.id))
          .filter((m) => m.votes > 0)
          .map((m) => ({
            id: m.id,
            name: names.get(m.id) ?? m.id,
            votes: m.votes,
            voters: votersOf(ballots.filter((b) => b.map_id === m.id)),
            locked: result.maps.includes(m.id),
          }))
      : [],
    finalMaps: [...result.maps]
      .sort((x, y) => (counts.get(y) ?? 0) - (counts.get(x) ?? 0) || reachedAt(x) - reachedAt(y))
      .map((id) => ({
        id,
        name: names.get(id) ?? id,
        random: result.random.includes(id),
        votes: counts.get(id) ?? 0,
        tiebreakVotes: null,
        voters: votersOf(ballots.filter((b) => b.map_id === id)),
      })),
    rounds: rows.map((r) => {
      const mine = (rvotes ?? []).filter((v) => v.round_id === r.id);
      const captainsMode = r.mode === "captains";
      const captainIds = captainsMode && draft ? [draft.captainA, draft.captainB] : [];
      const hidden = captainsMode && r.status === "voting";
      return {
        id: r.id,
        roundNumber: r.round_number,
        status: r.status,
        mode: captainsMode ? ("captains" as const) : ("players" as const),
        captains: captainIds.map((id) => ({
          userId: id,
          name: people?.get(id)?.name ?? "Capitão",
          voted: mine.some((v) => v.user_id === id),
          choice: hidden ? null : ((mine.find((v) => v.user_id === id)?.maps as string[] | undefined) ?? null),
        })),
        pptLoser:
          captainsMode && draft?.winner && draft.status !== "ppt"
            ? draft.winner === draft.captainA
              ? draft.captainB
              : draft.captainA
            : null,
        slots: r.slots,
        votesCast: mine.length,
        myVote: (mine.find((v) => v.user_id === viewerId)?.maps as string[] | undefined) ?? [],
        winning: r.winning_maps,
        random: r.random_maps,
        candidates: r.candidate_maps.map((id) => ({
          id,
          name: names.get(id) ?? id,
          // Entre os capitães, a escolha de um só aparece depois que os dois escolheram.
          votes: hidden ? 0 : mine.filter((v) => (v.maps as string[]).includes(id)).length,
          voters: hidden ? [] : votersOf(mine.filter((v) => (v.maps as string[]).includes(id))),
        })),
      };
    }),
  };
  // Mapa que entrou pelo desempate: os votos do round que o definiu.
  for (const m of view.finalMaps) {
    const round = view.rounds.find((r) => r.winning.includes(m.id) || r.random.includes(m.id));
    if (round) m.tiebreakVotes = round.candidates.find((c) => c.id === m.id)?.votes ?? 0;
  }
  return view;
}

async function loadFinalizedMatch(scheduleId: string, date: string) {
  const supabase = await readClient();
  if (!supabase) return null;
  const { data } = await supabase
    .from("mix_matches")
    .select("id")
    .match({ schedule_id: scheduleId, event_date: date })
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/** Ocorrências com inscritos ainda não finalizadas, da liga do topo (mais recentes primeiro). */
export async function listPendingFinalization(limit = 6) {
  const supabase = await readClient();
  if (!supabase) return [];
  const league = await getCurrentLeague();
  const [{ data: regs }, { data: matches }, { data: schedules }] = await Promise.all([
    supabase
      .from("mix_registrations")
      .select("schedule_id, event_date")
      .order("event_date", { ascending: false })
      .limit(500),
    supabase.from("mix_matches").select("schedule_id, event_date"),
    league
      ? supabase.from("mix_schedules").select(SCHEDULE_COLUMNS).eq("community_id", league.id)
      : supabase.from("mix_schedules").select(SCHEDULE_COLUMNS),
  ]);
  // Finalizados e descartados ("Deletar mix") não aparecem.
  const done = new Set([
    ...(matches ?? []).map((m) => `${m.schedule_id}|${m.event_date}`),
    ...(await cancelledOccurrences()),
  ]);
  const byId = new Map(((schedules ?? []) as ScheduleRow[]).map((r) => [r.id, toSchedule(r)]));
  const seen = new Map<string, { scheduleId: string; date: string; players: number; eventTime: string }>();
  for (const r of regs ?? []) {
    const key = `${r.schedule_id}|${r.event_date}`;
    if (done.has(key) || !byId.has(r.schedule_id as string)) continue;
    const entry = seen.get(key);
    if (entry) entry.players += 1;
    else
      seen.set(key, {
        scheduleId: r.schedule_id as string,
        date: r.event_date as string,
        players: 1,
        eventTime: byId.get(r.schedule_id as string)?.eventTime ?? "",
      });
  }
  return [...seen.values()].slice(0, limit);
}

/** Dados de uma ocorrência específica (para a finalização). */
export async function getOccurrenceForFinalization(scheduleId: string, date: string) {
  const supabase = await readClient();
  if (!supabase) return null;
  const { data } = await supabase.from("mix_schedules").select(SCHEDULE_COLUMNS).eq("id", scheduleId).maybeSingle();
  if (!data) return null;
  const schedule = toSchedule(data as ScheduleRow);
  const [{ registrations, votes }, draft, features, finalizedMatchId] = await Promise.all([
    listRegistrations(scheduleId, date, schedule.maxPlayers),
    loadDraft(scheduleId, date),
    getFeatures(),
    loadFinalizedMatch(scheduleId, date),
  ]);
  const tiebreaker = await loadTiebreaker(
    scheduleId,
    date,
    votes,
    draft,
    features.map_tiebreaker,
    null,
    undefined,
    undefined,
    schedule.mapCount,
  );
  return { schedule, registrations, votes, draft, tiebreaker, finalizedMatchId };
}

export interface UpcomingOccurrence {
  scheduleId: string;
  date: string;
  eventAt: Date;
  opensAt: Date;
  eventTime: string;
  recurrence: string;
  maxPlayers: number;
  players: number;
}

/** Próxima data de cada agenda ativa (sem as deletadas), da mais próxima para a mais distante. */
export async function listUpcomingOccurrences(now = new Date()): Promise<UpcomingOccurrence[]> {
  if (!isAuthConfigured()) return [];
  const [schedules, cancelled] = await Promise.all([listSchedules(), cancelledOccurrences()]);
  if (!schedules?.length) return [];
  const list = schedules
    .map((schedule) => ({
      schedule,
      occurrence: currentOccurrence(schedule, now, (date) => cancelled.has(`${schedule.id}|${date}`)),
    }))
    .filter((x): x is { schedule: Schedule; occurrence: Occurrence } => x.occurrence !== null);
  if (!list.length) return [];

  const supabase = await readClient();
  const { data: regs } = await supabase!
    .from("mix_registrations")
    .select("schedule_id, event_date")
    .in(
      "schedule_id",
      list.map((x) => x.schedule.id),
    )
    .in("event_date", [...new Set(list.map((x) => x.occurrence.date))]);
  const count = new Map<string, number>();
  for (const r of regs ?? []) {
    const key = `${r.schedule_id}|${r.event_date}`;
    count.set(key, (count.get(key) ?? 0) + 1);
  }
  return list
    .map(({ schedule, occurrence }) => ({
      scheduleId: schedule.id,
      date: occurrence.date,
      eventAt: occurrence.eventAt,
      opensAt: occurrence.opensAt,
      eventTime: schedule.eventTime,
      recurrence: describeRecurrence(schedule.recurrence),
      maxPlayers: schedule.maxPlayers,
      players: count.get(`${schedule.id}|${occurrence.date}`) ?? 0,
    }))
    .sort((a, b) => a.eventAt.getTime() - b.eventAt.getTime());
}

/** Jogadores cadastrados fora da lista (para o super admin incluir). */
export async function playersOutsideList(registered: string[], scheduleId: string) {
  const supabase = await readClient();
  if (!supabase) return [];
  const { data } = await supabase.from("profiles").select("id, display_name").order("display_name");
  const out = new Set(registered);
  // Só membros ativos da liga do mix (quem não é da liga não pode entrar na lista).
  const members = await leagueMemberIdsOfSchedule(scheduleId);
  const rows = (data ?? []).filter((p) => !out.has(p.id as string) && (!members || members.has(p.id as string)));
  const avatars = await profileAvatars(rows.map((p) => p.id as string));
  return rows.map((p) => ({
    id: p.id as string,
    name: p.display_name as string,
    avatarUrl: avatars.get(p.id as string)?.avatarUrl ?? null,
  }));
}

/** Membros ativos da liga de uma agenda; null sem ligas (todos podem entrar). */
async function leagueMemberIdsOfSchedule(scheduleId: string): Promise<Set<string> | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  const { data: sched } = await admin.from("mix_schedules").select("community_id").eq("id", scheduleId).maybeSingle();
  const leagueId = sched?.community_id as string | null | undefined;
  if (!leagueId) return null;
  const { data, error } = await admin
    .from("league_members")
    .select("user_id")
    .eq("league_id", leagueId)
    .eq("active", true);
  if (error) return null;
  return new Set((data ?? []).map((m) => m.user_id as string));
}

/**
 * O mesmo `getNextMix(viewerId)`, uma vez por requisição: o dashboard dispara a busca
 * no início (em paralelo com o resto da página) e o painel do mix reaproveita o resultado.
 */
export const getNextMixForRequest = cache((viewerId: string | null) => getNextMix(viewerId));

/** Começa a buscar o próximo mix sem esperar (o erro, se houver, aparece no painel). */
export function preloadNextMix(viewerId: string | null) {
  getNextMixForRequest(viewerId).catch(() => {});
}
