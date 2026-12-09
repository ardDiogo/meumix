"use client";

import { Scale } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import {
  AXIS_LABEL,
  averageProfiles,
  PROFILE_AXES,
  PROFILE_MAX,
  STYLE_LABEL,
  type GcProfile,
  type ProfileAxis,
  AVG_PROFILE,
  axesOf,
  EXTRA_AXES,
} from "@/lib/gc-profile";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Card, CardHeader } from "../ui/card";
import { ProfileRadar } from "./profile-radar";
import { STYLE_COLOR, STYLE_ICON, StyleBadge, styleInfo } from "./style-badge";

export interface LeagueProfileItem {
  id: string;
  name: string;
  href: string;
  profile: GcProfile;
  maps: number;
}

type StyleKey = ProfileAxis | "eq";
const ORDER: StyleKey[] = [...PROFILE_AXES, "eq"];
const BALANCED = "#a1a1aa";
const AVG: GcProfile = AVG_PROFILE;
const mix = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;
const keyOf = (p: GcProfile): StyleKey => styleInfo(p).axis ?? "eq";
const colorOf = (k: StyleKey) => (k === "eq" ? BALANCED : STYLE_COLOR[k]);
const labelOf = (k: StyleKey) => (k === "eq" ? "Equilibrado" : STYLE_LABEL[k]);
const IconOf = (k: StyleKey) => (k === "eq" ? Scale : STYLE_ICON[k]);

/**
 * Aba Perfis das estatísticas: a média da liga, quantos jogadores há em cada estilo, os
 * líderes de cada eixo e o radar de cada jogador (com filtro por estilo). Só informação.
 */
export function LeagueProfiles({
  items,
  without,
  viewerId,
}: {
  items: LeagueProfileItem[];
  /** Jogaram mapas da GC, mas ainda sem radar suficiente. */
  without: string[];
  viewerId: string | null;
}) {
  const [filter, setFilter] = useState<StyleKey | null>(null);
  const avg = averageProfiles(items.map((i) => i.profile));
  // Líderes: os eixos que alguém tem (Fragging e Lurking só em mapas novos da GC).
  const leaderAxes = PROFILE_AXES.filter((ax) => items.some((i) => i.profile[ax] != null));
  if (!avg) return null;
  // Fragger e Lurker só aparecem quando alguém tem o estilo (mapas novos da GC).
  const counts = ORDER.map((k) => ({ k, n: items.filter((i) => keyOf(i.profile) === k).length })).filter(
    ({ k, n }) => n > 0 || !(EXTRA_AXES as readonly string[]).includes(k),
  );
  const maxN = Math.max(1, ...counts.map((c) => c.n));
  const sorted = [...items].sort(
    (a, b) =>
      ORDER.indexOf(keyOf(a.profile)) - ORDER.indexOf(keyOf(b.profile)) || a.name.localeCompare(b.name, "pt-BR"),
  );
  const shown = filter ? sorted.filter((i) => keyOf(i.profile) === filter) : sorted;
  const fill = (5 - (shown.length % 5)) % 5;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader
          title="Perfis de jogo da liga"
          description={`Radar da Gamers Club de ${items.length} ${items.length === 1 ? "jogador" : "jogadores"} (a partir de 5 mapas no período). 1,0 é a média da GC.`}
        />
        <div className="grid gap-px border-t border-border bg-border md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <div className="bg-surface px-4 py-3">
            <h3 className="font-display text-sm font-bold">Média da liga</h3>
            <p className="text-xs text-muted">Como a liga joga, comparada à média da GC.</p>
            <ProfileRadar
              className="mx-auto max-w-sm"
              label="Perfil médio da liga"
              values={avg}
              series={[
                { profile: AVG, color: "var(--color-subtle)", dashed: true },
                { profile: avg, color: "var(--color-brand)", fill: mix("var(--color-brand)", 18), dots: true },
              ]}
            />
          </div>
          <div className="bg-surface px-4 py-3">
            <h3 className="mb-2 font-display text-sm font-bold">Estilos na liga</h3>
            <ul className="space-y-1.5">
              {counts.map(({ k, n }) => {
                const Icon = IconOf(k);
                return (
                  <li key={k} className="grid grid-cols-[6.5rem_minmax(0,1fr)_2rem] items-center gap-2 text-sm">
                    <span className="flex items-center gap-1.5 font-semibold" style={{ color: colorOf(k) }}>
                      <Icon className="size-3.5 shrink-0" aria-hidden />
                      {labelOf(k)}
                    </span>
                    <span className="h-2 rounded-full bg-surface-3">
                      <span
                        className="block h-full rounded-full"
                        style={{ width: `${(n / maxN) * 100}%`, background: colorOf(k) }}
                      />
                    </span>
                    <b className="text-right tabular">{n}</b>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
        <div className="border-t border-border px-4 py-3">
          <h3 className="mb-2 font-display text-sm font-bold">Líderes por eixo</h3>
          <div
            className={cn(
              "grid grid-cols-2 gap-2",
              leaderAxes.length > 5 ? "sm:grid-cols-4 lg:grid-cols-7" : "sm:grid-cols-5",
            )}
          >
            {leaderAxes.map((ax) => {
              const Icon = STYLE_ICON[ax];
              const top = items
                .filter((t) => t.profile[ax] != null)
                .sort((a, b) => b.profile[ax]! - a.profile[ax]!)
                .slice(0, 3);
              return (
                <div key={ax} className="rounded-md border border-border bg-surface-2/40 px-2 py-1.5 text-xs">
                  <div className="mb-1 flex items-center gap-1 font-semibold" style={{ color: STYLE_COLOR[ax] }}>
                    <Icon className="size-3 shrink-0" aria-hidden />
                    {AXIS_LABEL[ax]}
                  </div>
                  {top.map((t, i) => (
                    <div key={t.id} className="flex justify-between gap-1">
                      <Link
                        prefetch={false}
                        href={t.href}
                        className={cn("truncate hover:text-brand", t.id === viewerId && "text-brand")}
                      >
                        {i + 1}. {t.name}
                      </Link>
                      <b className="tabular">{formatDecimal(t.profile[ax]!, 2)}</b>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader
          title="Radar de cada jogador"
          description="Agrupados por estilo. Tracejado: a média da GC (1,0). Toque num jogador para abrir o perfil."
        />
        <div
          className="flex flex-wrap gap-1.5 border-t border-border px-4 py-2.5 text-xs"
          role="group"
          aria-label="Filtrar por estilo"
        >
          <button
            type="button"
            aria-pressed={!filter}
            onClick={() => setFilter(null)}
            className={cn(
              "rounded-full border px-2.5 py-0.5 font-semibold",
              !filter ? "border-brand/60 bg-brand/10 text-brand" : "border-border text-muted hover:text-fg",
            )}
          >
            Todos ({items.length})
          </button>
          {counts
            .filter((c) => c.n)
            .map(({ k, n }) => (
              <button
                key={k}
                type="button"
                aria-pressed={filter === k}
                onClick={() => setFilter(filter === k ? null : k)}
                className="rounded-full border px-2.5 py-0.5 font-semibold"
                style={{
                  color: colorOf(k),
                  borderColor: mix(colorOf(k), filter === k ? 70 : 35),
                  background: filter === k ? mix(colorOf(k), 14) : undefined,
                }}
              >
                {labelOf(k)} ({n})
              </button>
            ))}
        </div>
        <ul className="grid grid-cols-2 gap-px border-t border-border bg-border sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((i) => (
            <li key={i.id} className="bg-surface">
              <Link
                prefetch={false}
                href={i.href}
                className={cn(
                  "flex h-full flex-col items-center gap-1 px-2 py-3 transition-colors hover:bg-surface-2",
                  i.id === viewerId && "bg-brand/5",
                )}
              >
                <span className="flex w-full items-center justify-between gap-1">
                  <span className={cn("truncate text-sm font-semibold", i.id === viewerId && "text-brand")}>
                    {i.name}
                  </span>
                  <span className="shrink-0 text-[10px] text-subtle tabular">{i.maps} mapas</span>
                </span>
                <MiniRadar profile={i.profile} label={`Perfil de jogo de ${i.name}`} />
                <StyleBadge profile={i.profile} lean={false} />
              </Link>
            </li>
          ))}
          {Array.from({ length: fill }, (_, n) => (
            <li key={`f${n}`} aria-hidden className="hidden bg-surface lg:block" />
          ))}
        </ul>
        {without.length > 0 && (
          <p className="border-t border-border px-4 py-2.5 text-xs text-subtle">
            Sem radar suficiente (menos de 5 mapas da GC no período): {without.join(", ")}.
          </p>
        )}
      </Card>
    </div>
  );
}

/** Radar pequeno, sem números: o contorno na cor do estilo e o ícone de cada eixo nas pontas. */
function MiniRadar({ profile, label }: { profile: GcProfile; label: string }) {
  const s = styleInfo(profile);
  const c = STYLE_COLOR[s.axis ?? s.lean];
  const cx = 60;
  const cy = 62;
  const R = 48;
  const axes = axesOf(profile);
  const pt = (i: number, v: number) => {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / axes.length;
    const r = (R * Math.min(Math.max(v, 0), PROFILE_MAX)) / PROFILE_MAX;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const;
  };
  const poly = (vals: number[]) =>
    vals
      .map((v, i) =>
        pt(i, v)
          .map((n) => n.toFixed(1))
          .join(","),
      )
      .join(" ");
  return (
    <svg viewBox="0 0 120 120" role="img" aria-label={label} className="mx-auto block h-auto w-full max-w-32">
      <polygon points={poly(axes.map(() => PROFILE_MAX))} fill="none" stroke="var(--color-border)" />
      <polygon points={poly(axes.map(() => 1))} fill="none" stroke="var(--color-border-strong)" strokeDasharray="3 3" />
      {axes.map((ax, i) => {
        const [x, y] = pt(i, PROFILE_MAX);
        return <line key={ax} x1={cx} y1={cy} x2={x} y2={y} stroke="var(--color-border)" />;
      })}
      <polygon
        points={poly(axes.map((ax) => profile[ax]!))}
        fill={mix(c, s.axis ? 28 : 14)}
        stroke={c}
        strokeOpacity={s.axis ? 1 : 0.6}
        strokeWidth={1.8}
      />
      {axes.map((ax, i) => {
        const [x, y] = pt(i, PROFILE_MAX * 1.16);
        const Icon = STYLE_ICON[ax];
        return <Icon key={ax} x={x - 6} y={y - 6} width={12} height={12} color={STYLE_COLOR[ax]} aria-hidden />;
      })}
    </svg>
  );
}
