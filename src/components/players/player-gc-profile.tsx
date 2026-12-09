import { Card } from "@/components/ui/card";
import { PeriodSelect } from "@/components/players/period-select";
import { ProfileRadar, RadarLegend, type RadarSeries } from "@/components/stats/profile-radar";
import { STYLE_COLOR, STYLE_ICON, StyleBadge } from "@/components/stats/style-badge";
import { formatDecimal } from "@/lib/format";
import {
  archetypeLabel,
  AXIS_HINT,
  AXIS_LABEL,
  MIN_PROFILE_MAPS,
  PROFILE_MAX,
  profileLean,
  profileStyle,
  STYLE_LABEL,
  STYLE_MIN,
  type GcProfile,
  type ProfileAxis,
  type PlayerProfileView,
  AVG_PROFILE,
  axesOf,
  CORE_AXES,
} from "@/lib/gc-profile";
import type { PeriodOption } from "@/lib/player-period";
import { cn } from "@/lib/utils";

const BRAND = "var(--color-brand)";
const CMP = "var(--color-team-a)";
const AVG: GcProfile = AVG_PROFILE;
const tint = (c: string, pct: number) => `color-mix(in srgb, ${c} ${pct}%, transparent)`;

/**
 * Seção "Perfil de jogo" do perfil: o radar da GC juntando os mixes do período (média
 * pelos rounds), comparado com a média da GC (1,0) e, se houver, com outro jogador.
 */
export function PlayerGcProfile({
  name,
  view,
  other,
  periodLabel,
  periodOptions,
  periodValue,
}: {
  name: string;
  view: PlayerProfileView;
  other: { name: string; view: PlayerProfileView } | null;
  periodLabel: string;
  periodOptions: PeriodOption[];
  periodValue: string;
}) {
  const ready = view.profile && view.maps >= MIN_PROFILE_MAPS;
  const cmp = other?.view.profile && other.view.maps >= MIN_PROFILE_MAPS ? other : null;
  return (
    <Card aria-label="Perfil de jogo" id="perfil" className="mt-4 scroll-mt-32">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
        <div>
          <h2 className="font-display text-sm font-semibold tracking-wide uppercase">Perfil de jogo</h2>
          <p className="mt-0.5 text-xs text-muted">
            {periodLabel} ·{" "}
            {view.maps
              ? `${view.maps} ${view.maps === 1 ? "mapa" : "mapas"} da GC em ${view.mixes} ${view.mixes === 1 ? "mix" : "mixes"}`
              : "nenhum mapa da GC com radar"}
          </p>
        </div>
        <PeriodSelect options={periodOptions} value={periodValue} />
      </div>

      {!ready ? (
        <div className="px-4 py-6 text-sm text-muted">
          {view.maps ? (
            <>
              <p>O radar aparece a partir de {MIN_PROFILE_MAPS} mapas importados da Gamers Club.</p>
              <div className="mt-3 h-1.5 max-w-xs overflow-hidden rounded-full bg-surface-3">
                <span
                  className="block h-full rounded-full bg-brand"
                  style={{ width: `${Math.round((view.maps / MIN_PROFILE_MAPS) * 100)}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-subtle">
                {view.maps} de {MIN_PROFILE_MAPS}. Faltam {MIN_PROFILE_MAPS - view.maps}.
              </p>
            </>
          ) : (
            <p>
              O perfil de jogo usa o radar da Gamers Club (Opening, Trading, Closing, Sniping e Utility) dos mixes
              enviados pelo botão “Enviar ao MeuMix”. Mixes lançados por print ou à mão não têm radar.
            </p>
          )}
        </div>
      ) : (
        <Ready name={name} view={view} cmp={cmp} />
      )}
    </Card>
  );
}

function Ready({
  name,
  view,
  cmp,
}: {
  name: string;
  view: PlayerProfileView;
  cmp: { name: string; view: PlayerProfileView } | null;
}) {
  const p = view.profile!;
  const style = profileStyle(p);
  const top = style.axis ?? profileLean(p);
  const axes = axesOf(p);
  const hasExtra = axes.length > CORE_AXES.length;
  const series: RadarSeries[] = [{ profile: AVG, color: "var(--color-subtle)", dashed: true }];
  if (cmp) series.push({ profile: cmp.view.profile!, color: CMP, fill: tint(CMP, 12), dots: true });
  series.push({ profile: p, color: BRAND, fill: tint(BRAND, 20), dots: true });

  return (
    <>
      <div className="grid md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div className="border-b border-border px-4 pt-2 pb-3 md:border-r md:border-b-0">
          <ProfileRadar className="mx-auto max-w-md" label={`Perfil de jogo de ${name}`} values={p} series={series} />
          <RadarLegend
            items={[
              { label: name, color: BRAND },
              ...(cmp ? [{ label: cmp.name, color: CMP }] : []),
              { label: "Média da GC (1,0)", color: "var(--color-subtle)", dashed: true },
            ]}
          />
        </div>
        <div className="flex flex-col gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <StyleBadge profile={p} variant="tile" />
            <div className="min-w-0">
              <div
                className="font-display text-3xl leading-none font-bold"
                style={{ color: style.axis ? STYLE_COLOR[style.axis] : BRAND }}
              >
                {style.label}
              </div>
              <p className="mt-1 text-xs text-muted">
                {style.axis ? (
                  <>
                    {AXIS_LABEL[top]} {formatDecimal(p[top]!, 2)}: {pct(p[top]!)}
                  </>
                ) : (
                  <>
                    Nenhum eixo passou de {formatDecimal(STYLE_MIN, 2)} ·{" "}
                    <span style={{ color: STYLE_COLOR[top] }}>puxa para {STYLE_LABEL[top]}</span> ({AXIS_LABEL[top]}{" "}
                    {formatDecimal(p[top]!, 2)}: {pct(p[top]!)})
                  </>
                )}
              </p>
            </div>
          </div>
          <ul className="space-y-2.5">
            {axes.map((ax) => {
              const v = p[ax]!;
              const cv = cmp?.view.profile![ax];
              const d = Math.round((v - 1) * 100);
              const main = ax === top || v >= STYLE_MIN;
              return (
                <li
                  key={ax}
                  title={AXIS_HINT[ax]}
                  className="grid grid-cols-[5.5rem_minmax(0,1fr)_2.75rem_3.5rem] items-center gap-2.5 text-sm"
                >
                  <AxisName ax={ax} main={main} />
                  <span className="relative h-2 rounded-full bg-surface-3">
                    <span
                      className="absolute inset-y-0 left-0 rounded-full"
                      style={{
                        width: `${(Math.min(v, PROFILE_MAX) / PROFILE_MAX) * 100}%`,
                        background: STYLE_COLOR[ax],
                        opacity: main ? 1 : 0.4,
                      }}
                    />
                    <span
                      aria-hidden
                      className="absolute -inset-y-1 w-0.5 bg-fg/50"
                      style={{ left: `${(1 / PROFILE_MAX) * 100}%` }}
                    />
                    {cmp && cv != null && (
                      <span
                        aria-label={`${cmp.name}: ${formatDecimal(cv, 2)}`}
                        className="absolute top-0.5 -ml-1 size-1.5 rounded-full"
                        style={{
                          left: `${(Math.min(cv, PROFILE_MAX) / PROFILE_MAX) * 100}%`,
                          background: CMP,
                        }}
                      />
                    )}
                  </span>
                  <span className="text-right font-bold tabular">{formatDecimal(v, 2)}</span>
                  <span
                    className={cn(
                      "text-right text-xs whitespace-nowrap tabular",
                      d >= 5 ? "text-win" : d <= -5 ? "text-loss" : "text-subtle",
                    )}
                  >
                    {d > 0 ? "+" : ""}
                    {d}%
                  </span>
                </li>
              );
            })}
          </ul>
          {hasExtra && view.extraMaps < view.maps && (
            <p className="rounded-md border border-border bg-surface-2/40 px-3 py-2 text-xs text-muted">
              Fragging e Lurking contam só os mapas importados depois da atualização da GC (
              <b className="text-fg">
                {view.extraMaps} de {view.maps}
              </b>
              ). Os outros eixos usam os {view.maps}.
            </p>
          )}
          <p className="text-xs text-subtle">
            Média pelos rounds dos mapas importados da GC. Na escala da GC, 1,0 é a média e 0,4 é o mínimo.
          </p>
        </div>
      </div>
      {(view.recent.length > 1 || view.archetypes.length > 0) && (
        <div className="grid gap-px border-t border-border bg-border sm:grid-cols-2">
          <div className="bg-surface px-4 py-3">
            <h3 className="mb-2 font-display text-sm font-bold">Últimos {view.recent.length} mixes</h3>
            {view.recent.length > 1 ? (
              <ul className="space-y-1.5">
                {axes.map((ax) => {
                  // Fragging/Lurking: só os mixes que os têm (a linha aparece a partir de 2).
                  const values = view.recent.flatMap((r) => (r.profile[ax] == null ? [] : [r.profile[ax]!]));
                  if (values.length < 2) return null;
                  const strong = ax === top || p[ax]! >= STYLE_MIN;
                  return (
                    <li key={ax} className="grid grid-cols-[5.5rem_minmax(0,1fr)_2.5rem] items-center gap-2.5 text-xs">
                      <AxisName ax={ax} main={strong} />
                      <Spark values={values} color={STYLE_COLOR[ax]} strong={strong} />
                      <span className="text-right font-semibold tabular">{formatDecimal(values.at(-1)!, 2)}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="text-xs text-muted">Aparece a partir de 2 mixes com radar.</p>
            )}
          </div>
          <div className="bg-surface px-4 py-3">
            <h3 className="mb-2 font-display text-sm font-bold">Selos da GC</h3>
            {view.archetypes.length ? (
              <ul className="divide-y divide-border text-sm">
                {view.archetypes.map((a) => (
                  <li key={a.key} className="flex justify-between py-1.5">
                    <span>{archetypeLabel(a.key)}</span>
                    <b className="tabular">{a.count}×</b>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">Nenhum selo da GC no período.</p>
            )}
          </div>
        </div>
      )}
    </>
  );
}

const pct = (v: number) => {
  const d = Math.round((v - 1) * 100);
  return d === 0 ? "na média da GC" : `${Math.abs(d)}% ${d > 0 ? "acima" : "abaixo"} da média da GC`;
};

/** Nome do eixo com o ícone do estilo dele (o eixo principal na cor do estilo). */
function AxisName({ ax, main }: { ax: ProfileAxis; main: boolean }) {
  const Icon = STYLE_ICON[ax];
  return (
    <span className="flex min-w-0 items-center gap-1.5 font-semibold text-muted">
      <Icon className="size-3.5 shrink-0" style={{ color: STYLE_COLOR[ax], opacity: main ? 1 : 0.6 }} aria-hidden />
      <span className={cn("truncate", main && "text-fg")}>{AXIS_LABEL[ax]}</span>
    </span>
  );
}

/** Linha do eixo mix a mix (tracejado: a média da GC). */
function Spark({ values, color, strong }: { values: number[]; color: string; strong: boolean }) {
  // Escala do próprio eixo (com a média 1,0 sempre visível), para a variação aparecer.
  const lo = Math.min(1, ...values) - 0.1;
  const hi = Math.max(1, ...values) + 0.1;
  const y = (v: number) => 22 - ((v - lo) / (hi - lo)) * 20;
  const pts = values.map((v, i) => `${((i / Math.max(values.length - 1, 1)) * 100).toFixed(1)},${y(v).toFixed(1)}`);
  return (
    <svg viewBox="0 0 100 24" preserveAspectRatio="none" className="block h-6 w-full" aria-hidden>
      <line
        x1={0}
        x2={100}
        y1={y(1)}
        y2={y(1)}
        stroke="var(--color-border-strong)"
        strokeDasharray="2 2"
        vectorEffect="non-scaling-stroke"
      />
      <polyline
        points={pts.join(" ")}
        fill="none"
        stroke={color}
        strokeOpacity={strong ? 1 : 0.5}
        strokeWidth={strong ? 1.8 : 1.4}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
