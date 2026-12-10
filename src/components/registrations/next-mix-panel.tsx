import {
  AlertTriangle,
  Map as MapGlyph,
  CalendarClock,
  Check,
  Crown,
  Flag,
  LogOut,
  Monitor,
  Plus,
  Smartphone,
  UserX,
} from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { CAPTAINS, CAPTAIN_VOTES_PER_PLAYER, MAPS_IN_ROTATION } from "@/lib/mix-rules";
import { registrationWindow } from "@/lib/mix-schedule";
import { cn } from "@/lib/utils";
import { getPermissions } from "@/services/auth";
import { getCurrentLeague } from "@/services/league";
import { getDataSource } from "@/services";
import { LevelBadge } from "../players/level-badge";
import { AdminActions, NotifyButton } from "./mix-day";
import { getNextMixForRequest, playersOutsideList, type Registration } from "@/services/mix-events";
import { getPickInfo } from "@/services/pick-info";
import { loadBolao } from "@/services/bolao";
import { BolaoPanel } from "../bolao/bolao-panel";
import { Avatar } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { JoinButton } from "./join-button";
import { LiveRefresh } from "./live-refresh";
import { livePhase } from "@/lib/live-phase";
import { DraftPanel } from "./draft-panel";
import { SuggestionPanel } from "./suggestion-panel";
import {
  AddPlayerButton,
  RemoveButton,
  ResetButton,
  SetCaptainsButton,
  StartDraftButton,
} from "./registration-controls";
import { VoteDialog } from "./vote-dialog";
import { ShareMixButton } from "./share-mix";
import { TiebreakerPanel } from "./tiebreaker-panel";
import { MapIcon } from "@/components/maps/map-icon";
import type { MapId } from "@/types/domain";

const TZ = "America/Sao_Paulo";
const dayMonth = (d: Date) => d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: TZ });
const hourMin = (d: Date) => d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
const weekday = (d: Date) => {
  const w = d.toLocaleDateString("pt-BR", { weekday: "long", timeZone: TZ });
  return w.charAt(0).toUpperCase() + w.slice(1);
};
const fullTime = (iso: string) =>
  new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: TZ,
  });

const isSameDay = (a: Date, b: Date) => dayMonth(a) === dayMonth(b);
/** Hora da inscrição com segundos (a data só se não for hoje). */
const inscriptionTime = (iso: string) => {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: TZ });
  return isSameDay(d, new Date()) ? time : `${dayMonth(d)} ${time}`;
};

/** As 4 etapas do dia do mix; a atual em destaque. */
function MixSteps({
  steps,
}: {
  steps: { label: string; at?: string; detail: string; doneDetail?: string; done: boolean; now: boolean }[];
}) {
  return (
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Etapas do mix">
      {steps.map((st, i) => {
        // A linha que liga esta etapa à anterior fica verde quando a anterior já foi concluída.
        const prevDone = i > 0 && steps[i - 1]!.done;
        return (
          <li
            key={st.label}
            aria-current={st.now ? "step" : undefined}
            className={cn(
              "relative rounded-lg border px-3 py-2",
              st.done ? "border-win/40 bg-win/8" : st.now ? "border-brand/60 bg-brand/8" : "border-border bg-bg/40",
            )}
          >
            {i > 0 && (
              <span
                aria-hidden
                className={cn(
                  "absolute top-1/2 -left-2 h-0.5 w-2 -translate-y-1/2",
                  // No celular (2 por linha), a 3ª etapa começa outra linha: sem ligação.
                  i === 2 && "hidden sm:block",
                  prevDone ? "bg-win/60" : "bg-border",
                )}
              />
            )}
            <div
              className={cn(
                "flex items-center gap-1 font-display text-[11px] font-bold tracking-wide tabular",
                st.done ? "text-win" : "text-brand",
              )}
            >
              {st.done ? <Check className="size-3.5" aria-label="Concluída" /> : i + 1}
              {st.at ? <span>· {st.at}</span> : null}
            </div>
            <div className="text-sm font-semibold">{st.label}</div>
            <div className={cn("text-xs", st.done ? "text-win/90" : "text-muted")}>
              {st.done ? (st.doneDetail ?? "Concluída") : st.detail}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Uma linha da lista: posição, nick, horário, votos, nível e ELO (admin: aparelho e remover). */
function RegistrationRow({
  r,
  elo,
  me,
  admin,
  noShow,
}: {
  r: Registration;
  elo: number | null;
  me: boolean;
  admin: boolean;
  noShow: Parameters<typeof RemoveButton>[0]["noShow"];
}) {
  const classified = r.status === "classified";
  const captainVoted = r.captainVotesGiven > 0;
  return (
    <li
      className={cn(
        "grid grid-cols-[1.25rem_1.75rem_minmax(0,1fr)_auto_auto] items-center gap-x-2.5 border-b border-border/40 px-4 py-2 last:border-b-0 sm:gap-x-3",
        me && "bg-brand/5 shadow-[inset_3px_0_0] shadow-brand",
      )}
    >
      <span className="text-right font-display text-xs font-bold text-muted tabular">{r.position}</span>
      <Avatar name={r.displayName} src={r.avatarUrl} size="sm" />
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <span className={cn("truncate font-medium", !classified && "text-muted")}>{r.displayName}</span>
          {me && (
            <span className="shrink-0 rounded border border-brand/40 px-1 text-[9px] font-bold text-brand">VOCÊ</span>
          )}
          {r.penalty && (
            <span
              className="inline-flex animate-pulse items-center text-loss"
              title={`Punição: ${r.penalty.reason} (atraso de ${r.penalty.delaySeconds}s)`}
            >
              <AlertTriangle className="size-3.5" aria-label={`Punição: ${r.penalty.reason}`} />
            </span>
          )}
          {r.reserveOnly && (
            <Badge variant="loss" title="Suspenso por faltas: entra só como reserva, atrás de todos">
              Suspenso
            </Badge>
          )}
        </div>
        <div className="flex items-center gap-1.5 text-[11px] text-subtle tabular">
          {inscriptionTime(r.createdAt)}
          {admin &&
            (r.device === "mobile" ? (
              <Smartphone className="size-3" aria-label="Celular" />
            ) : r.device === "desktop" ? (
              <Monitor className="size-3" aria-label="Computador" />
            ) : null)}
        </div>
      </div>
      <span className="flex items-center gap-1" aria-label="Votos">
        {classified && (
          <>
            <VoteDot on={r.mapVoted} label={r.mapVoted ? "Votou nos mapas" : "Ainda não votou nos mapas"}>
              <MapGlyph className="size-3" />
            </VoteDot>
            <VoteDot
              on={captainVoted}
              label={`Votos de capitão: ${r.captainVotesGiven}/${CAPTAIN_VOTES_PER_PLAYER}${r.captainVotesReceived ? ` · recebeu ${r.captainVotesReceived}` : ""}`}
            >
              <Crown className="size-3" />
            </VoteDot>
          </>
        )}
      </span>
      <span className="flex items-center justify-end gap-1.5">
        {elo != null && (
          <>
            <LevelBadge elo={elo} />
            <span className="w-11 text-right text-sm font-semibold tabular">{elo.toLocaleString("pt-BR")}</span>
          </>
        )}
        {admin && <RemoveButton registrationId={r.id} name={r.displayName} noShow={noShow} />}
      </span>
    </li>
  );
}

function VoteDot({ on, label, children }: { on: boolean; label: string; children: React.ReactNode }) {
  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "grid size-6 place-items-center rounded-md border",
        on ? "border-win/40 bg-win/10 text-win" : "border-border text-subtle opacity-40 grayscale",
      )}
    >
      {children}
    </span>
  );
}

/** Mais votados: empate destacado e quantos ainda faltam votar. */
function VoteSummaryBlock({
  title,
  voted,
  total,
  items,
}: {
  title: string;
  voted: number;
  total: number;
  items: { key: string; label: string; votes: number; icon: React.ReactNode }[];
}) {
  const counts = new Map<number, number>();
  for (const it of items) counts.set(it.votes, (counts.get(it.votes) ?? 0) + 1);
  const tied = items.filter((it) => it.votes > 0 && (counts.get(it.votes) ?? 0) > 1);
  const top = items[0]?.votes ?? 0;
  const topTie = tied.filter((it) => it.votes === top);
  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-semibold tracking-wider text-brand uppercase">{title}</span>
        {total > 0 && (
          <span className="text-[11px] text-subtle tabular">
            {voted} de {total} votaram{voted < total ? ` · faltam ${total - voted}` : ""}
          </span>
        )}
      </div>
      {items.length ? (
        <>
          <div className="flex flex-wrap gap-1.5">
            {items.map((it) => (
              <Badge
                key={it.key}
                variant="brand"
                className={cn(
                  "gap-1",
                  tied.includes(it) && "border-team-b/50 bg-team-b/10 text-team-b",
                  it.votes < top && !tied.includes(it) && "border-border bg-transparent text-muted",
                )}
              >
                {it.icon}
                {it.label} · {it.votes}
              </Badge>
            ))}
          </div>
          {topTie.length > 1 && (
            <p className="mt-1.5 text-[11px] text-team-b">
              ⚖ Empate em {top} {top === 1 ? "voto" : "votos"} entre{" "}
              {topTie
                .map((t) => t.label)
                .join(", ")
                .replace(/, ([^,]*)$/, " e $1")}
            </p>
          )}
        </>
      ) : (
        <span className="text-subtle">Sem votos ainda</span>
      )}
    </div>
  );
}

async function siteUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : "https://meumix.app.br";
}

/** "21h" ou "21h30". */
const hourShort = (d: Date) => {
  const [h, m] = hourMin(d).split(":");
  return m === "00" ? `${h}h` : `${h}h${m}`;
};

/**
 * Texto do convite no formato do WhatsApp (*negrito*): o link de jogar (/confirmar, que
 * já inscreve) e, bem separado, o de só acompanhar (/dashboard, que não inscreve).
 */
function inviteMessage(opts: {
  eventAt: Date;
  opensAt: Date;
  classified: string[];
  reserves: string[];
  maxPlayers: number;
  site: string;
}) {
  const left = opts.maxPlayers - opts.classified.length;
  const lines = [
    `🎮 *MIX MEUMIX — ${weekday(opts.eventAt).toUpperCase()}, ${dayMonth(opts.eventAt)} ÀS ${hourShort(opts.eventAt).toUpperCase()}*`,
    `⏰ Inscrições abrem às ${hourShort(opts.opensAt)} (${dayMonth(opts.opensAt)})`,
    "",
    `👥 ${opts.classified.length}/${opts.maxPlayers} jogadores confirmados`,
    left > 0
      ? `🔥 ${left} vaga${left > 1 ? "s" : ""} disponíve${left > 1 ? "is" : "l"}!`
      : "🔥 Lista completa! Entre como reserva",
  ];
  if (opts.classified.length) {
    lines.push("", "📋 *Jogadores:*", ...opts.classified.map((n, i) => `${i + 1}. ${n}`));
  }
  if (opts.reserves.length) {
    lines.push("", "🪑 *Reservas:*", ...opts.reserves.map((n, i) => `${i + 1}. ${n}`));
  }
  lines.push(
    "",
    "━━━━━━━━━━",
    "",
    "🎯 *VAI JOGAR?*",
    left > 0 ? "Garanta sua vaga na partida:" : "Entre na lista de reserva:",
    `👉 ${opts.site}/confirmar`,
    "",
    "━━━━━━━━━━",
    "",
    "🧱 *VAI FICAR NO ALAMBRADO?*",
    "Só quer acompanhar a resenha? Veja lista, times, bolão e resultados ao vivo.",
    "⚠️ Este link *não* confirma vaga no mix:",
    `👉 ${opts.site}/dashboard`,
  );
  return lines.join("\n");
}

/** Próximo mix com inscrições reais. Só usuários cadastrados podem participar. */
export async function NextMixPanel() {
  const { session, canManageMixes } = await getPermissions();
  let result: Awaited<ReturnType<typeof getNextMixForRequest>>;
  try {
    result = await getNextMixForRequest(session?.id ?? null);
  } catch (e) {
    console.error("[NextMixPanel]", e);
    return (
      <Card className="mb-4">
        <EmptyState
          icon={AlertTriangle}
          title="Não foi possível carregar o mix"
          description="Tente recarregar a página em instantes."
          className="py-8"
        />
      </Card>
    );
  }
  if (result.status === "not_configured") return null;

  if (result.status === "none") {
    return (
      <Card className="mb-4">
        <EmptyState
          icon={CalendarClock}
          title="Nenhum mix agendado"
          description={canManageMixes ? "Crie um mix no painel de administração." : "O próximo mix aparecerá aqui."}
          className="py-8"
        />
      </Card>
    );
  }

  const { schedule, occurrence, organizer, registrations, departures, votes, draft } = result.mix;
  const nameOf = (id: string) => registrations.find((r) => r.userId === id)?.displayName ?? "Jogador";
  const now = new Date();
  const regWindow = registrationWindow(occurrence, now);
  const isToday = dayMonth(occurrence.eventAt) === dayMonth(now);
  // ELO de cada inscrito na liga do topo (a do mix); falha = sem o ELO na lista.
  const elos = await getDataSource()
    .getElos()
    .catch(() => new Map<string, number>());
  const league = await getCurrentLeague();
  const mine = session ? registrations.find((r) => r.userId === session.id) : undefined;
  const classifiedList = registrations.filter((r) => r.status === "classified");
  const classified = classifiedList.length;
  const full = classified >= schedule.maxPlayers;
  const message = inviteMessage({
    eventAt: occurrence.eventAt,
    opensAt: occurrence.opensAt,
    classified: classifiedList.map((r) => r.displayName),
    reserves: registrations.filter((r) => r.status === "reserve").map((r) => r.displayName),
    maxPlayers: schedule.maxPlayers,
    site: await siteUrl(),
  });
  // PICK e times montados: insígnias e resumo dos jogadores, de uma vez (falha = sem os extras).
  const pickInfo =
    draft || result.mix.suggestion?.status === "pending"
      ? await getPickInfo(classifiedList.map((r) => r.userId)).catch((e) => {
          console.error("[pick] resumo dos jogadores:", e);
          return {};
        })
      : {};
  // Bolão: abre com os times definidos e fecha no horário do mix (falha = sem bolão).
  const bolao =
    draft?.status === "completed"
      ? await loadBolao({
          scheduleId: schedule.id,
          date: occurrence.date,
          closesAt: occurrence.eventAt,
          captains: [draft.captainA, draft.captainB],
          teams: [draft.teamA, draft.teamB],
          finalizedMatchId: result.mix.finalizedMatchId,
          viewerId: session?.id ?? null,
          now,
        }).catch((e) => {
          console.error("[bolao]", e);
          return null;
        })
      : null;
  // Super admin: jogadores que ainda podem ser incluídos (falha = sem o botão).
  const addable =
    session?.isSuperAdmin && !result.mix.finalizedMatchId
      ? await playersOutsideList(registrations.map((r) => r.userId)).catch(() => null)
      : null;
  const topMaps = votes.mapTally.slice(0, MAPS_IN_ROTATION);
  const topCaptains = votes.captainTally.slice(0, CAPTAINS);

  return (
    <section aria-label="Próximo mix" className="mb-4 space-y-4">
      <LiveRefresh
        scheduleId={schedule.id}
        phase={livePhase({
          window: regWindow,
          draftStatus: draft?.status ?? null,
          tiebreakVoting: result.mix.tiebreaker.rounds.some((r) => r.status === "voting"),
          finalized: !!result.mix.finalizedMatchId,
        })}
        opensAt={regWindow === "not_open" ? occurrence.opensAt.getTime() : null}
        openingAt={occurrence.opensAt.getTime()}
      />
      <Card>
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="text-[11px] font-bold tracking-[0.12em] text-brand uppercase">
                {isToday ? "Hoje tem mix" : "Próximo mix"}
                {league && !league.none ? ` · ${league.name}` : ""}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2">
                <h2 className="font-display text-2xl font-bold tracking-tight">
                  {weekday(occurrence.eventAt)}, {dayMonth(occurrence.eventAt)} às {hourMin(occurrence.eventAt)}
                </h2>
                {regWindow === "open" && <Badge variant="win">Inscrições abertas</Badge>}
                {regWindow === "closed" && <Badge variant="brand">Mix em andamento</Badge>}
              </div>
              <p className="mt-1 text-sm text-muted">
                {organizer && (
                  <>
                    Organizado por <span className="text-fg">{organizer}</span> ·{" "}
                  </>
                )}
                Inscrições: abrem{" "}
                <span className="text-fg tabular">
                  {isSameDay(occurrence.opensAt, occurrence.eventAt) ? "" : `${dayMonth(occurrence.opensAt)} `}às{" "}
                  {hourMin(occurrence.opensAt)}
                </span>{" "}
                · <span className="text-fg">{schedule.maxPlayers} vagas</span> por ordem de chegada, depois reservas
              </p>
              {mine && (
                <p className="mt-2 text-sm">
                  Você está inscrito na posição <span className="font-semibold text-brand">#{mine.position}</span> —{" "}
                  {mine.status === "classified" ? "classificado" : "suplente"}.
                </p>
              )}
            </div>
            <div className="-ml-2 flex shrink-0 flex-wrap items-center gap-1 sm:ml-0 sm:justify-end">
              {mine?.status === "classified" && (
                <VoteDialog
                  scheduleId={schedule.id}
                  date={occurrence.date}
                  maps={votes.maps}
                  candidates={classifiedList
                    .filter((r) => r.userId !== session?.id)
                    .map((r) => ({ userId: r.userId, displayName: r.displayName, avatarUrl: r.avatarUrl }))}
                  myMaps={votes.mine.maps}
                  myCaptains={votes.mine.captains}
                  captainsLocked={!!draft}
                  mandatory={full}
                  mapsClosed={result.mix.tiebreaker.rounds.length > 0}
                  leave={
                    regWindow === "closed"
                      ? null
                      : {
                          classified: true,
                          strikes: result.mix.myStrikes,
                          eventAt: occurrence.eventAt.getTime(),
                          lateLeaveRule: result.mix.strikeRules.lateLeave,
                        }
                  }
                  suggestion={
                    !draft && result.mix.suggestion?.status === "pending"
                      ? {
                          teamA: result.mix.suggestion.teamA.map((id) => nameOf(id)),
                          teamB: result.mix.suggestion.teamB.map((id) => nameOf(id)),
                          probA: result.mix.suggestion.probA,
                          myVote: result.mix.suggestion.myVote,
                        }
                      : null
                  }
                />
              )}
              {canManageMixes && full && !draft && <StartDraftButton scheduleId={schedule.id} date={occurrence.date} />}
              {canManageMixes && draft?.status === "completed" && !result.mix.finalizedMatchId && (
                <Button variant="outline" size="sm" asChild>
                  <Link prefetch={false} href={`/admin/finalizar?agenda=${schedule.id}&data=${occurrence.date}`}>
                    <Flag /> Finalizar mix
                  </Link>
                </Button>
              )}
              {regWindow === "not_open" && session && <NotifyButton />}
              <ShareMixButton message={message} />
              {canManageMixes && (
                <AdminActions>
                  {addable && <AddPlayerButton scheduleId={schedule.id} date={occurrence.date} players={addable} />}
                  {session?.isSuperAdmin && full && !result.mix.finalizedMatchId && (
                    <SetCaptainsButton
                      scheduleId={schedule.id}
                      date={occurrence.date}
                      players={classifiedList.map((r) => ({
                        id: r.userId,
                        name: r.displayName,
                        avatarUrl: r.avatarUrl,
                      }))}
                      current={draft ? [draft.captainA, draft.captainB] : []}
                      hasDraft={!!draft}
                    />
                  )}
                  {registrations.length > 0 && <ResetButton scheduleId={schedule.id} date={occurrence.date} />}
                  <Button variant="ghost" size="sm" asChild>
                    <Link prefetch={false} href="/admin">
                      <Plus /> Novo mix
                    </Link>
                  </Button>
                </AdminActions>
              )}
            </div>
          </div>
          {result.mix.finalizedMatchId && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-win/30 bg-win/10 px-3 py-2 text-sm">
              <span className="flex items-center gap-2 font-medium text-win">
                <Check className="size-4" /> Mix finalizado — ELO e ranking atualizados.
              </span>
              <Link
                prefetch={false}
                href={`/mixes/${result.mix.finalizedMatchId}`}
                className="font-medium text-fg hover:text-brand"
              >
                Ver resultado →
              </Link>
            </div>
          )}
          <JoinButton
            scheduleId={schedule.id}
            date={occurrence.date}
            loggedIn={!!session}
            registered={!!mine}
            opensAt={occurrence.opensAt.getTime()}
            eventAt={occurrence.eventAt.getTime()}
            penaltyDelay={result.mix.myPenaltyDelay}
            classified={mine?.status === "classified"}
            listFull={full}
            strikes={result.mix.myStrikes}
            starterDelay={result.mix.myStarterDelay}
            lateLeaveRule={result.mix.strikeRules.lateLeave}
            suspension={result.mix.mySuspension}
          />
          {!result.mix.finalizedMatchId && (
            <MixSteps
              steps={[
                {
                  label: "Inscrições",
                  at: hourMin(occurrence.opensAt),
                  detail:
                    regWindow === "not_open"
                      ? `${schedule.maxPlayers} vagas por ordem de chegada`
                      : `${classified}/${schedule.maxPlayers} classificados`,
                  doneDetail: `${schedule.maxPlayers}/${schedule.maxPlayers} classificados`,
                  done: full,
                  now: !full,
                },
                {
                  label: "Votação",
                  detail: `Mapas e capitães · ${votes.captainVoters}/${schedule.maxPlayers}`,
                  doneDetail: "Mapas e capitães definidos",
                  done: !!draft,
                  now: full && !draft,
                },
                {
                  label: "PICK",
                  detail: "Os 2 capitães montam os times",
                  doneDetail: "Times definidos",
                  done: draft?.status === "completed",
                  now: !!draft && draft.status !== "completed",
                },
                {
                  label: "Mix",
                  at: hourMin(occurrence.eventAt),
                  detail: "Bolão fecha na hora",
                  done: false,
                  now: draft?.status === "completed",
                },
              ]}
            />
          )}
        </div>
      </Card>

      {/* Mapas antes do PICK: aparecem com a lista fechada. */}
      {(full || draft?.status === "completed") && (
        <TiebreakerPanel
          scheduleId={schedule.id}
          date={occurrence.date}
          tiebreaker={result.mix.tiebreaker}
          viewerId={session?.id ?? null}
          classifiedCount={classified}
          isClassified={mine?.status === "classified"}
          isAdmin={canManageMixes}
        />
      )}

      {draft && (
        <DraftPanel
          scheduleId={schedule.id}
          date={occurrence.date}
          draft={draft}
          names={Object.fromEntries([
            // Quem saiu também (para a troca no time mostrar o nome).
            ...departures.map((d) => [d.userId, d.displayName]),
            ...registrations.map((r) => [r.userId, r.displayName]),
          ])}
          avatars={Object.fromEntries(registrations.map((r) => [r.userId, r.avatarUrl]))}
          classified={classifiedList.map((r) => r.userId)}
          viewerId={session?.id ?? null}
          isAdmin={canManageMixes}
          probA={result.mix.draftProbA}
          review={result.mix.review}
          info={pickInfo}
          mapsPending={result.mix.tiebreaker.rounds.some((r) => r.status === "voting")}
          proposal={result.mix.captainProposal}
        />
      )}

      {!draft && result.mix.suggestion?.status === "pending" && (
        <SuggestionPanel
          scheduleId={schedule.id}
          date={occurrence.date}
          suggestion={result.mix.suggestion}
          names={Object.fromEntries(registrations.map((r) => [r.userId, r.displayName]))}
          avatars={Object.fromEntries(registrations.map((r) => [r.userId, r.avatarUrl]))}
          canVote={mine?.status === "classified"}
          isAdmin={canManageMixes}
          info={pickInfo}
        />
      )}

      {bolao && (
        <BolaoPanel
          scheduleId={schedule.id}
          date={occurrence.date}
          bolao={bolao}
          people={Object.fromEntries(
            registrations.map((r) => [r.userId, { name: r.displayName, avatarUrl: r.avatarUrl }]),
          )}
          loggedIn={!!session}
        />
      )}

      {/* Antes de alguém se inscrever, a lista vazia não aparece (o card do mix já mostra a abertura). */}
      {(registrations.length > 0 || departures.length > 0) && (
        <Card>
          <div className="border-b border-border px-4 py-3">
            <h3 className="flex flex-wrap items-center gap-2 font-display text-sm font-semibold tracking-wide uppercase">
              Jogadores inscritos
              <Badge variant={full ? "win" : "neutral"}>
                {classified}/{schedule.maxPlayers} classificados
              </Badge>
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              Por ordem de inscrição · depois de {schedule.maxPlayers}, entram como reservas
              {registrations.some((r) => r.reserveOnly) ? "; suspensos por faltas ficam por último" : ""}
            </p>
            <p className="mt-1.5 flex gap-3 text-[11px] text-subtle">
              <span className="inline-flex items-center gap-1">
                <MapGlyph className="size-3" /> votou nos mapas
              </span>
              <span className="inline-flex items-center gap-1">
                <Crown className="size-3" /> votou nos capitães
              </span>
            </p>
          </div>
          <ol>
            {registrations
              .filter((r) => r.status === "classified")
              .map((r) => (
                <RegistrationRow
                  key={r.id}
                  r={r}
                  elo={elos.get(r.userId) ?? null}
                  me={r.userId === session?.id}
                  admin={canManageMixes}
                  noShow={result.mix.strikeRules.noShow}
                />
              ))}
          </ol>
          {registrations.some((r) => r.status === "reserve") && (
            <>
              <div className="border-y border-border bg-surface-2/50 px-4 py-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
                Reservas ({registrations.filter((r) => r.status === "reserve").length}) · entram na ordem se alguém sair
              </div>
              <ol>
                {registrations
                  .filter((r) => r.status === "reserve")
                  .map((r) => (
                    <RegistrationRow
                      key={r.id}
                      r={r}
                      elo={elos.get(r.userId) ?? null}
                      me={r.userId === session?.id}
                      admin={canManageMixes}
                      noShow={result.mix.strikeRules.noShow}
                    />
                  ))}
              </ol>
            </>
          )}
          {departures.length > 0 && (
            <>
              <div className="border-y border-border bg-surface-2/50 px-4 py-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
                Saíram da lista ({departures.length})
              </div>
              <ol>
                {departures.map((d, i) => (
                  <li
                    key={`${d.userId}-${d.leftAt}-${i}`}
                    className="flex items-center gap-3 border-b border-border/40 px-4 py-2 opacity-60 last:border-b-0 hover:opacity-100"
                  >
                    {d.removedBy ? (
                      <UserX className="size-4 shrink-0 text-loss" aria-label="Removido" />
                    ) : (
                      <LogOut className="size-4 shrink-0 text-muted" aria-label="Saiu" />
                    )}
                    <Avatar name={d.displayName} src={d.avatarUrl} size="xs" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium line-through decoration-muted/60">{d.displayName}</div>
                      <div className="text-[11px] text-muted tabular">
                        {d.removedBy ? `Removido por ${d.removedBy}` : "Saiu"} · {fullTime(d.leftAt)}
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </>
          )}

          {(topMaps.length > 0 || topCaptains.length > 0) && (
            <div className="grid gap-3 border-t border-border px-4 py-3 text-sm sm:grid-cols-2">
              <VoteSummaryBlock
                title="Mapas mais votados"
                voted={registrations.filter((r) => r.status === "classified" && r.mapVoted).length}
                total={classified}
                items={topMaps.map((m) => ({
                  key: m.id,
                  label: m.name,
                  votes: m.votes,
                  icon: <MapIcon id={m.id as MapId} size={16} />,
                }))}
              />
              <VoteSummaryBlock
                title="Capitães mais votados"
                voted={votes.captainVoters}
                total={classified}
                items={topCaptains.map((c) => ({
                  key: c.userId,
                  label: c.displayName,
                  votes: c.votes,
                  icon: <Crown />,
                }))}
              />
            </div>
          )}
        </Card>
      )}
    </section>
  );
}
