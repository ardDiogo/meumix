import {
  AXIS_HINT,
  AXIS_LABEL,
  CORE_AXES,
  PROFILE_MAX,
  sharedAxes,
  type GcProfile,
  type ProfileAxis,
} from "@/lib/gc-profile";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";

export interface RadarSeries {
  profile: GcProfile;
  /** Cor do traço (variável do tema, ex.: "var(--color-brand)"). */
  color: string;
  /** Preenchimento (ex.: "color-mix(in srgb, var(--color-brand) 18%, transparent)"). */
  fill?: string;
  dashed?: boolean;
  dots?: boolean;
}

const W = 340;
const H = 290;
const CX = W / 2;
const CY = H / 2 + 6;
const R = 102;

function point(i: number, v: number, n: number): [number, number] {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
  const r = (R * Math.min(Math.max(v, 0), PROFILE_MAX)) / PROFILE_MAX;
  return [CX + r * Math.cos(a), CY + r * Math.sin(a)];
}
const poly = (values: number[]) =>
  values
    .map((v, i) =>
      point(i, v, values.length)
        .map((n) => n.toFixed(1))
        .join(","),
    )
    .join(" ");

/**
 * Radar do perfil de jogo da GC: os eixos que todas as séries têm (5 nos mapas antigos;
 * 7 com Fragging e Lurking). A linha mais forte da grade é 1,0, a média
 * da GC. `values` escreve os números de um perfil ao lado de cada eixo.
 */
export function ProfileRadar({
  series,
  values,
  className,
  label,
}: {
  series: RadarSeries[];
  values?: GcProfile;
  className?: string;
  label: string;
}) {
  const shared = sharedAxes(series.map((s) => s.profile));
  const axes: readonly ProfileAxis[] = shared.length >= 5 ? shared : CORE_AXES;
  const n = axes.length;
  const ring = (v: number) => poly(axes.map(() => v));
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} className={cn("block h-auto w-full", className)}>
      {[0.4, 0.8, 1.2, 1.6].map((v) => (
        <polygon key={v} points={ring(v)} fill="none" stroke="var(--color-border)" />
      ))}
      <polygon points={ring(1)} fill="none" stroke="var(--color-border-strong)" strokeWidth={1.5} />
      {axes.map((ax, i) => {
        const [x, y] = point(i, PROFILE_MAX, n);
        return <line key={ax} x1={CX} y1={CY} x2={x} y2={y} stroke="var(--color-border)" />;
      })}
      {series.map((s, k) => {
        const v = axes.map((ax) => s.profile[ax] ?? 0);
        return (
          <g key={k}>
            <polygon
              points={poly(v)}
              fill={s.fill ?? "none"}
              stroke={s.color}
              strokeWidth={s.dashed ? 1.5 : 2}
              strokeDasharray={s.dashed ? "4 4" : undefined}
              strokeLinejoin="round"
            />
            {s.dots &&
              v.map((x, i) => {
                const [cx, cy] = point(i, x, n);
                return <circle key={i} cx={cx} cy={cy} r={3.5} fill={s.color} />;
              })}
          </g>
        );
      })}
      {axes.map((ax, i) => {
        const [x, y] = point(i, PROFILE_MAX * 1.13, n);
        const anchor = Math.abs(x - CX) < 8 ? "middle" : x > CX ? "start" : "end";
        return (
          <text key={ax} x={x} y={y} textAnchor={anchor} fontSize={12} fontWeight={600} fill="var(--color-muted)">
            <title>{AXIS_HINT[ax]}</title>
            {AXIS_LABEL[ax]}
            {values && (
              <tspan x={x} dy={15} fill="var(--color-fg)" fontWeight={700}>
                {values[ax] == null ? "—" : formatDecimal(values[ax], 2)}
              </tspan>
            )}
          </text>
        );
      })}
    </svg>
  );
}

/** Legenda do radar: um traço por série. */
export function RadarLegend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {items.map((it) => (
        <span key={it.label} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className="inline-block w-3.5"
            style={{ borderTop: `${it.dashed ? 2 : 3}px ${it.dashed ? "dashed" : "solid"} ${it.color}` }}
          />
          {it.label}
        </span>
      ))}
    </div>
  );
}
