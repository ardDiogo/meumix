import { cn } from "@/lib/utils";

/** Barra de chance de vitória entre os dois times. */
export function WinProbability({
  probA,
  nameA,
  nameB,
  avgA = null,
  avgB = null,
  size = "sm",
  className,
}: {
  probA: number;
  nameA: string;
  nameB: string;
  /** ELO médio de cada time (só informação: a chance usa mais dados que o ELO). */
  avgA?: number | null;
  avgB?: number | null;
  /** "lg": % grande em destaque (Simular times); "sm": a barra compacta do mix. */
  size?: "sm" | "lg";
  className?: string;
}) {
  const a = Math.round(probA * 100);
  const b = 100 - a;
  // Até 5 pontos de diferença (55% × 45%): equilibrado.
  const balanced = Math.abs(a - b) <= 10;
  const avg = (v: number | null) =>
    v != null && (
      <span className="block text-[11px] font-normal text-muted">ELO médio {v.toLocaleString("pt-BR")}</span>
    );
  if (size === "lg") {
    const side = (name: string, pct: number, avgV: number | null, color: string, right = false) => (
      <div className={cn("min-w-0", right && "text-right")}>
        <div className={cn("font-display text-3xl leading-none font-bold tabular sm:text-4xl", color)}>{pct}%</div>
        <div className={cn("mt-1 truncate text-sm font-semibold", color)}>{name}</div>
        {avg(avgV)}
      </div>
    );
    return (
      <div className={cn("space-y-2", className)}>
        <div className="flex items-end justify-between gap-3">
          {side(nameA, a, avgA, "text-team-a")}
          <span
            className={cn(
              "hidden pb-1 text-center text-[11px] font-semibold tracking-wider uppercase sm:block",
              balanced ? "text-win" : "text-muted",
            )}
          >
            {balanced ? "⚖ Times equilibrados" : "Chance de vitória"}
          </span>
          {side(nameB, b, avgB, "text-team-b", true)}
        </div>
        <div
          className="flex h-3.5 gap-0.5 overflow-hidden rounded-full bg-surface-3"
          role="img"
          aria-label={`${nameA} ${a}%, ${nameB} ${b}%`}
        >
          <div className="rounded-l-full bg-team-a" style={{ width: `${a}%` }} />
          <div className="rounded-r-full bg-team-b" style={{ width: `${b}%` }} />
        </div>
        <p
          className={cn(
            "text-center text-[11px] font-semibold tracking-wider uppercase sm:hidden",
            balanced ? "text-win" : "text-muted",
          )}
        >
          {balanced ? "⚖ Times equilibrados" : "Chance de vitória"}
        </p>
      </div>
    );
  }
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1 text-xs font-semibold sm:flex-nowrap">
        <span className="text-team-a">
          {nameA} · {a}%{avg(avgA)}
        </span>
        <span
          className={cn(
            // No celular: abaixo dos dois times, na largura toda.
            "order-last w-full pt-0.5 text-center text-[10px] tracking-wider uppercase sm:order-none sm:w-auto",
            balanced ? "text-win" : "text-muted",
          )}
        >
          {balanced ? "⚖ Times equilibrados" : "Chance de vitória"}
        </span>
        <span className="text-right text-team-b">
          {b}% · {nameB}
          {avg(avgB)}
        </span>
      </div>
      <div
        className="flex h-2.5 overflow-hidden rounded-full bg-surface-3"
        role="img"
        aria-label={`${nameA} ${a}%, ${nameB} ${b}%`}
      >
        <div className="bg-team-a" style={{ width: `${a}%` }} />
        <div className="bg-team-b" style={{ width: `${b}%` }} />
      </div>
    </div>
  );
}
