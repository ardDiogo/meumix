"use client";

import { nextRank, rankForElo, type RankDef } from "@/lib/ranks";
import { LevelProgress } from "../dashboard/elo-progress";
import { LevelBadge, RankImage, RankLink } from "./level-badge";
import { useRanks } from "./levels-context";

/**
 * Lista de jogadores: com patentes, só a patente (sem o número do ELO); sem patentes,
 * o nível e o ELO, como antes.
 */
export function PlayerCardElo({ elo }: { elo: number }) {
  const ranks = useRanks();
  if (ranks) return <RankWithBar elo={elo} ranks={ranks} size="md" />;
  return (
    <div className="flex items-center gap-1.5">
      <LevelBadge elo={elo} />
      <span className="font-display text-lg font-bold tabular">{elo}</span>
    </div>
  );
}

/** Perfil: com patentes, o foco é a patente (grande, com o nome); o ELO fica pequeno. */
export function ProfileEloBlock({ elo, delta }: { elo: number; delta: React.ReactNode }) {
  const ranks = useRanks();
  if (!ranks) {
    return (
      <div>
        <div className="text-[11px] font-semibold tracking-wider text-muted uppercase">ELO</div>
        <div className="flex items-center gap-2 sm:justify-end">
          <LevelBadge elo={elo} size="md" link />
          <span className="font-display text-4xl font-bold text-brand tabular">{elo}</span>
        </div>
        {delta}
        <div className="text-[10px] text-subtle">em 30 dias</div>
        <div className="mt-1 w-36 sm:ml-auto">
          <LevelProgress elo={elo} />
        </div>
      </div>
    );
  }
  const rank = rankForElo(elo, ranks);
  const next = nextRank(rank, ranks);
  return (
    <div className="flex flex-col sm:items-end">
      <div className="text-[11px] font-semibold tracking-wider text-muted uppercase">Patente</div>
      <RankLink rank={rank}>
        <RankImage rank={rank} size="lg" />
      </RankLink>
      <div className="mt-1 font-display text-xl font-bold">{rank.name}</div>
      <div className="flex items-center gap-2 text-xs text-muted tabular">
        <span>
          <b className="text-fg">{elo}</b> de ELO
        </span>
        {delta}
      </div>
      <div className="mt-1 w-40">
        <LevelProgress elo={elo} />
      </div>
      {!next && <span className="sr-only">Patente máxima</span>}
    </div>
  );
}

/**
 * Lista de inscritos: com patentes, só a patente (sem o número do ELO); sem patentes,
 * o nível e o ELO, como antes.
 */
export function RegistrationElo({ elo }: { elo: number }) {
  const ranks = useRanks();
  if (ranks) return <RankWithBar elo={elo} ranks={ranks} size="rk" />;
  return (
    <>
      <LevelBadge elo={elo} />
      <span className="w-11 text-right text-sm font-semibold tabular">{elo.toLocaleString("pt-BR")}</span>
    </>
  );
}

/** Ranking: patente (clicável) com a barrinha; sem patentes, o nível como antes. */
export function RankingRank({ elo }: { elo: number }) {
  const ranks = useRanks();
  if (!ranks) return <LevelBadge elo={elo} />;
  return <RankWithBar elo={elo} ranks={ranks} size="rk" link />;
}

const BAR_WIDTH = { sm: 58, rk: 73, md: 88 } as const;

/** Patente com a barrinha de progresso até a próxima (fina e discreta; o número fica no título). */
function RankWithBar({
  elo,
  ranks,
  size,
  link = false,
}: {
  elo: number;
  ranks: readonly RankDef[];
  size: keyof typeof BAR_WIDTH;
  link?: boolean;
}) {
  const rank = rankForElo(elo, ranks);
  const next = nextRank(rank, ranks);
  const pct = next ? Math.min(100, Math.max(0, ((elo - rank.min) / (next.min - rank.min)) * 100)) : 100;
  const img = <RankImage rank={rank} size={size} />;
  return (
    <div className="inline-flex shrink-0 flex-col items-end gap-1">
      {link ? <RankLink rank={rank}>{img}</RankLink> : img}
      <div
        className="h-[3px] overflow-hidden rounded-full bg-border"
        style={{ width: BAR_WIDTH[size] }}
        role="img"
        aria-label={next ? `${Math.round(pct)}% até ${next.name}` : "Patente máxima"}
        title={next ? `Faltam ${next.min - elo} de ELO para ${next.name}` : "Patente máxima"}
      >
        <div className="h-full rounded-full bg-brand/80" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** PICK: patente pequena com a barrinha (sem link: a linha é do time); sem patentes, o nível. */
export function PickRank({ elo }: { elo: number }) {
  const ranks = useRanks();
  if (!ranks) return <LevelBadge elo={elo} />;
  return <RankWithBar elo={elo} ranks={ranks} size="sm" />;
}

/**
 * Selo genérico: com patentes, a patente com a barrinha; sem patentes, o nível como
 * antes. Para listas e cards que mostram o jogador.
 */
export function RankBadge({ elo, size = "sm", link = false }: { elo: number; size?: "sm" | "md"; link?: boolean }) {
  const ranks = useRanks();
  if (!ranks) return <LevelBadge elo={elo} size={size} />;
  return <RankWithBar elo={elo} ranks={ranks} size={size} link={link} />;
}
