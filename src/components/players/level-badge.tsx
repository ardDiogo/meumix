"use client";

import { levelForElo } from "@/lib/levels";
import { rankForElo, type RankDef } from "@/lib/ranks";
import { cn } from "@/lib/utils";
import { useLevels, useRanks } from "./levels-context";

/**
 * Selo do jogador pelo ELO: a patente (se ligada no admin) ou o nível (1–10) com as
 * faixas do admin. Só aparência: o cálculo do ELO e o balanceamento não mudam.
 */
export function LevelBadge({ elo, className, size = "sm" }: { elo: number; className?: string; size?: "sm" | "md" }) {
  const levels = useLevels();
  const ranks = useRanks();
  if (ranks) return <RankImage rank={rankForElo(elo, ranks)} size={size} className={className} />;
  const l = levelForElo(elo, levels);
  return (
    <span
      title={`Nível ${l.level} (${l.min}–${l.max} de ELO)`}
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-full border-2 font-display font-bold tabular",
        size === "sm" ? "size-6 text-[11px]" : "size-9 text-sm",
        className,
      )}
      style={{ borderColor: l.color, color: l.color }}
    >
      {l.level}
    </span>
  );
}

/** Imagem da patente (proporção 146×60). */
export function RankImage({
  rank,
  size = "sm",
  className,
}: {
  rank: RankDef;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const [w, h] = size === "sm" ? [58, 24] : size === "md" ? [88, 36] : [146, 60];
  return (
    // eslint-disable-next-line @next/next/no-img-element -- imagens pequenas e estáticas (public/patentes)
    <img
      src={rank.image}
      alt={rank.name}
      title={`${rank.name} (${rank.min}–${rank.max} de ELO)`}
      width={w}
      height={h}
      loading="lazy"
      decoding="async"
      className={cn("inline-block shrink-0 object-contain", className)}
      style={{ width: w, height: h }}
    />
  );
}
