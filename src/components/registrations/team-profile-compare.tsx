"use client";

import { ProfileRadar, RadarLegend } from "../stats/profile-radar";
import { formatDecimal } from "@/lib/format";
import { AXIS_HINT, AXIS_LABEL, sharedAxes } from "@/lib/gc-profile";
import { STYLE_COLOR, STYLE_ICON, StyleBadge } from "../stats/style-badge";
import type { PickInfo } from "@/lib/pick-types";
import { compareTeams, paceOf, teamProfile, usable, type CompareFact } from "@/lib/pick-profile";

const COLOR = { a: "var(--color-team-a)", b: "var(--color-team-b)" } as const;
const tint = (c: string) => `color-mix(in srgb, ${c} 14%, transparent)`;
/** A régua de ritmo vai de −0,5 (estrutura) a +0,5 (agressivo). */
const PACE_RANGE = 0.5;

/** Estilo do jogador pelo radar da GC (só com mapas suficientes). */
export function StyleChip({ info, className }: { info: PickInfo | undefined; className?: string }) {
  const p = usable(info?.profile);
  if (!p) return null;
  return (
    <StyleBadge
      profile={p}
      variant="icon"
      className={className}
      title={`Radar da Gamers Club: ${info!.profile!.maps} mapas na liga.`}
    />
  );
}

/**
 * Comparativo de perfil dos dois times no PICK: radar, régua de ritmo (estrutura ×
 * agressivo), frases curtas e eixo a eixo. Muda a cada escolha. Só informação.
 */
export function TeamProfileCompare({
  teamA,
  teamB,
  info,
  nameA,
  nameB,
  name,
}: {
  teamA: string[];
  teamB: string[];
  info: Record<string, PickInfo>;
  nameA: string;
  nameB: string;
  name: (id: string) => string;
}) {
  const of = (id: string) => info[id]?.profile;
  const a = teamProfile(teamA, of);
  const b = teamProfile(teamB, of);
  if (!a.profile || !b.profile) return null;
  const pa = a.profile;
  const pb = b.profile;
  const facts = compareTeams(a, b);
  const pos = (v: number) => Math.max(4, Math.min(96, 50 + (v / PACE_RANGE) * 50));

  return (
    <section
      aria-label="Perfil dos times"
      className="grid overflow-hidden rounded-lg border border-border md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]"
    >
      <div className="border-b border-border p-2 md:border-r md:border-b-0">
        <ProfileRadar
          className="mx-auto max-w-xs"
          label="Perfil médio dos dois times"
          series={[
            { profile: pa, color: COLOR.a, fill: tint(COLOR.a), dots: true },
            { profile: pb, color: COLOR.b, fill: tint(COLOR.b), dots: true },
          ]}
        />
        <div className="px-2 pb-1">
          <RadarLegend
            items={[
              { label: nameA, color: COLOR.a },
              { label: nameB, color: COLOR.b },
            ]}
          />
        </div>
      </div>
      <div className="flex flex-col gap-3 px-3.5 py-3">
        <div>
          <h3 className="font-display text-sm font-bold">Perfil dos times</h3>
          <p className="text-[11px] text-muted">
            Radar da GC na liga: {a.withProfile} de {a.size} com perfil no {nameA}, {b.withProfile} de {b.size} no{" "}
            {nameB}. Só informação: não muda o ELO nem a chance.
          </p>
        </div>

        <div>
          <div className="flex justify-between text-[10px] text-subtle">
            <span>Estrutura (trade, utilitária)</span>
            <span>Agressivo (entrada)</span>
          </div>
          <div className="relative h-7" aria-hidden>
            <span className="absolute inset-x-0 top-3 h-1 rounded-full bg-gradient-to-r from-border-strong via-surface-3 to-brand/60" />
            <span className="absolute top-1.5 left-1/2 h-4 w-px bg-border-strong" />
            {(["a", "b"] as const).map((s) => (
              <span
                key={s}
                className="absolute top-1 -ml-2.5 grid size-5 place-items-center rounded-full border-2 border-bg text-[10px] font-bold text-bg transition-[left] duration-300"
                style={{ left: `${pos(paceOf(s === "a" ? pa : pb))}%`, background: COLOR[s] }}
              >
                {s.toUpperCase()}
              </span>
            ))}
          </div>
        </div>

        <ul className="space-y-1.5 text-[13px] leading-snug">
          {facts.map((f) => (
            <li key={f.kind} className="flex gap-2">
              <span
                aria-hidden
                className="mt-1.5 size-2 shrink-0 rounded-full"
                style={{ background: f.side === "a" || f.side === "b" ? COLOR[f.side] : "var(--color-subtle)" }}
              />
              <span>{factText(f, { a: nameA, b: nameB }, name)}</span>
            </li>
          ))}
        </ul>

        <ul className="space-y-1">
          {sharedAxes([pa, pb]).map((ax) => {
            const share = (pa[ax]! / (pa[ax]! + pb[ax]!)) * 100;
            return (
              <li
                key={ax}
                title={AXIS_HINT[ax]}
                className="grid grid-cols-[4.75rem_minmax(0,1fr)_2.25rem_0.5rem_2.25rem] items-center gap-1.5 text-xs"
              >
                <span className="flex min-w-0 items-center gap-1 font-semibold text-muted">
                  <AxisIcon ax={ax} />
                  <span className="truncate">{AXIS_LABEL[ax]}</span>
                </span>
                <span className="flex h-1.5 overflow-hidden rounded-full bg-surface-3">
                  <span
                    className="transition-[width] duration-300"
                    style={{ width: `${share}%`, background: COLOR.a }}
                  />
                  <span className="flex-1" style={{ background: COLOR.b }} />
                </span>
                <span className="text-right tabular">{formatDecimal(pa[ax]!, 2)}</span>
                <span className="text-center text-subtle">×</span>
                <span className="text-right tabular">{formatDecimal(pb[ax]!, 2)}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}

function AxisIcon({ ax }: { ax: keyof typeof STYLE_ICON }) {
  const Icon = STYLE_ICON[ax];
  return <Icon className="size-3 shrink-0" style={{ color: STYLE_COLOR[ax] }} aria-hidden />;
}

function factText(f: CompareFact, team: { a: string; b: string }, name: (id: string) => string) {
  const n = (s: "a" | "b") => <b className="text-fg">{team[s]}</b>;
  const d = (x: number) => formatDecimal(x, 2);
  switch (f.kind) {
    case "pace":
      return f.side ? (
        <>
          {n(f.side)} é mais agressivo: abre mais rounds (Opening {d(f.side === "a" ? f.a : f.b)} ×{" "}
          {d(f.side === "a" ? f.b : f.a)}).
        </>
      ) : (
        "Os dois times estão no mesmo ritmo de jogo."
      );
    case "structure":
      return <>{n(f.side)} joga mais em estrutura: troca e usa mais granada (Trading e Utility maiores).</>;
    case "closing":
      return (
        <>
          {n(f.side)} fecha melhor os rounds (Closing {d(Math.max(f.a, f.b))} × {d(Math.min(f.a, f.b))}).
        </>
      );
    case "awp":
      if (f.side === "both") return `Os dois times têm AWPer (${[...f.a, ...f.b].map(name).join(", ")}).`;
      if (f.side)
        return (
          <>
            Só o {n(f.side)} tem AWPer ({(f.side === "a" ? f.a : f.b).map(name).join(", ")}).
          </>
        );
      return "Nenhum time tem AWPer ainda.";
  }
}
