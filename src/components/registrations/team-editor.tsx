"use client";

import { ArrowLeftRight, GripVertical, Loader2, Undo2 } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { setTeams } from "@/app/(app)/draft/actions";
import { localActionEnd, localActionStart } from "@/lib/local-action";
import { teamEditChanges } from "@/lib/team-edit";
import type { PickInfo } from "@/lib/pick-types";
import { cn } from "@/lib/utils";
import type { DraftView } from "@/services/mix-events";
import { TeamDot } from "../mixes/badges";
import { LevelBadge } from "../players/level-badge";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";

/** Evento que abre a edição de times no painel da seleção (vem do ⋯ do topo do mix). */
export const EDIT_TEAMS_EVENT = "meumix:editar-times";

/** Botão discreto no ⋯ do topo do mix: desce até os times e abre a edição. */
export function EditTeamsButton() {
  return (
    <Button variant="ghost" size="sm" onClick={() => window.dispatchEvent(new Event(EDIT_TEAMS_EVENT))}>
      <ArrowLeftRight /> Editar times
    </Button>
  );
}

type Teams = { a: string[]; b: string[] };
type Side = keyof Teams;

/** ELO médio do time (dos jogadores com ELO conhecido). */
function average(team: string[], info: Record<string, PickInfo>) {
  const elos = team.map((id) => info[id]?.elo ?? 0).filter((e) => e > 0);
  return elos.length ? Math.round(elos.reduce((s, e) => s + e, 0) / elos.length) : null;
}

/**
 * Admin muda os times já tirados arrastando: soltar na área do outro time muda o jogador de
 * lado; soltar em cima de alguém do outro time troca os dois. O botão ⇄ de cada linha faz o
 * mesmo sem arrastar. O capitão fica fixo. Nada vale até salvar (src/app/(app)/draft/actions.ts).
 */
export function TeamEditor({
  scheduleId,
  date,
  draft,
  name,
  avatar,
  info,
  onClose,
}: {
  scheduleId: string;
  date: string;
  draft: DraftView;
  name: (id: string | null) => string;
  avatar: (id: string | null) => string | null;
  info: Record<string, PickInfo>;
  onClose: () => void;
}) {
  const [base] = useState<Teams>(() => ({ a: draft.teamA, b: draft.teamB }));
  const [teams, setTeamsState] = useState<Teams>(base);
  const [history, setHistory] = useState<Teams[]>([]);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; dx: number; dy: number; w: number } | null>(
    null,
  );
  const [hover, setHover] = useState<{ side: Side; player: string | null } | null>(null);
  const start = useRef<{ id: string; x: number; y: number; dx: number; dy: number; w: number } | null>(null);
  const [pending, run] = useTransition();
  const captains = new Set([draft.captainA, draft.captainB]);
  const sideOf = (id: string, t: Teams = teams): Side => (t.a.includes(id) ? "a" : "b");
  const moves = teamEditChanges(base, teams);
  const uneven = teams.a.length !== teams.b.length;

  function apply(id: string, to: Side, swapWith: string | null) {
    const from = sideOf(id);
    if (captains.has(id)) return;
    const next: Teams = { a: [...teams.a], b: [...teams.b] };
    if (swapWith && !captains.has(swapWith) && sideOf(swapWith) !== from) {
      next[from][next[from].indexOf(id)] = swapWith;
      next[to][next[to].indexOf(swapWith)] = id;
    } else if (to !== from) {
      next[from] = next[from].filter((x) => x !== id);
      next[to] = [...next[to], id];
    } else return;
    setHistory((h) => [...h, teams]);
    setTeamsState(next);
  }

  // Onde o ponteiro está: o time (data-side) e, se for o caso, o jogador (data-player) embaixo.
  function target(x: number, y: number, id: string) {
    const el = document.elementFromPoint(x, y);
    const side = el?.closest<HTMLElement>("[data-side]")?.dataset.side as Side | undefined;
    if (!side || side === sideOf(id)) return null;
    const player = el?.closest<HTMLElement>("[data-player]")?.dataset.player ?? null;
    return { side, player: player && !captains.has(player) ? player : null };
  }

  useEffect(() => {
    function move(e: PointerEvent) {
      const s = start.current;
      if (!s) return;
      if (!drag && Math.hypot(e.clientX - s.x, e.clientY - s.y) < 6) return;
      setDrag({ ...s, x: e.clientX, y: e.clientY });
      setHover(target(e.clientX, e.clientY, s.id));
    }
    function end(e: PointerEvent) {
      const s = start.current;
      start.current = null;
      if (s && drag) {
        const t = target(e.clientX, e.clientY, s.id);
        if (t) apply(s.id, t.side, t.player);
      }
      setDrag(null);
      setHover(null);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
    };
  });

  function save() {
    run(async () => {
      localActionStart();
      try {
        const r = await setTeams(scheduleId, date, teams.a, teams.b, base);
        if (r.ok) {
          toast.success(r.message);
          onClose();
        } else toast.error(r.message);
      } finally {
        localActionEnd();
      }
    });
  }

  const summary = uneven
    ? `Times com tamanhos diferentes (${teams.a.length} × ${teams.b.length}): mova mais alguém para salvar.`
    : moves.length
      ? `${moves.length} ${moves.length > 1 ? "jogadores mudaram" : "jogador mudou"} de time.`
      : "Arraste um jogador para o outro time, ou solte em cima de alguém para trocar os dois.";

  return (
    <div className="space-y-3 p-4">
      <div className="rounded-lg border border-brand/40 bg-brand/5 px-3 py-2 text-sm">
        <b className="text-brand">Editando os times.</b> Arraste para o outro time ou use{" "}
        <ArrowLeftRight className="inline size-3.5 align-[-2px]" aria-label="o botão de trocar" />. O capitão fica fixo.
        Ao salvar, vale na hora: o bolão é zerado e reaberto.
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {(["a", "b"] as const).map((side) => {
          const team = teams[side];
          const captain = side === "a" ? draft.captainA : draft.captainB;
          const avg = average(team, info);
          return (
            <div
              key={side}
              data-side={side}
              className={cn(
                "rounded-lg border p-3 transition-colors",
                hover?.side === side ? "border-brand bg-brand/5" : "border-border",
              )}
            >
              <div className="mb-2 flex items-center gap-2">
                <TeamDot side={side === "a" ? "A" : "B"} />
                <span className="truncate font-display text-sm font-semibold uppercase">Time {name(captain)}</span>
                <span className="ml-auto shrink-0 text-[11px] text-muted tabular">
                  {team.length} · ELO médio <b className="text-xs text-fg">{avg?.toLocaleString("pt-BR") ?? "—"}</b>
                </span>
              </div>
              <ol className="min-h-24 space-y-1">
                {team.map((id) => {
                  const isCaptain = captains.has(id);
                  const moved = sideOf(id, base) !== side;
                  const elo = info[id]?.elo;
                  return (
                    <li
                      key={id}
                      data-player={id}
                      onPointerDown={(e) => {
                        if (isCaptain || e.button > 0 || (e.target as HTMLElement).closest("button")) return;
                        const r = e.currentTarget.getBoundingClientRect();
                        start.current = {
                          id,
                          x: e.clientX,
                          y: e.clientY,
                          dx: e.clientX - r.left,
                          dy: e.clientY - r.top,
                          w: r.width,
                        };
                      }}
                      className={cn(
                        "flex touch-none items-center gap-2 rounded-md border bg-surface-2/60 px-2 py-1.5 text-sm select-none",
                        isCaptain ? "border-transparent" : "cursor-grab border-transparent hover:border-border",
                        moved && "border-brand/40",
                        hover?.player === id && "border-brand ring-1 ring-brand",
                        drag?.id === id && "opacity-30",
                      )}
                    >
                      <GripVertical className={cn("size-4 shrink-0 text-subtle", isCaptain && "invisible")} />
                      <Avatar name={name(id)} src={avatar(id)} size="xs" />
                      <span className="min-w-0 flex-1 truncate">
                        {name(id)}
                        {isCaptain && (
                          <span className="ml-1.5 rounded border border-brand/40 bg-brand/10 px-1 text-[9px] font-bold text-brand uppercase">
                            Capitão
                          </span>
                        )}
                      </span>
                      {elo ? (
                        <>
                          <LevelBadge elo={elo} />
                          <span className="w-11 text-right font-semibold tabular">{elo.toLocaleString("pt-BR")}</span>
                        </>
                      ) : (
                        <span className="w-11 text-right text-xs text-subtle">—</span>
                      )}
                      {!isCaptain && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="size-8 shrink-0 p-0"
                          aria-label={`Passar ${name(id)} para o outro time`}
                          onClick={() => apply(id, side === "a" ? "b" : "a", null)}
                        >
                          <ArrowLeftRight />
                        </Button>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <p className={cn("text-sm", uneven ? "text-loss" : "text-muted")}>{summary}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!history.length || pending}
            onClick={() => {
              setTeamsState(history[history.length - 1]!);
              setHistory((h) => h.slice(0, -1));
            }}
          >
            <Undo2 /> Desfazer
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={pending} onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            disabled={pending || uneven || !moves.length}
            onClick={() => {
              const lines = moves.map(
                (m) =>
                  `• ${name(m.id)}: Time ${name(m.from === "A" ? draft.captainA : draft.captainB)} → Time ${name(m.to === "A" ? draft.captainA : draft.captainB)}`,
              );
              if (
                confirm(
                  `Salvar os times novos?\n\n${lines.join("\n")}\n\nVale na hora: o bolão é zerado e reaberto, e todos são avisados.`,
                )
              )
                save();
            }}
          >
            {pending && <Loader2 className="animate-spin" />} Salvar times
          </Button>
        </div>
      </div>

      {drag && (
        <div
          className="pointer-events-none fixed z-50 flex items-center gap-2 rounded-md border border-brand bg-surface px-2 py-1.5 text-sm shadow-xl"
          style={{ left: drag.x - drag.dx, top: drag.y - drag.dy, width: drag.w }}
          aria-hidden
        >
          <GripVertical className="size-4 text-subtle" />
          <Avatar name={name(drag.id)} src={avatar(drag.id)} size="xs" />
          <span className="flex-1 truncate">{name(drag.id)}</span>
        </div>
      )}
    </div>
  );
}
