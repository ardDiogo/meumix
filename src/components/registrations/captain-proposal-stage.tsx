"use client";

import { Check, Clock, Loader2, ThumbsDown, ThumbsUp } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { answerCaptainProposal } from "@/app/(app)/draft/actions";
import { localActionEnd, localActionStart } from "@/lib/local-action";
import { cn } from "@/lib/utils";
import type { CaptainProposalView } from "@/services/team-suggestion";
import type { PickInfo } from "@/lib/pick-types";
import { TeamDot } from "../mixes/badges";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import { WinProbability } from "./win-probability";

/**
 * Proposta de times para os capitães (regras, 7.1): os dois aceitando, os times ficam;
 * um recusando, segue o pedra, papel ou tesoura. Os outros 8 só acompanham.
 */
export function CaptainProposalStage({
  scheduleId,
  date,
  proposal,
  name,
  avatar,
  mySide,
  info = {},
}: {
  scheduleId: string;
  date: string;
  proposal: CaptainProposalView;
  name: (id: string | null) => string;
  avatar: (id: string | null) => string | null;
  mySide: "a" | "b" | null;
  /** ELO de cada jogador: cada time vai do mais forte para o mais fraco. */
  info?: Record<string, PickInfo>;
}) {
  const [pending, start] = useTransition();
  const answer = (agree: boolean) =>
    start(async () => {
      localActionStart();
      try {
        const r = await answerCaptainProposal(scheduleId, date, agree);
        if (r.ok) toast.success(r.message);
        else toast.error(r.message);
      } finally {
        localActionEnd();
      }
    });
  const captainA = proposal.teamA[0] ?? null;
  const captainB = proposal.teamB[0] ?? null;
  const nameA = `Time ${name(captainA)}`;
  const nameB = `Time ${name(captainB)}`;
  const mine = mySide === "a" ? proposal.answerA : mySide === "b" ? proposal.answerB : null;

  return (
    <div className="space-y-4 p-4 sm:p-5">
      <p className="text-sm text-muted">
        A divisão mais perto de 50% × 50%, com cada capitão de um lado. Se os dois aceitarem, os times estão fechados;
        se um recusar, segue para o pedra, papel ou tesoura.
      </p>

      <WinProbability probA={proposal.probA} nameA={nameA} nameB={nameB} size="lg" />

      <div className="grid gap-3 sm:grid-cols-2">
        {(
          [
            ["A", proposal.teamA, proposal.answerA, mySide === "a"],
            ["B", proposal.teamB, proposal.answerB, mySide === "b"],
          ] as const
        ).map(([side, ids, ans, me]) => (
          <div
            key={side}
            className={cn("rounded-lg border p-3", me ? "border-brand/50 bg-brand/5" : "border-border bg-surface-2/50")}
          >
            <div className="mb-2 flex items-center justify-between gap-2 text-sm font-semibold">
              <span className="flex min-w-0 items-center gap-2">
                <TeamDot side={side} /> <span className="truncate">{side === "A" ? nameA : nameB}</span>
              </span>
              <AnswerTag answer={ans} />
            </div>
            <ul className="space-y-1.5">
              {byElo(ids, info).map((id) => (
                <li key={id} className="flex items-center gap-2 text-sm">
                  <Avatar name={name(id)} src={avatar(id)} size="xs" />
                  <span className="truncate">{name(id)}</span>
                  {id === ids[0] && <span className="text-xs text-subtle">capitão</span>}
                  {info[id] && <span className="ml-auto text-xs text-muted tabular">{info[id].elo}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {mySide ? (
        mine === true ? (
          <p className="text-center text-sm text-muted">Você aceitou. Aguardando o outro capitão…</p>
        ) : (
          <div className="space-y-2">
            <p className="text-center text-sm text-muted">Você é capitão. Aceita esses times?</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="primary" size="lg" disabled={pending} onClick={() => answer(true)}>
                {pending ? <Loader2 className="animate-spin" /> : <ThumbsUp />} Aceitar
              </Button>
              <Button
                variant="secondary"
                size="lg"
                disabled={pending}
                onClick={() =>
                  confirm("Recusar a proposta? O mix segue para o pedra, papel ou tesoura.") && answer(false)
                }
              >
                <ThumbsDown /> Recusar
              </Button>
            </div>
          </div>
        )
      ) : (
        <p className="text-center text-sm text-muted">Aguardando os capitães responderem a proposta…</p>
      )}
    </div>
  );
}

function AnswerTag({ answer }: { answer: boolean | null }) {
  return answer === true ? (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-win">
      <Check className="size-3.5" /> Aceitou
    </span>
  ) : (
    <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted">
      <Clock className="size-3.5" /> Aguardando
    </span>
  );
}

/** Do mais forte para o mais fraco (ELO), como no Simular times; só a exibição muda. */
export function byElo(ids: readonly string[], info: Record<string, PickInfo>) {
  return [...ids].sort((x, y) => (info[y]?.elo ?? 0) - (info[x]?.elo ?? 0));
}
