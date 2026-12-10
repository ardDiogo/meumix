"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import {
  Check,
  Crown,
  Info,
  Loader2,
  LogOut,
  Map as MapIcon,
  Scale,
  ThumbsDown,
  ThumbsUp,
  Vote,
  X,
} from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { submitCaptainVotes, submitMapVotes } from "@/app/(app)/inscricoes/actions";
import { voteSuggestion } from "@/app/(app)/inscricoes/suggestion-actions";
import { CAPTAIN_VOTES_PER_PLAYER, MAP_VOTES_PER_PLAYER } from "@/lib/mix-rules";
import { cn } from "@/lib/utils";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import { MapIcon as MapEmblem } from "@/components/maps/map-icon";
import { LeaveMixDialog, type LeaveRules } from "./leave-mix-dialog";
import type { MapId } from "@/types/domain";

type Step = "suggestion" | "captains" | "maps" | "done";

export interface DialogSuggestion {
  teamA: string[];
  teamB: string[];
  probA: number;
  myVote: boolean | null;
}

/**
 * Votação de capitães e mapas (docs/regras-do-mix.md, seções 3, 4 e 8).
 * Com `mandatory`, a janela abre sozinha e não pode ser fechada enquanto
 * houver votação pendente.
 */
export function VoteDialog({
  scheduleId,
  date,
  maps,
  candidates,
  myMaps,
  myCaptains,
  captainsLocked,
  mandatory,
  mapsClosed = false,
  suggestion = null,
  leave = null,
}: {
  scheduleId: string;
  date: string;
  maps: { id: string; name: string }[];
  candidates: { userId: string; displayName: string; avatarUrl?: string | null }[];
  myMaps: string[];
  myCaptains: string[];
  /** A disputa de capitães começou: votos de capitão encerrados (pula para mapas). */
  captainsLocked: boolean;
  mandatory: boolean;
  /** Votação de mapas encerrada (desempate aberto ou encerrada pelo admin): não cobra o voto de mapas. */
  mapsClosed?: boolean;
  /** Sugestão de times em votação (nomes já resolvidos): é a 1ª etapa. */
  suggestion?: DialogSuggestion | null;
  /** Regras da saída: com elas, quem não vai jogar acha o caminho para sair (depois de votar). */
  leave?: LeaveRules | null;
}) {
  const pendingSuggestion = !!suggestion && suggestion.myVote === null;
  // Com a sugestão em votação, capitães só se ela for recusada.
  const captainsOff = captainsLocked || !!suggestion;
  const pendingCaptains = !captainsOff && myCaptains.length === 0 && candidates.length > 0;
  const pendingMaps = !mapsClosed && myMaps.length !== MAP_VOTES_PER_PLAYER;
  const firstStep: Step = pendingSuggestion
    ? "suggestion"
    : pendingCaptains
      ? "captains"
      : pendingMaps || captainsOff
        ? "maps"
        : "captains";
  const locked = mandatory && (pendingSuggestion || pendingCaptains || pendingMaps);
  const steps: Step[] = [
    ...(suggestion ? (["suggestion"] as const) : []),
    ...(captainsOff ? [] : (["captains"] as const)),
    "maps",
    "done",
  ];

  const [open, setOpen] = useState(locked);
  // A lista fechou (10 classificados) com a página já aberta: abre a votação na hora.
  const [wasLocked, setWasLocked] = useState(locked);
  if (locked !== wasLocked) {
    setWasLocked(locked);
    if (locked) setOpen(true);
  }
  const [step, setStep] = useState<Step>(firstStep);
  const [captains, setCaptains] = useState<string[]>(myCaptains);
  const [chosenMaps, setChosenMaps] = useState<string[]>(myMaps);
  // Sequencial (capitães antes de mapas): o que falta votar mudou com a página aberta (ex.: a
  // janela abriu sem ninguém para votar e a lista encheu depois): volta para a 1ª etapa pendente.
  const pendingKey = `${pendingSuggestion}|${pendingCaptains}|${pendingMaps}|${captainsOff}`;
  const [seenKey, setSeenKey] = useState(pendingKey);
  if (pendingKey !== seenKey) {
    setSeenKey(pendingKey);
    if (pendingSuggestion || pendingCaptains || pendingMaps) {
      setStep(firstStep);
      if (pendingCaptains) setCaptains(myCaptains);
    }
  }
  const [saving, start] = useTransition();
  const [leaveAt, setLeaveAt] = useState<number | null>(null);

  const toggle = (list: string[], id: string, max: number) =>
    list.includes(id) ? list.filter((x) => x !== id) : list.length < max ? [...list, id] : list;

  const voteOnSuggestion = (agree: boolean) =>
    start(async () => {
      const r = await voteSuggestion(scheduleId, date, agree);
      if (!r.ok) return void toast.error(r.message);
      toast.success(r.message);
      setStep(pendingMaps ? "maps" : "done");
    });

  const save = () =>
    start(async () => {
      if (step === "captains") {
        const r = await submitCaptainVotes(scheduleId, date, captains);
        if (!r.ok) return void toast.error(r.message);
        toast.success(r.message);
        setStep(pendingMaps ? "maps" : "done");
      } else if (step === "maps") {
        const r = await submitMapVotes(scheduleId, date, chosenMaps);
        // O servidor pede os capitães antes dos mapas: leva direto para a etapa de capitães.
        if (!r.ok && !captainsOff && r.message.startsWith("Vote primeiro nos capitães")) {
          toast.error(r.message);
          return void setStep("captains");
        }
        if (!r.ok) return void toast.error(r.message);
        toast.success(r.message);
        setStep("done");
      }
    });

  const canClose = !locked || step === "done";

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => (o || canClose) && setOpen(o)}>
      <DialogPrimitive.Trigger asChild>
        <Button variant={pendingSuggestion || pendingCaptains || pendingMaps ? "outline" : "ghost"} size="sm">
          <Vote /> {pendingSuggestion || pendingCaptains || pendingMaps ? "Votar" : "Alterar votos"}
        </Button>
      </DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/75 data-[state=open]:animate-fade-in" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => !canClose && e.preventDefault()}
          onPointerDownOutside={(e) => !canClose && e.preventDefault()}
          className="fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 flex-col rounded-lg border border-border bg-surface shadow-2xl focus:outline-none data-[state=open]:animate-fade-in"
        >
          <div className="border-b border-border p-5 pb-4">
            <DialogPrimitive.Title className="font-display text-lg font-bold">Votações do mix</DialogPrimitive.Title>
            <ol className="mt-3 flex items-center gap-2 text-xs font-semibold tracking-wide uppercase">
              {steps.map((s, i) => (
                <li key={s} className={cn("flex items-center gap-2", step === s ? "text-brand" : "text-subtle")}>
                  {i > 0 && <span className="h-px w-4 bg-border" aria-hidden />}
                  {s === "suggestion" ? "Times" : s === "captains" ? "Capitães" : s === "maps" ? "Mapas" : "Concluído"}
                </li>
              ))}
            </ol>
            {locked && step !== "done" && (
              <p className="mt-3 text-xs text-muted">
                Os 10 classificados estão definidos. Conclua suas votações para seguir para a seleção de equipes.
              </p>
            )}
            {canClose && (
              <DialogPrimitive.Close className="absolute top-3 right-3 rounded-md p-1.5 text-muted hover:bg-surface-2 hover:text-fg">
                <X className="size-4" />
                <span className="sr-only">Fechar</span>
              </DialogPrimitive.Close>
            )}
          </div>

          <div className="overflow-y-auto p-5">
            {step === "suggestion" && suggestion && (
              <div className="space-y-4">
                <p className="flex items-center gap-2 text-sm text-muted">
                  <Scale className="size-4 text-brand" /> Os times abaixo foram balanceados pelo nível e desempenho.
                  Você concorda com a divisão?
                </p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(
                    [
                      ["A", suggestion.teamA, suggestion.probA],
                      ["B", suggestion.teamB, 1 - suggestion.probA],
                    ] as const
                  ).map(([side, team, prob]) => (
                    <div key={side} className="rounded-md border border-border bg-surface-2 p-3 text-sm">
                      <div className="mb-1.5 flex justify-between font-semibold">
                        <span className={side === "A" ? "text-team-a" : "text-team-b"}>Time {team[0]}</span>
                        <span className="text-xs text-muted">{Math.round(prob * 100)}%</span>
                      </div>
                      <ul className="space-y-0.5 text-muted">
                        {team.map((n) => (
                          <li key={n} className="truncate">
                            {n}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button variant="primary" disabled={saving} onClick={() => voteOnSuggestion(true)}>
                    {saving ? <Loader2 className="animate-spin" /> : <ThumbsUp />} Concordo
                  </Button>
                  <Button variant="secondary" disabled={saving} onClick={() => voteOnSuggestion(false)}>
                    <ThumbsDown /> Não concordo
                  </Button>
                </div>
              </div>
            )}
            {step === "captains" && (
              <>
                <p className="mb-3 flex items-center gap-2 text-sm text-muted">
                  <Crown className="size-4 text-brand" /> Escolha até {CAPTAIN_VOTES_PER_PLAYER} capitães (
                  {captains.length}/{CAPTAIN_VOTES_PER_PLAYER})
                </p>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {candidates.map((c) => {
                    const active = captains.includes(c.userId);
                    return (
                      <li key={c.userId}>
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => setCaptains((l) => toggle(l, c.userId, CAPTAIN_VOTES_PER_PLAYER))}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-md border px-3 py-2 text-left text-sm transition-colors",
                            active
                              ? "border-brand bg-brand/10"
                              : "border-border bg-surface-2 hover:border-border-strong",
                          )}
                        >
                          <Avatar name={c.displayName} src={c.avatarUrl} size="xs" />
                          <span className="flex-1 truncate font-medium">{c.displayName}</span>
                          {active && <Check className="size-4 text-brand" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            {step === "maps" && (
              <>
                <p className="mb-3 flex items-center gap-2 text-sm text-muted">
                  <MapIcon className="size-4 text-brand" /> Escolha exatamente {MAP_VOTES_PER_PLAYER} mapas (
                  {chosenMaps.length}/{MAP_VOTES_PER_PLAYER})
                </p>
                <ul className="grid grid-cols-2 gap-1.5">
                  {maps.map((m) => {
                    const active = chosenMaps.includes(m.id);
                    return (
                      <li key={m.id}>
                        <button
                          type="button"
                          aria-pressed={active}
                          onClick={() => setChosenMaps((l) => toggle(l, m.id, MAP_VOTES_PER_PLAYER))}
                          className={cn(
                            "flex h-10 w-full items-center justify-between rounded-md border px-3 text-sm font-medium transition-colors",
                            active
                              ? "border-brand bg-brand/10 text-fg"
                              : "border-border bg-surface-2 text-muted hover:border-border-strong hover:text-fg",
                          )}
                        >
                          <span className="flex items-center gap-2">
                            <MapEmblem id={m.id as MapId} size={20} />
                            {m.name}
                          </span>
                          {active && <Check className="size-4 text-brand" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}

            {step === "done" && (
              <div className="py-6 text-center">
                <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-win/15 text-win">
                  <Check className="size-5" />
                </div>
                <p className="font-medium">Votações concluídas!</p>
                <p className="mt-1 text-sm text-muted">
                  Você pode alterar seus votos até a seleção de equipes começar.
                </p>
                {leave && (
                  <div className="mt-4 border-t border-border pt-3 text-center text-sm">
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        setLeaveAt(Date.now());
                      }}
                      className="inline-flex items-center gap-1.5 font-semibold text-loss underline decoration-loss/40 underline-offset-4 hover:decoration-loss"
                    >
                      <LogOut className="size-3.5" aria-hidden /> Não vou poder jogar: sair do mix
                    </button>
                  </div>
                )}
              </div>
            )}
            {/* Com a lista fechada, o classificado só sai depois de votar (docs/regras-do-mix.md, seção 8). */}
            {leave && locked && step !== "done" && (
              <div className="mt-4 flex gap-2 rounded-md border border-border bg-surface-2 p-3 text-xs text-muted">
                <Info className="mt-0.5 size-4 shrink-0 text-brand" aria-hidden />
                <p>
                  <b className="text-fg">Não vai poder jogar?</b> Conclua as votações primeiro. Depois a janela libera a
                  saída do mix.
                </p>
              </div>
            )}
          </div>

          <div className="flex gap-2 border-t border-border p-4">
            {step === "done" ? (
              <>
                <Button variant="secondary" className="flex-1" onClick={() => setStep(steps[0]!)}>
                  Rever votos
                </Button>
                <Button variant="primary" className="flex-1" onClick={() => setOpen(false)}>
                  Fechar
                </Button>
              </>
            ) : step === "suggestion" ? (
              !pendingSuggestion && (
                <Button variant="ghost" className="flex-1" onClick={() => setStep("maps")} disabled={saving}>
                  Pular
                </Button>
              )
            ) : (
              <>
                {step === "maps" && steps[0] !== "maps" && (
                  <Button variant="secondary" onClick={() => setStep(steps[0]!)} disabled={saving}>
                    Voltar
                  </Button>
                )}
                <Button
                  variant="primary"
                  className="flex-1"
                  disabled={
                    saving || (step === "captains" ? captains.length === 0 : chosenMaps.length !== MAP_VOTES_PER_PLAYER)
                  }
                  onClick={save}
                >
                  {saving && <Loader2 className="animate-spin" />}
                  {step === "captains" ? "Confirmar capitães" : "Confirmar mapas"}
                </Button>
                {step === "captains" && !pendingCaptains && (
                  <Button variant="ghost" onClick={() => setStep("maps")} disabled={saving}>
                    Pular
                  </Button>
                )}
              </>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
      {leave && (
        <LeaveMixDialog
          scheduleId={scheduleId}
          date={date}
          rules={leave}
          now={leaveAt ?? 0}
          open={leaveAt !== null}
          onOpenChange={(o) => !o && setLeaveAt(null)}
        />
      )}
    </DialogPrimitive.Root>
  );
}
