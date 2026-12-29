"use client";

import { Check, Clock, ExternalLink, Loader2, Scale, ThumbsDown, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { answerCaptainProposal } from "@/app/(app)/draft/actions";
import { localActionEnd, localActionStart } from "@/lib/local-action";
import { cn } from "@/lib/utils";
import type { CaptainProposalView } from "@/services/team-suggestion";
import type { PickInfo } from "@/lib/pick-types";
import { rankForElo } from "@/lib/ranks";
import { TeamDot } from "../mixes/badges";
import { useRanks } from "../players/levels-context";
import { PickRank } from "../players/rank-display";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import { Dialog, DialogContent } from "../ui/dialog";
import { WinProbability } from "./win-probability";

/**
 * Proposta de times para os capitães (regras, 7.1): os dois aceitando, os times ficam;
 * um recusando, segue o pedra, papel ou tesoura. Os outros 8 só acompanham.
 * Quando um capitão já aceitou, o outro vê isso em destaque (e o time dele primeiro).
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
  const [confirmRefuse, setConfirmRefuse] = useState(false);
  // Frase do botão de recusar: sorteada a cada vez que a janela abre (resenha).
  const [refuseLine, setRefuseLine] = useState(REFUSE_LINES[0]!);
  const openRefuse = () => {
    setRefuseLine(REFUSE_LINES[Math.floor(Math.random() * REFUSE_LINES.length)]!);
    setConfirmRefuse(true);
  };
  const answer = (agree: boolean) =>
    start(async () => {
      localActionStart();
      try {
        const r = await answerCaptainProposal(scheduleId, date, agree);
        if (r.ok) toast.success(r.message);
        else toast.error(r.message);
        setConfirmRefuse(false);
      } finally {
        localActionEnd();
      }
    });
  const captainA = proposal.teamA[0] ?? null;
  const captainB = proposal.teamB[0] ?? null;
  const nameA = `Time ${name(captainA)}`;
  const nameB = `Time ${name(captainB)}`;
  const mine = mySide === "a" ? proposal.answerA : mySide === "b" ? proposal.answerB : null;
  const otherCaptain = mySide === "a" ? captainB : mySide === "b" ? captainA : null;
  const otherAccepted = mySide === "a" ? proposal.answerB === true : mySide === "b" ? proposal.answerA === true : false;
  const deciding = !!mySide && mine !== true;
  const ranks = useRanks();
  const avgA = teamAvg(proposal.teamA, info);
  const avgB = teamAvg(proposal.teamB, info);
  const pct = Math.round(proposal.probA * 100);
  const teams = [
    { side: "A" as const, ids: proposal.teamA, ans: proposal.answerA, me: mySide === "a", title: nameA, avg: avgA },
    { side: "B" as const, ids: proposal.teamB, ans: proposal.answerB, me: mySide === "b", title: nameB, avg: avgB },
  ];
  // O capitão vê o time dele primeiro.
  if (mySide === "b") teams.reverse();
  const simulator = `/jogadores/simular?a=${proposal.teamA.join(",")}&b=${proposal.teamB.join(",")}`;

  return (
    <div className="space-y-4 p-4 sm:p-5">
      {deciding && otherAccepted ? (
        <div
          className="flex animate-glow items-center gap-3 rounded-lg border border-win/50 bg-win/10 p-3"
          role="status"
        >
          <Avatar name={name(otherCaptain)} src={avatar(otherCaptain)} size="md" />
          <p className="text-sm leading-snug">
            <b className="text-win">{name(otherCaptain)} aceitou estes times.</b>{" "}
            <span className="text-muted">Agora é com você: aceitando, os times fecham, sem PPT e sem PICK.</span>
          </p>
        </div>
      ) : (
        <p className="text-sm text-muted">
          A divisão mais perto de 50% × 50%, com cada capitão de um lado. Se os dois aceitarem, os times estão fechados;
          se um recusar, segue para o pedra, papel ou tesoura.
        </p>
      )}

      <WinProbability probA={proposal.probA} nameA={nameA} nameB={nameB} size="lg" />

      <div className="grid gap-3 sm:grid-cols-2">
        {teams.map(({ side, ids, ans, me, title, avg }) => (
          <div
            key={side}
            className={cn(
              "rounded-lg p-3",
              ans === true
                ? "border-2 border-win/70 bg-win/5"
                : me && deciding
                  ? "border-2 border-brand/70 bg-brand/5"
                  : "border border-border bg-surface-2/50",
            )}
          >
            <div className="flex items-center justify-between gap-2 text-sm font-semibold">
              <span className="flex min-w-0 items-center gap-2">
                <TeamDot side={side} /> <span className="truncate">{me ? `Seu time · ${title}` : title}</span>
              </span>
              {ans === true ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-win">
                  <Check className="size-3.5" /> Aceitou
                </span>
              ) : me ? (
                <span className="shrink-0 text-xs font-semibold text-brand">Falta você</span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs text-muted">
                  <Clock className="size-3.5" /> Aguardando
                </span>
              )}
            </div>
            {avg != null && (
              <div className="mt-0.5 text-xs text-muted">
                ELO médio <b className="text-fg tabular">{avg}</b>
                {ranks && ` · ${rankForElo(avg, ranks).name}`}
              </div>
            )}
            <ul className="mt-2 space-y-1.5">
              {byElo(ids, info).map((id) => (
                <li key={id} className="flex items-center gap-2 text-sm">
                  <Avatar name={name(id)} src={avatar(id)} size="xs" />
                  <span className="truncate">{name(id)}</span>
                  {id === ids[0] && <span className="text-xs text-subtle">capitão</span>}
                  {info[id] && (
                    <span className="ml-auto flex items-center gap-1.5">
                      {/* Com patentes: só a patente com a barrinha; sem patentes, o ELO como antes. */}
                      {ranks && info[id].elo > 0 ? (
                        <PickRank elo={info[id].elo} />
                      ) : (
                        <span className="text-xs text-muted tabular">{info[id].elo}</span>
                      )}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {mySide && (
        <Link
          href={simulator}
          className="flex items-center justify-center gap-1.5 text-sm font-semibold text-brand hover:underline"
        >
          <Scale className="size-4" aria-hidden /> Ver no simulador (mapas e duelos)
          <ExternalLink className="size-3.5" aria-hidden />
        </Link>
      )}

      {deciding ? (
        // Fixos embaixo da tela enquanto o capitão confere os times (celular).
        <div className="sticky bottom-0 z-10 -mx-4 grid grid-cols-2 gap-2 bg-gradient-to-t from-surface from-70% to-transparent px-4 pt-4 pb-3 sm:static sm:mx-0 sm:bg-none sm:p-0">
          <Button variant="primary" size="lg" disabled={pending} onClick={() => answer(true)}>
            {pending ? <Loader2 className="animate-spin" /> : <ThumbsUp />} Aceitar times
          </Button>
          <Button variant="secondary" size="lg" disabled={pending} onClick={openRefuse}>
            <ThumbsDown /> Recusar → PPT
          </Button>
        </div>
      ) : mySide ? (
        <p className="text-center text-sm">
          <b className="text-win">✓ Você aceitou.</b>{" "}
          <span className="text-muted">
            Aguardando <b className="text-fg">{name(otherCaptain)}</b> avaliar (recebeu aviso no celular).
          </span>
        </p>
      ) : (
        <p className="text-center text-sm text-muted">
          {proposal.answerA === true || proposal.answerB === true
            ? `${name(proposal.answerA === true ? captainA : captainB)} aceitou · aguardando ${name(proposal.answerA === true ? captainB : captainA)} responder a proposta…`
            : "Aguardando os capitães responderem a proposta…"}
        </p>
      )}

      <Dialog open={confirmRefuse} onOpenChange={(o) => !pending && setConfirmRefuse(o)}>
        <DialogContent
          // Espaço para o X de fechar ao lado do título.
          className="[&_h2]:pr-6"
          title={
            otherAccepted
              ? `O ${name(otherCaptain)} topou… e você vai amarelar? 🐔`
              : "Vai querer jogar ou vai ficar de frescura? 🤨"
          }
        >
          <p className="text-sm text-muted">
            {otherAccepted ? (
              <>
                <b className="text-fg">{name(otherCaptain)} já topou</b> esses times ({pct}% × {100 - pct}%
                {avgA != null && avgB != null ? `, ELO médio ${avgA} × ${avgB}` : ""}).{" "}
              </>
            ) : (
              <>
                A máquina fez {pct}% × {100 - pct}%
                {avgA != null && avgB != null ? ` (ELO médio ${avgA} × ${avgB})` : ""}.{" "}
              </>
            )}
            Recusando, a proposta vai pro lixo e é <b className="text-fg">pedra, papel ou tesoura</b> e PICK.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            <Button variant="primary" size="lg" disabled={pending} onClick={() => setConfirmRefuse(false)}>
              <Check /> {otherAccepted ? "Tá bom, não vou amarelar" : "Tá bom, vou rever os times"}
            </Button>
            <Button
              variant="outline"
              disabled={pending}
              className="border-loss/40 text-loss hover:text-loss"
              onClick={() => answer(false)}
            >
              {pending && <Loader2 className="animate-spin" />} {refuseLine}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/** Frases do botão de recusar (uma sorteada por vez). */
// Sempre com "→ PPT": deixa claro para onde vai quem recusa.
const REFUSE_LINES = [
  "Recusa aí, Guardiola de várzea! → PPT",
  "Recusar e assumir o B.O. → PPT",
  "SAI FORA, SÓ BAGRE 🐟 → PPT",
];

function teamAvg(ids: readonly string[], info: Record<string, PickInfo>) {
  const elos = ids.map((id) => info[id]?.elo).filter((e): e is number => typeof e === "number" && e > 0);
  return elos.length === ids.length && elos.length ? Math.round(elos.reduce((s, e) => s + e, 0) / elos.length) : null;
}

/** Do mais forte para o mais fraco (ELO), como no Simular times; só a exibição muda. */
export function byElo(ids: readonly string[], info: Record<string, PickInfo>) {
  return [...ids].sort((x, y) => (info[y]?.elo ?? 0) - (info[x]?.elo ?? 0));
}
