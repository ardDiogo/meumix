"use client";

import Link from "next/link";
import { levelForElo } from "@/lib/levels";
import { rankForElo, type RankDef } from "@/lib/ranks";
import { cn } from "@/lib/utils";
import { useLevels, useRanks } from "./levels-context";

/**
 * Selo do jogador pelo ELO: a patente (se ligada no admin) ou o nível (1–10) com as
 * faixas do admin. Só aparência: o cálculo do ELO e o balanceamento não mudam.
 */
export function LevelBadge({
  elo,
  className,
  size = "sm",
  rankSize,
  link = false,
}: {
  elo: number;
  className?: string;
  size?: "sm" | "md";
  /** Tamanho da patente (padrão: o mesmo de `size`). */
  rankSize?: RankSize;
  /** Patente clicável: abre a página das patentes (no celular, é como ver o nome). */
  link?: boolean;
}) {
  const levels = useLevels();
  const ranks = useRanks();
  if (ranks) {
    const rank = rankForElo(elo, ranks);
    const img = <RankImage rank={rank} size={rankSize ?? size} className={className} />;
    return link ? <RankLink rank={rank}>{img}</RankLink> : img;
  }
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

type RankSize = "sm" | "rk" | "md" | "lg";
const RANK_SIZES: Record<RankSize, [number, number]> = { sm: [58, 24], rk: [73, 30], md: [88, 36], lg: [146, 60] };

/** Link para a página das patentes, na patente indicada. */
export function RankLink({ rank, children }: { rank: RankDef; children: React.ReactNode }) {
  return (
    <Link
      prefetch={false}
      href={`/patentes#patente-${rank.rank}`}
      aria-label={`${rank.name}: ver todas as patentes`}
      className="inline-flex shrink-0 rounded transition-opacity hover:opacity-80"
    >
      {children}
    </Link>
  );
}

/** Nome da patente do ELO (só com as patentes ligadas). */
export function RankName({ elo, className }: { elo: number; className?: string }) {
  const ranks = useRanks();
  if (!ranks) return null;
  return <span className={className}>{rankForElo(elo, ranks).name}</span>;
}

/** Imagem da patente (proporção 146×60). */
export function RankImage({ rank, size = "sm", className }: { rank: RankDef; size?: RankSize; className?: string }) {
  const [w, h] = RANK_SIZES[size];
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
