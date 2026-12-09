"use client";

import { useMemo, useState } from "react";
import type { GcLine } from "@/lib/gc-analysis";
import {
  archetypeLabel,
  AXIS_HINT,
  AXIS_LABEL,
  averageProfiles,
  PROFILE_AXES,
  PROFILE_MAX,
  STYLE_MIN,
  type GcProfile,
} from "@/lib/gc-profile";
import { formatDecimal } from "@/lib/format";
import type { StatRow } from "@/lib/match-highlights";
import { shortNick } from "@/lib/auth/validation";
import { cn } from "@/lib/utils";
import { ProfileRadar, RadarLegend } from "../stats/profile-radar";
import { StyleBadge } from "../stats/style-badge";
import { Avatar } from "../ui/avatar";
import { TeamDot } from "./badges";

interface Item {
  key: string;
  name: string;
  avatarUrl: string | null;
  team: "A" | "B";
  userId: string | null;
  profile: GcProfile | null;
  archetypes: string[];
}

const BRAND = "var(--color-brand)";
const TEAM_COLOR = { A: "var(--color-team-a)", B: "var(--color-team-b)" } as const;
const tint = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;

/**
 * Aba Perfil da planilha do mix: o radar da GC de cada jogador juntando os mapas do mix
 * (média pelos rounds), comparado com a média do mix, e os dois times lado a lado.
 */
export function MixProfile({
  lines,
  rows,
  teamNames,
  viewerId,
}: {
  lines: GcLine[];
  rows: StatRow[];
  teamNames?: [string, string];
  viewerId: string | null;
}) {
  const items = useMemo<Item[]>(
    () =>
      rows.map((r) => {
        const l = lines.find((x) => (r.userId ? x.userId === r.userId : x.nick === r.name));
        return {
          key: r.key,
          name: r.name,
          avatarUrl: r.avatarUrl ?? null,
          team: r.team,
          userId: r.userId,
          profile: l?.profile ?? null,
          archetypes: l?.archetypes ?? [],
        };
      }),
    [lines, rows],
  );
  const withProfile = items.filter((i) => i.profile);
  const mixAvg = averageProfiles(withProfile.map((i) => i.profile!));
  const teamAvg = (t: "A" | "B") => averageProfiles(withProfile.filter((i) => i.team === t).map((i) => i.profile!));
  const teams = { A: teamAvg("A"), B: teamAvg("B") };
  const teamName = (t: "A" | "B") => teamNames?.[t === "A" ? 0 : 1] ?? `Time ${t}`;
  const maps = Math.max(0, ...lines.map((l) => l.profileMaps));
  // Colunas: os eixos que alguém do mix tem (Fragging e Lurking só em mapas novos da GC).
  const cols = PROFILE_AXES.filter((ax) => withProfile.some((i) => i.profile![ax] != null));

  const initial = withProfile.find((i) => viewerId && i.userId === viewerId) ?? withProfile[0];
  const [selKey, setSelKey] = useState(initial?.key ?? null);
  const sel = withProfile.find((i) => i.key === selKey) ?? initial;
  if (!sel || !mixAvg) return null;

  return (
    <div>
      <p className="border-b border-border bg-surface-2/40 px-4 py-2 text-xs text-muted">
        Radar da Gamers Club juntando {maps > 1 ? `os ${maps} mapas do mix` : "o mapa do mix"} (média pelos rounds). Por
        isso a escolha de mapa fica desligada nesta aba.
      </p>
      <div className="grid gap-px border-b border-border bg-border md:grid-cols-2">
        <section className="flex flex-col bg-surface px-4 pt-3 pb-4">
          <h3 className="font-display text-base font-bold">{shortNick(sel.name)}</h3>
          <p className="text-xs text-muted">
            {teamName(sel.team)} · estilo no mix: <StyleBadge profile={sel.profile!} className="align-middle" />
            {sel.archetypes.length > 0 && ` · ${[...new Set(sel.archetypes)].map(archetypeLabel).join(", ")}`}
          </p>
          <ProfileRadar
            className="mx-auto mt-1 max-w-sm"
            label={`Perfil de ${sel.name} no mix`}
            values={sel.profile!}
            series={[
              { profile: mixAvg, color: "var(--color-muted)", dashed: true },
              { profile: sel.profile!, color: BRAND, fill: tint(BRAND, 18), dots: true },
            ]}
          />
          <RadarLegend
            items={[
              { label: "Jogador no mix", color: BRAND },
              { label: `Média dos ${withProfile.length} no mix`, color: "var(--color-muted)", dashed: true },
            ]}
          />
        </section>
        <section className="flex flex-col bg-surface px-4 pt-3 pb-4">
          <h3 className="font-display text-base font-bold">Times lado a lado</h3>
          <p className="text-xs text-muted">Média de cada time no mix: mostra onde um time foi mais forte.</p>
          <ProfileRadar
            className="mx-auto mt-1 max-w-sm"
            label="Perfil médio dos dois times"
            series={(["A", "B"] as const).flatMap((t) =>
              teams[t] ? [{ profile: teams[t]!, color: TEAM_COLOR[t], fill: tint(TEAM_COLOR[t], 14), dots: true }] : [],
            )}
          />
          <RadarLegend items={(["A", "B"] as const).map((t) => ({ label: teamName(t), color: TEAM_COLOR[t] }))} />
        </section>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-border text-xs font-semibold text-muted">
              <th className="px-4 py-3 text-left">Jogador</th>
              {cols.map((ax) => (
                <th key={ax} className="px-2 py-3 text-center" title={AXIS_HINT[ax]}>
                  {AXIS_LABEL[ax]}
                </th>
              ))}
              <th className="px-2 py-3 text-center">Estilo no mix</th>
            </tr>
          </thead>
          <tbody>
            {(["A", "B"] as const).map((t) => [
              <tr key={t} className="border-b border-border bg-surface-2/60">
                <td colSpan={cols.length + 2} className="px-4 py-1.5 text-xs font-bold tracking-wider uppercase">
                  <span className="flex items-center gap-2">
                    <TeamDot side={t} />
                    {teamName(t)}
                  </span>
                </td>
              </tr>,
              ...items
                .filter((i) => i.team === t)
                .sort((a, b) => (a.profile ? 0 : 1) - (b.profile ? 0 : 1))
                .map((i) => (
                  <tr
                    key={i.key}
                    onClick={i.profile ? () => setSelKey(i.key) : undefined}
                    className={cn(
                      "border-b border-border last:border-0",
                      i.profile && "cursor-pointer hover:bg-surface-2/50",
                      i.key === sel.key && "bg-brand/8 hover:bg-brand/12",
                    )}
                  >
                    <td className="px-4 py-2">
                      <button
                        type="button"
                        disabled={!i.profile}
                        onClick={() => setSelKey(i.key)}
                        aria-pressed={i.key === sel.key}
                        className="flex items-center gap-2 text-left font-semibold disabled:cursor-default"
                      >
                        <Avatar name={i.name} src={i.avatarUrl} size="sm" />
                        <span className="min-w-0">
                          <span className="flex items-center gap-1.5">
                            <span className="block max-w-40 truncate">{shortNick(i.name)}</span>
                            {i.profile && <StyleBadge profile={i.profile} variant="icon" />}
                          </span>
                          {i.archetypes.length > 0 && (
                            <span className="block text-[11px] font-semibold text-brand">
                              {[...new Set(i.archetypes)].map(archetypeLabel).join(", ")}
                            </span>
                          )}
                        </span>
                      </button>
                    </td>
                    {i.profile ? (
                      <>
                        {cols.map((ax) => (
                          <td key={ax} className="px-2 py-2">
                            <AxisCell v={i.profile![ax]} />
                          </td>
                        ))}
                        <td className="px-2 py-2 text-center">
                          <StyleBadge profile={i.profile} lean={false} />
                        </td>
                      </>
                    ) : (
                      <td colSpan={cols.length + 1} className="px-2 py-2 text-center text-xs text-subtle">
                        Sem o radar da GC neste mix
                      </td>
                    )}
                  </tr>
                )),
            ])}
          </tbody>
        </table>
      </div>
      <p className="border-t border-border px-4 py-2.5 text-xs text-muted">
        Escala da própria GC: 1,0 é a média e 0,4 é o mínimo (nada naquele quesito). Toque num jogador para ver o radar
        dele. Mapas lançados por print ou à mão não têm radar.
      </p>
    </div>
  );
}

function AxisCell({ v }: { v: number | undefined }) {
  if (v == null) return <span className="block text-center text-subtle">—</span>;
  const high = v >= STYLE_MIN;
  return (
    <span className="flex items-center justify-center gap-1.5">
      <span className={cn("w-9 text-right tabular", high ? "font-bold text-fg" : v <= 0.45 ? "text-subtle" : "")}>
        {formatDecimal(v, 2)}
      </span>
      <span className="hidden h-1.5 w-10 overflow-hidden rounded-full bg-surface-3 sm:block">
        <span
          className={cn("block h-full rounded-full", high ? "bg-brand" : "bg-border-strong")}
          style={{ width: `${Math.round((Math.min(v, PROFILE_MAX) / PROFILE_MAX) * 100)}%` }}
        />
      </span>
    </span>
  );
}
