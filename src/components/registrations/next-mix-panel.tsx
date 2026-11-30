import {
  AlertTriangle,
  CalendarClock,
  Check,
  Crown,
  Flag,
  LogOut,
  Monitor,
  Smartphone,
  UserX,
  Users,
} from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import { CAPTAINS, CAPTAIN_VOTES_PER_PLAYER, MAPS_IN_ROTATION } from "@/lib/mix-rules";
import { registrationWindow } from "@/lib/mix-schedule";
import { cn } from "@/lib/utils";
import { getPermissions } from "@/services/auth";
import { getNextMixForRequest, playersOutsideList } from "@/services/mix-events";
import { getPickInfo } from "@/services/pick-info";
import { loadBolao } from "@/services/bolao";
import { BolaoPanel } from "../bolao/bolao-panel";
import { Avatar } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardHeader } from "../ui/card";
import { EmptyState } from "../ui/empty-state";
import { Table, TD, TH, THead, TR } from "../ui/table";
import { JoinButton } from "./join-button";
import { LiveRefresh } from "./live-refresh";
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

async function siteUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : "https://meumix.vercel.app";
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
  const pickInfo = draft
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
      <LiveRefresh scheduleId={schedule.id} />
      <Card>
        <div className="flex flex-col gap-4 p-4 sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-display text-xl font-bold tracking-tight">Participar do mix</h2>
                {regWindow === "open" && <Badge variant="win">Inscrições abertas</Badge>}
                {regWindow === "not_open" && <Badge variant="neutral">Inscrições em breve</Badge>}
                {regWindow === "closed" && <Badge variant="brand">Mix em andamento</Badge>}
              </div>
              <p className="mt-1 text-sm text-muted">
                {organizer && (
                  <>
                    Organizado por <span className="text-fg">{organizer}</span> ·{" "}
                  </>
                )}
                Mix: <span className="text-fg">{weekday(occurrence.eventAt)}</span>,{" "}
                <span className="text-fg tabular">
                  {dayMonth(occurrence.eventAt)} às {hourMin(occurrence.eventAt)}
                </span>{" "}
                · Inscrições abrem:{" "}
                <span className="text-fg tabular">
                  {dayMonth(occurrence.opensAt)} às {hourMin(occurrence.opensAt)}
                </span>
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
                  <Link href={`/admin/finalizar?agenda=${schedule.id}&data=${occurrence.date}`}>
                    <Flag /> Finalizar mix
                  </Link>
                </Button>
              )}
              {addable && <AddPlayerButton scheduleId={schedule.id} date={occurrence.date} players={addable} />}
              {session?.isSuperAdmin && full && !result.mix.finalizedMatchId && (
                <SetCaptainsButton
                  scheduleId={schedule.id}
                  date={occurrence.date}
                  players={classifiedList.map((r) => ({ id: r.userId, name: r.displayName, avatarUrl: r.avatarUrl }))}
                  current={draft ? [draft.captainA, draft.captainB] : []}
                  hasDraft={!!draft}
                />
              )}
              {canManageMixes && registrations.length > 0 && (
                <ResetButton scheduleId={schedule.id} date={occurrence.date} />
              )}
              <ShareMixButton message={message} />
            </div>
          </div>
          {result.mix.finalizedMatchId && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-win/30 bg-win/10 px-3 py-2 text-sm">
              <span className="flex items-center gap-2 font-medium text-win">
                <Check className="size-4" /> Mix finalizado — ELO e ranking atualizados.
              </span>
              <Link href={`/mixes/${result.mix.finalizedMatchId}`} className="font-medium text-fg hover:text-brand">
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
            strikes={result.mix.myStrikes}
            starterDelay={result.mix.myStarterDelay}
            lateLeaveRule={result.mix.strikeRules.lateLeave}
            suspension={result.mix.mySuspension}
          />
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

      <Card>
        <CardHeader
          title={`Jogadores inscritos (${classified}/${schedule.maxPlayers} classificados)`}
          description="Lista ordenada por horário de inscrição. Após as vagas, os inscritos entram como reservas; suspensos por faltas ficam por último."
        />
        {registrations.length || departures.length ? (
          <Table>
            <THead>
              <TR>
                <TH className="w-12 text-center">#</TH>
                <TH className="min-w-40">Nick</TH>
                <TH>Status</TH>
                <TH className="text-center">Device</TH>
                <TH>Mapas</TH>
                <TH>Horário</TH>
                <TH title="Votos de capitão dados / recebidos">Votação</TH>
                {canManageMixes && <TH className="text-right">Ações</TH>}
              </TR>
            </THead>
            <tbody>
              {registrations.map((r) => (
                <TR key={r.id} className={cn(r.userId === session?.id && "bg-brand/5")}>
                  <TD className="text-center font-display font-bold text-muted">{r.position}</TD>
                  <TD>
                    <div className="flex items-center gap-2">
                      <Avatar name={r.displayName} src={r.avatarUrl} size="xs" />
                      <span className="font-medium">{r.displayName}</span>
                      {r.penalty && (
                        <span
                          className="inline-flex animate-pulse items-center text-loss"
                          title={`Punição: ${r.penalty.reason} (atraso de ${r.penalty.delaySeconds}s)`}
                        >
                          <AlertTriangle className="size-3.5" aria-label={`Punição: ${r.penalty.reason}`} />
                        </span>
                      )}
                    </div>
                  </TD>
                  <TD>
                    {r.status === "classified" ? (
                      <Badge variant="win">Classificado</Badge>
                    ) : (
                      <Badge variant="neutral">Reserva</Badge>
                    )}
                    {r.reserveOnly && (
                      <Badge
                        variant="loss"
                        className="ml-1"
                        title="Suspenso por faltas: entra só como reserva, atrás de todos"
                      >
                        Suspenso
                      </Badge>
                    )}
                  </TD>
                  <TD className="text-center text-muted">
                    {r.device === "mobile" ? (
                      <Smartphone className="mx-auto size-4" aria-label="Celular" />
                    ) : r.device === "desktop" ? (
                      <Monitor className="mx-auto size-4" aria-label="Computador" />
                    ) : (
                      "—"
                    )}
                  </TD>
                  <TD className="text-xs">
                    {r.status !== "classified" ? (
                      <span className="text-subtle">—</span>
                    ) : r.mapVoted ? (
                      <span className="inline-flex items-center gap-1 text-win">
                        <Check className="size-3.5" /> Votou
                      </span>
                    ) : (
                      <span className="text-muted">Não votou</span>
                    )}
                  </TD>
                  <TD className="text-muted">{fullTime(r.createdAt)}</TD>
                  <TD>
                    {r.status === "classified" ? (
                      <div className="flex items-center gap-3">
                        <span className="rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs font-semibold">
                          {r.captainVotesGiven}/{CAPTAIN_VOTES_PER_PLAYER}
                        </span>
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 text-xs",
                            r.captainVotesReceived ? "text-brand" : "text-subtle",
                          )}
                          title="Votos para capitão recebidos"
                        >
                          <Crown className="size-3.5" /> ({r.captainVotesReceived})
                        </span>
                      </div>
                    ) : (
                      <span className="text-subtle">—</span>
                    )}
                  </TD>
                  {canManageMixes && (
                    <TD className="text-right">
                      <RemoveButton registrationId={r.id} name={r.displayName} noShow={result.mix.strikeRules.noShow} />
                    </TD>
                  )}
                </TR>
              ))}
              {departures.length > 0 && (
                <TR className="hover:bg-transparent">
                  <TD
                    colSpan={canManageMixes ? 8 : 7}
                    className="bg-surface-2/40 py-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase"
                  >
                    Saíram da lista ({departures.length})
                  </TD>
                </TR>
              )}
              {departures.map((d, i) => (
                <TR key={`${d.userId}-${d.leftAt}-${i}`} className="opacity-60 hover:opacity-100">
                  <TD className="text-center text-muted">
                    {d.removedBy ? (
                      <UserX className="mx-auto size-4 text-loss" aria-label="Removido" />
                    ) : (
                      <LogOut className="mx-auto size-4" aria-label="Saiu" />
                    )}
                  </TD>
                  <TD>
                    <div className="flex items-center gap-2">
                      <Avatar name={d.displayName} src={d.avatarUrl} size="xs" />
                      <span className="font-medium line-through decoration-muted/60">{d.displayName}</span>
                    </div>
                  </TD>
                  <TD>
                    {d.removedBy ? (
                      <Badge variant="loss" className="whitespace-nowrap">
                        Removido por <span className="normal-case">{d.removedBy}</span>
                      </Badge>
                    ) : (
                      <Badge variant="neutral">Saiu</Badge>
                    )}
                  </TD>
                  <TD className="text-center text-subtle">—</TD>
                  <TD className="text-subtle">—</TD>
                  <TD className="text-xs whitespace-nowrap text-muted">
                    {d.registeredAt && <div>Inscreveu: {fullTime(d.registeredAt)}</div>}
                    <div className={d.removedBy ? "text-loss" : "text-fg"}>
                      {d.removedBy ? "Removido" : "Saiu"}: {fullTime(d.leftAt)}
                    </div>
                  </TD>
                  <TD className="text-subtle">—</TD>
                  {canManageMixes && <TD />}
                </TR>
              ))}
            </tbody>
          </Table>
        ) : (
          <EmptyState
            icon={Users}
            title="Nenhum inscrito ainda"
            description="Seja o primeiro a garantir sua vaga."
            className="py-8"
          />
        )}

        {(topMaps.length > 0 || topCaptains.length > 0) && (
          <div className="grid gap-3 border-t border-border px-4 py-3 text-sm sm:grid-cols-2">
            <div>
              <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
                Mapas mais votados
              </div>
              {topMaps.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {topMaps.map((m) => (
                    <Badge key={m.id} variant="brand" className="gap-1">
                      <MapIcon id={m.id as MapId} size={16} />
                      {m.name} · {m.votes}
                    </Badge>
                  ))}
                </div>
              ) : (
                <span className="text-subtle">Sem votos ainda</span>
              )}
            </div>
            <div>
              <div className="mb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
                Capitães mais votados
              </div>
              {topCaptains.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {topCaptains.map((c) => (
                    <Badge key={c.userId} variant="brand">
                      <Crown /> {c.displayName} · {c.votes}
                    </Badge>
                  ))}
                </div>
              ) : (
                <span className="text-subtle">Sem votos ainda</span>
              )}
            </div>
          </div>
        )}

        <div className="border-t border-border px-4 py-3 text-center text-sm text-muted">
          Necessário <span className="font-semibold text-fg">{schedule.maxPlayers} jogadores classificados</span> (
          {classified}/{schedule.maxPlayers}) e{" "}
          <span className="font-semibold text-fg">
            todos os classificados votando nos capitães ({votes.captainVoters}/{schedule.maxPlayers})
          </span>{" "}
          para iniciar a seleção de equipes (começa antes se os 2 capitães já estiverem garantidos). Reservas não
          contam.
        </div>
      </Card>
    </section>
  );
}
