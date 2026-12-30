"use client";

import {
  ArrowDown,
  ArrowUp,
  Crown,
  FlaskConical,
  Play,
  RotateCcw,
  Scale,
  Shuffle,
  Undo2,
  Wand2,
  X,
} from "lucide-react";
import { useState } from "react";
import { averageChance, balanceByPots } from "@/lib/championship-balance";
import { snakeSlot } from "@/lib/championship-draft";
import { cn } from "@/lib/utils";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader } from "../ui/card";
import type { BoardPlayer, BoardTeam } from "./draft-board";
import { TeamLogo } from "./team-logo";

type SimPick = { teamId: string; userId: string; pot: number; auto: boolean };

const shuffle = <T,>(list: T[]) => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
};

/**
 * Simulação do draft, só na tela: ordem dos capitães, escolhas em serpentina e o
 * último do pote indo sozinho, como no draft de verdade. Nada é gravado: recarregar a
 * página ou "Reiniciar" apaga tudo.
 */
export function DraftSimulator({
  teams,
  players,
  potCount,
  elos,
  issues,
  strengths = {},
}: {
  teams: BoardTeam[];
  players: BoardPlayer[];
  potCount: number;
  /** ELO na liga por jogador (para a média de cada time). */
  elos: Record<string, number>;
  /** O que falta (capitães, potes): com pendência, a simulação não abre. */
  issues: string[];
  /** Força de cada jogador, a mesma do balanceamento do mix (para o 50% × 50%). */
  strengths?: Record<string, number>;
}) {
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState(() => teams.map((t) => t.id));
  const [started, setStarted] = useState(false);
  const [picks, setPicks] = useState<SimPick[]>([]);

  const teamById = new Map(teams.map((t) => [t.id, t]));
  const playerById = new Map(players.map((p) => [p.userId, p]));
  const captains = new Set(teams.map((t) => t.captainId).filter(Boolean));
  const pool = players.filter((p) => !captains.has(p.userId));
  const total = teams.length * potCount;
  const taken = new Set(picks.map((p) => p.userId));
  const available = (pot: number) => pool.filter((p) => p.pot === pot && !taken.has(p.userId));
  const next = started && picks.length < total ? snakeSlot(picks.length + 1, order) : null;

  /** Acrescenta a escolha e, se sobrar um só no pote da vez, ele vai sozinho (como no draft real). */
  const withAuto = (list: SimPick[]) => {
    const out = [...list];
    for (;;) {
      if (out.length >= total) break;
      const slot = snakeSlot(out.length + 1, order);
      const used = new Set(out.map((p) => p.userId));
      const left = pool.filter((p) => p.pot === slot.pot && !used.has(p.userId));
      if (left.length !== 1) break;
      out.push({ teamId: slot.teamId, userId: left[0]!.userId, pot: slot.pot, auto: true });
    }
    return out;
  };

  const pick = (userId: string) => {
    if (!next) return;
    setPicks(withAuto([...picks, { teamId: next.teamId, userId, pot: next.pot, auto: false }]));
  };

  const undo = () => {
    const out = [...picks];
    while (out.length && out[out.length - 1]!.auto) out.pop();
    out.pop();
    setPicks(out);
  };

  const fillRandom = () => {
    let out = [...picks];
    while (out.length < total) {
      const slot = snakeSlot(out.length + 1, order);
      const used = new Set(out.map((p) => p.userId));
      const left = pool.filter((p) => p.pot === slot.pot && !used.has(p.userId));
      if (!left.length) break;
      out = withAuto([
        ...out,
        { teamId: slot.teamId, userId: shuffle(left)[0]!.userId, pot: slot.pot, auto: left.length === 1 },
      ]);
    }
    setPicks(out);
  };

  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= order.length) return;
    const a = [...order];
    [a[i], a[j]] = [a[j]!, a[i]!];
    setOrder(a);
  };

  const hasStrength = Object.keys(strengths).length > 0;
  const strengthOf = (id: string | null | undefined) => (id ? (strengths[id] ?? 0) : 0);

  /** Times equilibrados (50% × 50% entre todos), um jogador de cada pote por time, na ordem da serpentina. */
  const balance = () => {
    const pots = Array.from({ length: potCount }, (_, k) =>
      pool.filter((p) => p.pot === k + 1).map((p) => ({ id: p.userId, strength: strengthOf(p.userId) })),
    );
    const r = balanceByPots(
      order.map((id) => ({ id, captain: strengthOf(teamById.get(id)?.captainId) })),
      pots,
    );
    if (!r) return;
    setStarted(true);
    setPicks(
      Array.from({ length: total }, (_, k) => {
        const slot = snakeSlot(k + 1, order);
        return { teamId: slot.teamId, userId: r.rosters[slot.teamId]![slot.pot - 1]!, pot: slot.pot, auto: false };
      }),
    );
  };

  /** Chance média de cada time contra os outros (mesma conta do mix); só com os elencos completos. */
  const chances =
    hasStrength && picks.length === total
      ? averageChance(
          Object.fromEntries(
            order.map((id) => [
              id,
              strengthOf(teamById.get(id)?.captainId) +
                picks.filter((p) => p.teamId === id).reduce((s, p) => s + strengthOf(p.userId), 0),
            ]),
          ),
        )
      : null;

  const reset = () => {
    setPicks([]);
    setStarted(false);
  };

  const avgElo = (teamId: string) => {
    const t = teamById.get(teamId);
    const ids = [t?.captainId, ...picks.filter((p) => p.teamId === teamId).map((p) => p.userId)].filter(
      (x): x is string => !!x && elos[x] != null,
    );
    return ids.length ? Math.round(ids.reduce((s, id) => s + elos[id]!, 0) / ids.length) : null;
  };

  if (!open)
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 font-display font-bold">
              <FlaskConical className="size-4 text-brand" aria-hidden /> Simular o draft
            </div>
            <p className="text-sm text-muted">
              {issues.length
                ? "Para simular, os capitães e os potes precisam estar completos."
                : "Teste a ordem e as escolhas antes do draft de verdade. Fica só na sua tela: nada é gravado."}
            </p>
          </div>
          <Button variant="outline" disabled={issues.length > 0} onClick={() => setOpen(true)}>
            <FlaskConical /> Simular draft
          </Button>
        </CardContent>
      </Card>
    );

  return (
    <Card className="border-dashed border-brand/50">
      <CardHeader
        title="Simulação do draft"
        description="Só na sua tela: nada é gravado e ninguém mais vê. Recarregar a página apaga a simulação."
        action={
          <Button variant="ghost" size="sm" onClick={() => setOpen(false)} aria-label="Fechar a simulação">
            <X />
          </Button>
        }
      />
      <CardContent className="space-y-4">
        {/* Ordem */}
        {!started ? (
          <div className="space-y-3">
            <div className="text-sm text-muted">
              Defina a ordem de escolha (no draft real, sai da adedonha). Pote ímpar segue a ordem; pote par volta.
            </div>
            <ol className="flex flex-wrap gap-2">
              {order.map((id, i) => {
                const t = teamById.get(id)!;
                return (
                  <li
                    key={id}
                    className="flex items-center gap-1.5 rounded-md border border-border bg-surface-2 py-1 pr-1 pl-3 text-sm"
                  >
                    <span className="font-display font-bold text-brand">{i + 1}º</span>
                    <TeamLogo team={t} size={20} />
                    <span className="max-w-32 truncate font-semibold">{t.name}</span>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-7 px-0"
                      disabled={i === 0}
                      onClick={() => move(i, -1)}
                      aria-label={`Subir ${t.name}`}
                    >
                      <ArrowUp />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="size-7 px-0"
                      disabled={i === order.length - 1}
                      onClick={() => move(i, 1)}
                      aria-label={`Descer ${t.name}`}
                    >
                      <ArrowDown />
                    </Button>
                  </li>
                );
              })}
            </ol>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={() => setOrder(shuffle(order))}>
                <Shuffle /> Sortear ordem
              </Button>
              <Button variant="outline" size="sm" disabled={!hasStrength} onClick={balance}>
                <Scale /> Balancear (50% × 50%)
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setStarted(true);
                  setPicks(withAuto([]));
                }}
              >
                <Play /> Começar simulação
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-semibold tracking-wider text-muted uppercase">
                {next ? `Escolha ${picks.length + 1} de ${total} · Pote ${next.pot}` : "Simulação concluída"}
              </div>
              <div className="mt-0.5 flex items-center gap-2 font-display text-lg font-bold">
                {next ? (
                  <>
                    Vez do <TeamLogo team={teamById.get(next.teamId)!} size={24} />
                    <span className="truncate">{teamById.get(next.teamId)!.name}</span>
                  </>
                ) : (
                  "Elencos da simulação formados."
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {next && (
                <Button variant="outline" size="sm" onClick={fillRandom}>
                  <Wand2 /> Completar aleatório
                </Button>
              )}
              <Button variant="outline" size="sm" disabled={!hasStrength} onClick={balance}>
                <Scale /> Balancear (50% × 50%)
              </Button>
              <Button variant="outline" size="sm" disabled={!picks.some((p) => !p.auto)} onClick={undo}>
                <Undo2 /> Desfazer
              </Button>
              <Button variant="ghost" size="sm" onClick={reset}>
                <RotateCcw /> Reiniciar
              </Button>
            </div>
          </div>
        )}

        {started && (
          <>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
              <div
                className="h-full rounded-full bg-brand transition-all"
                style={{ width: `${(picks.length / total) * 100}%` }}
              />
            </div>

            {/* Pote da vez */}
            {next && (
              <div>
                <div className="mb-2 text-xs font-semibold tracking-wider text-muted uppercase">
                  Pote {next.pot}: quem o {teamById.get(next.teamId)!.name} escolhe?
                </div>
                <div className="flex flex-wrap gap-2">
                  {available(next.pot)
                    .sort((a, b) => (elos[b.userId] ?? 0) - (elos[a.userId] ?? 0))
                    .map((p) => (
                      <button
                        key={p.userId}
                        type="button"
                        onClick={() => pick(p.userId)}
                        className="flex items-center gap-2 rounded-md border border-border bg-surface-2 px-2.5 py-1.5 text-sm transition-colors hover:border-brand/60 hover:text-brand"
                      >
                        <Avatar name={p.nickname} src={p.avatarUrl} size="xs" />
                        <span className="font-medium">{p.nickname}</span>
                        {elos[p.userId] != null && <span className="text-xs text-muted tabular">{elos[p.userId]}</span>}
                      </button>
                    ))}
                </div>
              </div>
            )}

            {chances && (
              <p className="text-sm text-muted">
                Equilíbrio: chance média de cada time contra os outros, de{" "}
                <b className="text-fg tabular">{Math.round(Math.min(...Object.values(chances)) * 100)}%</b> a{" "}
                <b className="text-fg tabular">{Math.round(Math.max(...Object.values(chances)) * 100)}%</b> (o ideal é
                todos em 50%).
              </p>
            )}

            {/* Times */}
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {order.map((id, i) => {
                const t = teamById.get(id)!;
                const captain = t.captainId ? playerById.get(t.captainId) : null;
                const avg = avgElo(id);
                return (
                  <div
                    key={id}
                    className={cn(
                      "overflow-hidden rounded-lg border bg-surface-2",
                      next?.teamId === id ? "border-brand/60" : "border-border",
                    )}
                  >
                    <div className="h-1" style={{ background: t.color }} />
                    <div className="flex items-center gap-2 px-3 py-2">
                      <TeamLogo team={t} size={22} />
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{t.name}</span>
                      {avg != null && <span className="text-[11px] text-muted tabular">ELO médio {avg}</span>}
                      {chances && (
                        <span
                          className="rounded bg-surface-3 px-1.5 py-0.5 text-[11px] font-semibold tabular"
                          title="Chance média contra cada um dos outros times (mesma conta do mix)"
                        >
                          {Math.round(chances[id]! * 100)}%
                        </span>
                      )}
                      <span className="text-xs font-semibold text-muted">{i + 1}º</span>
                    </div>
                    <ul className="divide-y divide-border border-t border-border text-sm">
                      <li className="flex items-center gap-2 px-3 py-1.5">
                        <Avatar name={captain?.nickname ?? "?"} src={captain?.avatarUrl ?? null} size="xs" />
                        <span className="min-w-0 flex-1 truncate">{captain?.nickname ?? "Sem capitão"}</span>
                        <Crown className="size-3.5 text-brand" aria-label="Capitão" />
                      </li>
                      {Array.from({ length: potCount }, (_, k) => k + 1).map((pot) => {
                        const pk = picks.find((p) => p.teamId === id && p.pot === pot);
                        const pl = pk ? playerById.get(pk.userId) : null;
                        return (
                          <li key={pot} className="flex items-center gap-2 px-3 py-1.5">
                            {pl ? (
                              <>
                                <Avatar name={pl.nickname} src={pl.avatarUrl} size="xs" />
                                <span className="min-w-0 flex-1 truncate">{pl.nickname}</span>
                                {pk!.auto && <span className="text-[10px] text-subtle">último do pote</span>}
                              </>
                            ) : (
                              <span className="flex-1 text-subtle">—</span>
                            )}
                            <span className="text-[11px] text-subtle">P{pot}</span>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
