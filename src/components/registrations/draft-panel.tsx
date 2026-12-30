"use client";

import { ArrowLeftRight, Check, ChevronRight, Loader2, MoreHorizontal, RotateCcw, Swords } from "lucide-react";
import { useEffect, useOptimistic, useState, useTransition } from "react";
import { toast } from "sonner";
import { pickPlayer, resetDraft, submitPpt, type DraftResult } from "@/app/(app)/draft/actions";
import { localActionEnd, localActionStart } from "@/lib/local-action";
import { cn } from "@/lib/utils";
import type { DraftView, PptChoice } from "@/services/mix-events";
import type { DraftReviewView } from "@/services/draft-review";
import { DraftReviewBanner } from "./draft-review-banner";
import { CaptainProposalStage } from "./captain-proposal-stage";
import type { CaptainProposalView } from "@/services/team-suggestion";
import { Avatar } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";
import { TeamDot } from "../mixes/badges";
import { WinProbability } from "./win-probability";
import { useLevels, useRanks } from "../players/levels-context";
import { RankImage } from "../players/level-badge";
import { rankForElo } from "@/lib/ranks";
import { levelForElo } from "@/lib/levels";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "../ui/dropdown-menu";
import { PickPlayer } from "./pick-player";
import type { PickInfo } from "@/lib/pick-types";
import { TeamProfileCompare } from "./team-profile-compare";
import { EDIT_TEAMS_EVENT, TeamEditor } from "./team-editor";

const CHOICES: { id: PptChoice; label: string; emoji: string }[] = [
  { id: "rock", label: "Pedra", emoji: "✊" },
  { id: "paper", label: "Papel", emoji: "✋" },
  { id: "scissors", label: "Tesoura", emoji: "✌️" },
];
const choiceLabel = (c: PptChoice | null) => CHOICES.find((x) => x.id === c);
/** Escolhas por turno (docs/especificacao-tecnica.md, 4.8). */
const TURN_PATTERN = [1, 2, 2, 2, 1];

function useRun() {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<DraftResult>) =>
    start(async () => {
      localActionStart();
      try {
        const r = await fn();
        if (r.ok) toast.success(r.message);
        else toast.error(r.message);
      } finally {
        localActionEnd();
      }
    });
  return [pending, run] as const;
}

export function DraftPanel({
  scheduleId,
  date,
  draft,
  names,
  avatars = {},
  classified,
  viewerId,
  isAdmin,
  probA = null,
  review = null,
  info = {},
  mapsPending = false,
  proposal = null,
}: {
  scheduleId: string;
  date: string;
  draft: DraftView;
  names: Record<string, string>;
  avatars?: Record<string, string | null>;
  classified: string[];
  viewerId: string | null;
  isAdmin: boolean;
  /** Chance do time A, com os times completos. */
  probA?: number | null;
  /** Troca no time tirado (alguém saiu e o reserva entrou). */
  review?: DraftReviewView | null;
  /** Resumo e insígnias de cada jogador (PICK). */
  info?: Record<string, PickInfo>;
  /** Desempate de mapas em aberto: o PICK espera os mapas. */
  mapsPending?: boolean;
  /** Proposta de times para os capitães (regras, 7.1). */
  proposal?: CaptainProposalView | null;
}) {
  const [pending, run] = useRun();
  const name = (id: string | null) => (id ? (names[id] ?? "Jogador") : "—");
  const avatar = (id: string | null) => (id ? (avatars[id] ?? null) : null);
  const mySide = viewerId === draft.captainA ? "a" : viewerId === draft.captainB ? "b" : null;
  const proposing = draft.status === "ppt" && proposal?.status === "pending";
  const myAnswer = mySide === "a" ? proposal?.answerA : mySide === "b" ? proposal?.answerB : null;
  // Admin mudando os times arrastando (só com o time tirado).
  const [editingTeams, setEditingTeams] = useState(false);
  const editing = isAdmin && editingTeams && draft.status === "completed";
  // "Editar times" no ⋯ do topo do mix: abre a edição aqui e desce até os times.
  useEffect(() => {
    if (!isAdmin) return;
    const open = () => {
      setEditingTeams(true);
      document.querySelector("[data-draft-panel]")?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
    window.addEventListener(EDIT_TEAMS_EVENT, open);
    return () => window.removeEventListener(EDIT_TEAMS_EVENT, open);
  }, [isAdmin]);

  return (
    // Âncora do aviso no celular (abre a página já na proposta).
    <Card data-draft-panel id={proposing ? "proposta" : undefined} className="scroll-mt-20">
      <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
          <Swords className="size-4 text-brand" aria-hidden />
          <h2 className="font-display text-sm font-semibold tracking-wide uppercase">Seleção de equipes</h2>
          {proposing && <Badge variant="brand">Proposta de times</Badge>}
          {proposing && mySide && myAnswer !== true && (
            <span className="rounded bg-brand px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-white uppercase">
              Falta você
            </span>
          )}
          {draft.status === "ppt" && !proposing && <Badge variant="brand">Pedra, papel ou tesoura</Badge>}
          {draft.status === "draft" && <Badge variant="brand">Escolha dos times</Badge>}
          {draft.status === "completed" && <Badge variant="win">Times definidos</Badge>}
          {draft.status === "completed" && (
            // Sem vencedor do PPT, os times só podem ter vindo da proposta aceita pelos dois capitães.
            <Badge variant={draft.winner ? "draw" : "brand"}>{draft.winner ? "✊ Pelo PPT" : "✨ Pela sugestão"}</Badge>
          )}
        </div>
        {isAdmin && (
          // Reiniciar fica num menu (antes eram dois botões soltos, fáceis de clicar por engano).
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" disabled={pending} aria-label="Ações da seleção de equipes">
                {pending ? <Loader2 className="animate-spin" /> : <MoreHorizontal />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {draft.status === "completed" && !editing && (
                <DropdownMenuItem onSelect={() => setEditingTeams(true)}>
                  <ArrowLeftRight /> Editar times
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() =>
                  confirm("Reiniciar a escolha? Os votos de capitão são mantidos.") &&
                  run(() => resetDraft(scheduleId, date, "draft"))
                }
              >
                <RotateCcw /> Reiniciar escolha
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-loss focus:text-loss"
                onSelect={() =>
                  confirm("Reiniciar tudo? A escolha e os votos de capitão serão apagados.") &&
                  run(() => resetDraft(scheduleId, date, "all"))
                }
              >
                <RotateCcw /> Reiniciar tudo
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {draft.status === "completed" && review && (
        <DraftReviewBanner
          scheduleId={scheduleId}
          date={date}
          review={review}
          mySide={mySide}
          name={name}
          captainA={draft.captainA}
          captainB={draft.captainB}
        />
      )}

      {draft.status === "completed" && probA != null && (
        <WinProbability
          probA={probA}
          nameA={`Time ${name(draft.teamA[0] ?? null)}`}
          nameB={`Time ${name(draft.teamB[0] ?? null)}`}
          avgA={teamAverages(draft.teamA, info)?.elo ?? null}
          avgB={teamAverages(draft.teamB, info)?.elo ?? null}
          size="vs"
          className="border-b border-border px-4 py-4 sm:px-5"
        />
      )}
      {editing ? (
        <TeamEditor
          scheduleId={scheduleId}
          date={date}
          draft={draft}
          name={name}
          avatar={avatar}
          info={info}
          onClose={() => setEditingTeams(false)}
        />
      ) : proposing && proposal ? (
        <CaptainProposalStage
          scheduleId={scheduleId}
          date={date}
          proposal={proposal}
          name={name}
          avatar={avatar}
          mySide={mySide}
          info={info}
        />
      ) : draft.status === "ppt" ? (
        // Cada rodada (depois de um empate) começa do zero: sem a jogada da rodada anterior marcada.
        <PptStage
          key={`ppt-${draft.tieCount}`}
          scheduleId={scheduleId}
          date={date}
          draft={draft}
          name={name}
          avatar={avatar}
          mySide={mySide}
          proposal={proposal ?? null}
        />
      ) : (
        <PickStage
          scheduleId={scheduleId}
          date={date}
          draft={draft}
          name={name}
          avatar={avatar}
          classified={classified}
          mySide={mySide}
          info={info}
          mapsPending={mapsPending}
          proposal={proposal ?? null}
        />
      )}
    </Card>
  );
}

/** Sugestão de times recusada: quem recusou e os dois times sugeridos (o motivo de ir para o PPT). */
function RejectedProposal({
  proposal,
  draft,
  name,
  className,
}: {
  proposal: CaptainProposalView | null;
  draft: DraftView;
  name: (id: string | null) => string;
  className?: string;
}) {
  if (proposal?.status !== "rejected") return null;
  const refused = [
    proposal.answerA === false && name(draft.captainA),
    proposal.answerB === false && name(draft.captainB),
  ].filter(Boolean);
  // Recusa sem resposta de capitão (ex.: o admin trocou os capitães) não é "não aceitou".
  if (!refused.length) return null;
  const pct = Math.round(proposal.probA * 100);
  const team = (ids: string[]) => ids.map((id) => name(id)).join(", ");
  return (
    <div className={cn("rounded-md border border-border bg-surface-2 px-3 py-2 text-xs text-muted", className)}>
      <p>
        <span aria-hidden>👎 </span>
        <span className="font-medium text-fg">{refused.join(" e ")}</span> não aceitou a sugestão de times ({pct}% ×{" "}
        {100 - pct}%) → PPT.
      </p>
      <p className="mt-1">
        <span className="font-medium text-fg">Time {name(draft.captainA)}:</span> {team(proposal.teamA)}
        <span className="text-subtle"> contra </span>
        <span className="font-medium text-fg">Time {name(draft.captainB)}:</span> {team(proposal.teamB)}
      </p>
    </div>
  );
}

function PptStage({
  scheduleId,
  date,
  draft,
  name,
  avatar,
  mySide,
  proposal,
}: {
  scheduleId: string;
  date: string;
  draft: DraftView;
  name: (id: string | null) => string;
  avatar: (id: string | null) => string | null;
  mySide: "a" | "b" | null;
  proposal: CaptainProposalView | null;
}) {
  const [choice, setChoice] = useState<PptChoice | null>(null);
  const [pending, run] = useRun();
  const myReady = mySide === "a" ? draft.aReady : mySide === "b" ? draft.bReady : false;
  const tie = choiceLabel(draft.lastTieChoice);

  return (
    <div className="space-y-4 p-4 sm:p-5">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
        <CaptainCard
          side="A"
          name={name(draft.captainA)}
          src={avatar(draft.captainA)}
          ready={draft.aReady}
          me={mySide === "a"}
        />
        <span className="font-display text-sm font-bold text-subtle">VS</span>
        <CaptainCard
          side="B"
          name={name(draft.captainB)}
          src={avatar(draft.captainB)}
          ready={draft.bReady}
          me={mySide === "b"}
        />
      </div>

      {tie && (
        <p className="rounded-md border border-border bg-surface-2 px-3 py-2 text-center text-sm text-muted">
          O round anterior empatou com{" "}
          <span className="font-semibold text-fg">
            {tie.emoji} {tie.label}
          </span>
          {draft.tieCount > 1 && ` (${draft.tieCount} empates)`}. Escolham de novo!
        </p>
      )}

      {mySide && !myReady ? (
        <div className="space-y-3">
          <p className="text-center text-sm text-muted">
            Você é capitão. Escolha sua jogada — o adversário só verá depois que os dois confirmarem.
          </p>
          <div className="grid grid-cols-3 gap-2">
            {CHOICES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={choice === c.id}
                onClick={() => setChoice(c.id)}
                className={cn(
                  "flex touch-manipulation flex-col items-center gap-1 rounded-lg border py-4 transition-colors select-none",
                  choice === c.id
                    ? "border-brand bg-brand/10"
                    : "border-border bg-surface-2 hover:border-border-strong",
                )}
              >
                <span className="text-3xl" aria-hidden>
                  {c.emoji}
                </span>
                <span className="text-sm font-medium">{c.label}</span>
              </button>
            ))}
          </div>
          <Button
            variant="primary"
            size="lg"
            className="w-full"
            disabled={!choice || pending}
            onClick={() => choice && run(() => submitPpt(scheduleId, date, choice))}
          >
            {pending && <Loader2 className="animate-spin" />} Estou pronto
          </Button>
        </div>
      ) : (
        <p className="text-center text-sm text-muted">
          {mySide ? "Jogada confirmada. Aguardando o outro capitão…" : "Os capitães estão escolhendo suas jogadas…"}
        </p>
      )}

      <RejectedProposal proposal={proposal} draft={draft} name={name} />
    </div>
  );
}

function CaptainCard({
  side,
  name,
  src,
  ready,
  me,
}: {
  side: "A" | "B";
  name: string;
  src: string | null;
  ready: boolean;
  me: boolean;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-2 rounded-lg border p-3 text-center",
        me ? "border-brand/50 bg-brand/5" : "border-border bg-surface-2",
      )}
    >
      <Avatar name={name} src={src} size="md" />
      <div className="flex items-center gap-1.5 font-medium">
        <TeamDot side={side} /> {name}
      </div>
      {ready ? (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-win">
          <Check className="size-3.5" /> Pronto
        </span>
      ) : (
        <span className="text-xs text-muted">Escolhendo…</span>
      )}
    </div>
  );
}

function PickStage({
  scheduleId,
  date,
  draft: serverDraft,
  name,
  avatar,
  classified,
  mySide,
  info,
  mapsPending,
  proposal,
}: {
  scheduleId: string;
  date: string;
  mapsPending: boolean;
  proposal: CaptainProposalView | null;
  draft: DraftView;
  name: (id: string | null) => string;
  avatar: (id: string | null) => string | null;
  classified: string[];
  mySide: "a" | "b" | null;
  info: Record<string, PickInfo>;
}) {
  const [pending, run] = useRun();
  const [picking, setPicking] = useState<string | null>(null);
  // O escolhido já entra no seu time na hora; se o servidor recusar, volta sozinho.
  const [draft, addPick] = useOptimistic(serverDraft, (d: DraftView, id: string) =>
    mySide === "a" ? { ...d, teamA: [...d.teamA, id] } : mySide === "b" ? { ...d, teamB: [...d.teamB, id] } : d,
  );
  const taken = new Set([...draft.teamA, ...draft.teamB]);
  const serverTaken = new Set([...serverDraft.teamA, ...serverDraft.teamB]);
  // Disponíveis ordenados pela patente (ELO), do maior para o menor.
  const available = classified.filter((id) => !taken.has(id)).sort((x, y) => (info[y]?.elo ?? 0) - (info[x]?.elo ?? 0));
  const myTurn = draft.status === "draft" && !mapsPending && mySide !== null && draft.currentTurn === mySide;
  const turnCaptain = draft.currentTurn === "a" ? draft.captainA : draft.captainB;
  const left = draft.status === "draft" ? (TURN_PATTERN[draft.turnNumber] ?? 0) - draft.picksInTurn : 0;
  const a = choiceLabel(draft.revealedA);
  const b = choiceLabel(draft.revealedB);

  return (
    <div className="space-y-4 p-4 sm:p-5">
      {draft.status !== "completed" && draft.winner && a && b && (
        <p className="text-center text-sm text-muted">
          <span className="font-semibold text-fg">{name(draft.winner)}</span> venceu no PPT ({a.emoji} {a.label} ×{" "}
          {b.emoji} {b.label}) e escolheu primeiro.
        </p>
      )}
      {draft.status === "draft" && <RejectedProposal proposal={proposal} draft={draft} name={name} />}

      {draft.status === "draft" && mapsPending && (
        <div className="rounded-md border border-brand/50 bg-brand/10 px-3 py-2 text-center text-sm font-medium">
          Primeiro os mapas: os capitães definem o desempate no quadro &quot;Mapas do mix&quot;. O PICK começa logo
          depois.
        </div>
      )}

      {draft.status === "draft" && !mapsPending && (
        <div
          className={cn(
            "rounded-md border px-3 py-2.5 text-center font-display text-base font-semibold",
            myTurn ? "border-brand bg-brand/10 text-fg" : "border-border bg-surface-2 text-fg",
          )}
        >
          {myTurn
            ? `Sua vez! Escolha ${left} jogador${left > 1 ? "es" : ""}.`
            : `Vez de ${name(turnCaptain)} — ${left} escolha${left > 1 ? "s" : ""} restante${left > 1 ? "s" : ""}.`}
        </div>
      )}

      {/* Times lado a lado: no computador, as 5 vagas em linha com foto grande e nick; no celular, uma lista com foto pequena e nick. */}
      <div className="grid grid-cols-2 gap-2 sm:gap-3 [&>*]:min-w-0">
        {(["a", "b"] as const).map((side) => {
          const team = side === "a" ? draft.teamA : draft.teamB;
          const captain = side === "a" ? draft.captainA : draft.captainB;
          const choosing = draft.status === "draft" && !mapsPending && draft.currentTurn === side;
          return (
            <section
              key={side}
              aria-label={`Time ${name(captain)}`}
              className={cn(
                "min-w-0 rounded-lg border bg-surface p-2.5 sm:p-3",
                choosing ? "border-brand" : draft.currentTurn === side ? "border-brand/50" : "border-border",
              )}
            >
              <TeamHeader
                side={side}
                title={`Time ${name(captain)}`}
                count={team.length}
                choosing={choosing}
                averages={teamAverages(team, info)}
                showElo={draft.status === "completed"}
              />
              <ol className="grid grid-cols-1 gap-1 lg:grid-cols-5 lg:gap-1.5">
                {Array.from({ length: 5 }, (_, i) => {
                  const id = team[i];
                  if (!id)
                    return (
                      <li
                        key={`vaga-${i}`}
                        className="flex h-8 items-center rounded-md border border-dashed border-border px-2 text-[11px] text-subtle tabular lg:h-[7.25rem] lg:justify-center lg:px-0"
                        aria-label={`Vaga ${i + 1}`}
                      >
                        {i + 1}
                      </li>
                    );
                  return (
                    <li
                      key={id}
                      title={name(id)}
                      className={cn(
                        "relative flex h-8 min-w-0 items-center gap-2 rounded-md bg-surface-2 px-1 pr-5 lg:h-[7.25rem] lg:flex-col lg:justify-center lg:gap-1.5 lg:px-1.5",
                        !serverTaken.has(id) && "opacity-60",
                      )}
                    >
                      <span className="relative">
                        <Avatar name={name(id)} src={avatar(id)} size="xs" className="lg:size-16 lg:text-lg" />
                        {!serverTaken.has(id) && (
                          <Loader2
                            className="absolute -right-1 -bottom-1 size-3.5 animate-spin rounded-full bg-surface text-muted"
                            aria-label="Confirmando"
                          />
                        )}
                      </span>
                      <span className="flex max-w-full min-w-0 items-center">
                        {/* O capitão tem o nick em laranja (o nome do time já diz quem é). */}
                        <span className={cn("truncate text-xs font-semibold", id === captain && "text-brand")}>
                          {name(id)}
                        </span>
                      </span>
                      {/* Posição no time (1 = capitão), como nas vagas vazias. */}
                      <span
                        className="absolute top-1/2 right-2 -translate-y-1/2 text-[10px] leading-none font-semibold text-subtle tabular lg:top-auto lg:bottom-1.5 lg:translate-y-0"
                        aria-label={`${i + 1}º do time`}
                      >
                        {i + 1}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>

      {(draft.status === "draft" || draft.status === "completed") && (
        <TeamProfileCompare
          teamA={draft.teamA}
          teamB={draft.teamB}
          info={info}
          nameA={`Time ${name(draft.captainA)}`}
          nameB={`Time ${name(draft.captainB)}`}
          name={name}
        />
      )}

      {draft.status === "completed" && !draft.winner ? (
        // Times da proposta: os dois capitães aceitaram, sem PPT e sem PICK.
        <p className="border-t border-border pt-3 text-xs text-muted">
          <span aria-hidden>✨ </span>
          <span className="font-medium text-fg">Como os times foram definidos:</span> {name(draft.captainA)} e{" "}
          {name(draft.captainB)} aceitaram a sugestão de times do MeuMix
          {proposal ? ` (${Math.round(proposal.probA * 100)}% × ${100 - Math.round(proposal.probA * 100)}%)` : ""}. Não
          teve PPT nem PICK.
        </p>
      ) : draft.status === "completed" ? (
        // Times definidos: a ordem das escolhas e o PPT viram histórico (aberto; dá para recolher).
        <details open className="group border-t border-border pt-3 text-xs text-muted">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 select-none [&::-webkit-details-marker]:hidden">
            <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
            <span className="font-medium text-fg">Como os times foram definidos</span>
          </summary>
          <div className="mt-2 space-y-2 pl-5">
            <RejectedProposal proposal={proposal} draft={draft} name={name} />
            {a && b && (
              <p>
                <span aria-hidden>✊ </span>
                {name(draft.winner)} venceu no PPT ({a.emoji} {a.label} × {b.emoji} {b.label}) e escolheu primeiro.
              </p>
            )}
            <PickLog draft={draft} name={name} />
          </div>
        </details>
      ) : (
        <PickLog draft={draft} name={name} />
      )}

      {draft.status === "draft" && available.length > 0 && (
        <div>
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <span className="text-[11px] font-semibold tracking-wider text-muted uppercase">Disponíveis</span>
            <span className="text-[11px] text-subtle">
              Por patente · toque no jogador para ver detalhes e insígnias
            </span>
          </div>
          <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
            {available.map((id) => (
              <li key={id}>
                <PickPlayer
                  name={name(id)}
                  avatar={avatar(id)}
                  info={info[id]}
                  canPick={myTurn}
                  picking={pending && picking === id}
                  disabled={pending}
                  onPick={() => {
                    setPicking(id);
                    run(() => {
                      addPick(id);
                      return pickPlayer(scheduleId, date, id);
                    });
                  }}
                />
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

/** ELO médio do time (dos jogadores com ELO conhecido). */
function teamAverages(team: string[], info: Record<string, PickInfo> | undefined) {
  const elos = team.map((id) => info?.[id]?.elo ?? 0).filter((e) => e > 0);
  if (!elos.length) return null;
  return { elo: Math.round(elos.reduce((s, e) => s + e, 0) / elos.length), elos };
}

function TeamHeader({
  side,
  title,
  count,
  choosing,
  averages,
  showElo,
}: {
  side: "a" | "b";
  title: string;
  count: number;
  choosing: boolean;
  averages: { elo: number; elos: number[] } | null;
  /** Times fechados: sem patentes, mostra o ELO médio e o nível como antes. */
  showElo: boolean;
}) {
  const levels = useLevels();
  const ranks = useRanks();
  const avgLevel = averages
    ? averages.elos.reduce((s, e) => s + levelForElo(e, levels).level, 0) / averages.elos.length
    : null;
  return (
    <div className="mb-2 flex items-center gap-1.5 sm:gap-2">
      <TeamDot side={side === "a" ? "A" : "B"} />
      <span className="min-w-0 truncate font-display text-xs font-semibold uppercase sm:text-sm">{title}</span>
      <span className="shrink-0 text-xs text-muted tabular">{count}/5</span>
      <span className="ml-auto hidden shrink-0 items-center gap-2 sm:flex">
        {/* Com patentes: o selo da patente média e o ELO médio (dois times podem ter a mesma patente). */}
        {averages && ranks ? (
          <span className="hidden items-center gap-1.5 text-[11px] text-muted tabular sm:inline-flex">
            Média
            <RankImage rank={rankForElo(averages.elo, ranks)} size="sm" className="-my-1" />
            <span>
              ELO <b className="text-xs text-fg">{averages.elo.toLocaleString("pt-BR")}</b>
            </span>
          </span>
        ) : averages && showElo && avgLevel != null ? (
          <span className="hidden text-right text-[11px] text-muted tabular sm:inline">
            ELO médio <b className="text-xs text-fg">{averages.elo.toLocaleString("pt-BR")}</b> · nível{" "}
            {avgLevel.toFixed(1).replace(".", ",")}
          </span>
        ) : null}
        {/* No celular só o nome e o x/5: a borda laranja já mostra quem está escolhendo. */}
        {choosing && (
          <span className="hidden rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold text-[#0a0b0d] sm:inline">
            Escolhendo
          </span>
        )}
      </span>
    </div>
  );
}

/**
 * Ordem do PICK reconstruída dos times (que guardam a ordem de escolha) e da
 * sequência de turnos 1-2-2-2-1, começando por quem venceu o PPT.
 */
function pickLog(draft: DraftView) {
  const first: "a" | "b" = draft.winner === draft.captainB ? "b" : "a";
  const queue = { a: draft.teamA.slice(1), b: draft.teamB.slice(1) };
  const turns: { captain: string; picks: string[] }[] = [];
  for (let t = 0; t < TURN_PATTERN.length; t++) {
    const side = t % 2 === 0 ? first : first === "a" ? "b" : "a";
    const picks = queue[side].splice(0, TURN_PATTERN[t]!);
    if (!picks.length) break;
    turns.push({ captain: side === "a" ? draft.captainA : draft.captainB, picks });
  }
  return turns;
}

function PickLog({ draft, name }: { draft: DraftView; name: (id: string | null) => string }) {
  const turns = draft.winner ? pickLog(draft) : [];
  if (!turns.length) return null;
  return (
    <ol className="space-y-0.5 text-xs text-muted" aria-label="Ordem do PICK">
      {turns.map((t, i) => (
        <li key={i} className="flex gap-2">
          <span className="w-4 text-right text-subtle tabular">{i + 1}.</span>
          <span>
            <span className="font-medium text-fg">{name(t.captain)}</span> pickou{" "}
            {t.picks.map((id, j) => (
              <span key={id}>
                {j > 0 && " e "}
                <span className="text-fg">{name(id)}</span>
              </span>
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}
