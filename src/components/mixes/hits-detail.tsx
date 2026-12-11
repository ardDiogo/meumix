import type { GcHits } from "@/lib/gc-api";

const PARTS = [
  { key: "head", label: "Cabeça" },
  { key: "chest", label: "Peito" },
  { key: "stomach", label: "Estômago" },
  { key: "arms", label: "Braços" },
  { key: "legs", label: "Pernas" },
] as const;

const pctLabel = (v: number) => `${Math.round(v)}%`;

/** Onde os tiros acertaram (aba Fragging & Sniping): boneco, barras por parte do corpo e totais. */
export function HitsDetail({ hits, weapon }: { hits: GcHits; weapon: string | null }) {
  const total = PARTS.reduce((s, p) => s + hits[p.key], 0);
  const share = Object.fromEntries(PARTS.map((p) => [p.key, total ? (hits[p.key] / total) * 100 : 0])) as Record<
    (typeof PARTS)[number]["key"],
    number
  >;
  const max = Math.max(...Object.values(share), 1);
  // Mais acertos, laranja mais forte.
  const fill = (k: keyof typeof share) =>
    `color-mix(in srgb, var(--color-brand) ${25 + (75 * share[k]) / max}%, transparent)`;
  const accuracy = hits.shots ? (total / hits.shots) * 100 : null;
  const box = (label: string, value: string) => (
    <div className="rounded-lg border border-border bg-surface-2/60 px-3 py-2">
      <div className="text-[10px] font-semibold tracking-wider text-muted uppercase">{label}</div>
      <div className="font-display text-lg font-bold text-fg">{value}</div>
    </div>
  );
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-border p-4 sm:flex-row sm:items-center sm:gap-8">
      <svg viewBox="0 0 120 220" className="mx-auto h-40 shrink-0 sm:mx-0" aria-hidden>
        <circle cx="60" cy="22" r="16" fill={fill("head")} />
        <rect x="38" y="42" width="44" height="40" rx="10" fill={fill("chest")} />
        <rect x="40" y="84" width="40" height="30" rx="8" fill={fill("stomach")} />
        <rect x="18" y="44" width="16" height="70" rx="8" fill={fill("arms")} />
        <rect x="86" y="44" width="16" height="70" rx="8" fill={fill("arms")} />
        <rect x="40" y="116" width="18" height="96" rx="8" fill={fill("legs")} />
        <rect x="62" y="116" width="18" height="96" rx="8" fill={fill("legs")} />
      </svg>
      <div className="flex-1 space-y-2">
        <div className="text-[10px] font-semibold tracking-wider text-muted uppercase">Onde os tiros acertaram</div>
        {PARTS.map((p) => (
          <div key={p.key} className="grid grid-cols-[72px_1fr_36px] items-center gap-3 text-xs">
            <span className="text-muted">{p.label}</span>
            <span className="h-1.5 overflow-hidden rounded-full bg-white/10">
              <span
                className="block h-full rounded-full bg-brand"
                style={{ width: `${(share[p.key] / max) * 100}%` }}
              />
            </span>
            <span className="text-right text-fg tabular-nums">{pctLabel(share[p.key])}</span>
          </div>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:w-60">
        {box("Acertos", String(total))}
        {box("Tiros", String(hits.shots))}
        {box("Precisão", accuracy == null ? "-" : pctLabel(accuracy))}
        {box("Arma principal", weapon ?? "-")}
      </div>
    </div>
  );
}
