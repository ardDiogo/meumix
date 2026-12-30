import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import {
  ArrowDownRight,
  CalendarCheck,
  Handshake,
  Shield,
  Swords,
  BatteryLow,
  ChartColumn,
  CircleSlash,
  Crown,
  DoorOpen,
  HeartCrack,
  Percent,
  StarOff,
  Crosshair,
  Flame,
  Footprints,
  ShieldCheck,
  Skull,
  Star,
  Target,
  TrendingDown,
  TrendingUp,
  Trophy,
} from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { formatDate, formatDecimal, formatInt, formatSigned } from "@/lib/format";
import { mapName } from "@/lib/maps";
import { playerHref } from "@/lib/player-slug";
import { RECORD_MIN, TALLY_KEYS, type LeagueRecord, type RecordHolder, type RecordKey } from "@/lib/records";
import { cn } from "@/lib/utils";
import { RecordsTabs } from "./records-tabs";
import type { Player } from "@/types/domain";

type Meta = {
  title: string;
  unit: string;
  icon: LucideIcon | "lantern";
  format: (n: number) => string;
  /** Período em vez de um mix (sequências e totais). */
  span?: "streak" | "total" | "average";
  hint?: string;
};

const META: Record<RecordKey, Meta> = {
  kills: { title: "Mais kills num mix", unit: "kills", icon: Crosshair, format: formatInt },
  adr: { title: "Maior ADR num mix", unit: "ADR", icon: ChartColumn, format: (n) => formatDecimal(n, 1) },
  rating: { title: "Maior nota num mix", unit: "nota", icon: Star, format: (n) => formatDecimal(n, 2) },
  winStreak: { title: "Maior sequência de vitórias", unit: "seguidas", icon: Flame, format: formatInt, span: "streak" },
  eloGain: { title: "Maior subida de ELO num mix", unit: "ELO", icon: TrendingUp, format: (n) => `+${formatInt(n)}` },
  clutches: { title: "Mais clutches num mix", unit: "clutches", icon: ShieldCheck, format: formatInt },
  mvps: { title: "Mais MVPs", unit: "MVPs", icon: Trophy, format: formatInt, span: "total" },
  bestKd: { title: "Melhor KD num mix", unit: "KD", icon: Swords, format: (n) => formatDecimal(n, 2) },
  mostAssists: { title: "Mais assistências num mix", unit: "assists", icon: Handshake, format: formatInt },
  fewestDeaths: { title: "Menos mortes num mix", unit: "mortes", icon: Shield, format: formatInt },
  bestWinRate: {
    title: "Melhor aproveitamento",
    unit: "vitórias",
    icon: Percent,
    format: (n) => `${formatInt(n)}%`,
    span: "average",
  },
  captainWins: { title: "Capitão com mais vitórias", unit: "vitórias", icon: Crown, format: formatInt, span: "total" },
  mostMixes: {
    title: "Rato de mix · mais mixes jogados",
    unit: "mixes",
    icon: CalendarCheck,
    format: formatInt,
    span: "total",
  },
  hs: {
    title: "Maior % de HS num mix",
    unit: "HS",
    icon: Target,
    format: (n) => `${formatInt(n)}%`,
    hint: `mín. ${RECORD_MIN.hsKills} kills`,
  },
  worstKd: { title: "Pior KD num mix", unit: "KD", icon: Skull, format: (n) => formatDecimal(n, 2) },
  lossStreak: {
    title: "Maior sequência de derrotas",
    unit: "seguidas",
    icon: TrendingDown,
    format: formatInt,
    span: "streak",
  },
  baiter: {
    title: "Baiter · menos first kills por mix",
    unit: "FK/mix",
    icon: Footprints,
    format: (n) => formatDecimal(n, 2),
    span: "average",
  },
  mostDeaths: { title: "Mais mortes num mix", unit: "mortes", icon: HeartCrack, format: formatInt },
  fewestKills: { title: "Menos kills num mix", unit: "kills", icon: CircleSlash, format: formatInt },
  lowestAdr: {
    title: "Turista · menor ADR num mix",
    unit: "ADR",
    icon: BatteryLow,
    format: (n) => formatDecimal(n, 1),
  },
  eloDrop: { title: "Maior queda de ELO num mix", unit: "ELO", icon: ArrowDownRight, format: formatSigned },
  worstRating: { title: "Pior nota num mix", unit: "nota", icon: StarOff, format: (n) => formatDecimal(n, 2) },
  captainLosses: {
    title: "Capitão com mais derrotas",
    unit: "derrotas",
    icon: Crown,
    format: formatInt,
    span: "total",
  },
  lanternStreak: {
    title: "Mais lanternas seguidas",
    unit: "seguidas",
    icon: "lantern",
    format: formatInt,
    span: "streak",
  },
  worstWinRate: {
    title: "Pior aproveitamento",
    unit: "vitórias",
    icon: Percent,
    format: (n) => `${formatInt(n)}%`,
    span: "average",
  },
  firstDeaths: { title: "Mais vezes morto primeiro num mix", unit: "vezes", icon: DoorOpen, format: formatInt },
  lanterns: { title: "Mais vezes lanterna", unit: "vezes", icon: "lantern", format: formatInt, span: "total" },
};

/** Pares: a fama à esquerda, o oposto da vergonha à direita (o mesmo número pelos dois lados). */
const GROUPS: { title: string; pairs: [RecordKey, RecordKey | null][] }[] = [
  {
    title: "No mix",
    pairs: [
      ["kills", "fewestKills"],
      ["adr", "lowestAdr"],
      ["rating", "worstRating"],
      ["bestKd", "worstKd"],
      ["fewestDeaths", "mostDeaths"],
      ["eloGain", "eloDrop"],
      ["clutches", "firstDeaths"],
      ["hs", null],
    ],
  },
  {
    title: "Sequências e temporada",
    pairs: [
      ["winStreak", "lossStreak"],
      ["bestWinRate", "worstWinRate"],
      ["captainWins", "captainLosses"],
      ["mvps", "lanterns"],
      ["mostAssists", "baiter"],
      ["mostMixes", "lanternStreak"],
    ],
  },
];

/** Onde e quando: "Mirage · 29 dez", "de 03 nov a 01 dez" ou "até 29 dez". */
function context(meta: Meta, h: RecordHolder) {
  if (!h.date) return null;
  if (meta.span === "streak") return h.fromDate ? `de ${formatDate(h.fromDate)} a ${formatDate(h.date)}` : null;
  if (meta.span === "total") return `até ${formatDate(h.date)}`;
  if (meta.span === "average") return h.count ? `em ${formatInt(h.count)} mixes` : null;
  return [h.mapId ? mapName(h.mapId) : null, formatDate(h.date)].filter(Boolean).join(" · ");
}

/** Recorde de um mix leva ao mix; sequências e totais, ao perfil do jogador. */
function target(r: LeagueRecord, player: Player) {
  return r.holder.mixId && !META[r.key].span ? `/mixes/${r.holder.mixId}` : playerHref(player);
}

const short = (title: string) => title.replace(/ num mix$/, "");

type CellProps = {
  r: LeagueRecord;
  player: Player;
  shame: boolean;
  isNew: boolean;
  viewer: boolean;
  previousName: string | null;
};

function Cell({ r, player, shame, isNew, viewer, previousName }: CellProps) {
  const meta = META[r.key];
  const ctx = context(meta, r.holder);
  const under = r.previous
    ? `antes ${meta.format(r.previous.value)} · ${previousName}`
    : meta.unit && !meta.format(r.holder.value).endsWith("%")
      ? meta.unit
      : null;
  return (
    <Link
      prefetch={false}
      href={target(r, player)}
      title={r.holder.mixId && !meta.span ? "Ver o mix" : "Ver o jogador"}
      className={cn(
        "group flex h-[4.5rem] min-w-0 items-center gap-3 rounded-xl border px-3 transition-colors sm:px-3.5",
        shame
          ? "border-loss/30 bg-loss/5 hover:border-loss/60 hover:bg-loss/10"
          : isNew
            ? "border-brand bg-surface hover:bg-surface-2"
            : "border-border bg-surface hover:border-brand/50 hover:bg-surface-2",
      )}
    >
      <Avatar name={player.nickname} src={player.avatarUrl} size="md" className="sm:size-11" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted">
          <span className="truncate">{short(meta.title)}</span>
          {isNew && (
            <span className="shrink-0 rounded-full bg-brand px-1.5 text-[9px] leading-4 font-bold tracking-widest text-black">
              NOVO
            </span>
          )}
        </span>
        <span className={cn("truncate text-sm font-semibold group-hover:text-brand", viewer && !shame && "text-brand")}>
          {player.nickname}
        </span>
        {ctx && <span className="truncate text-[11px] text-subtle">{ctx}</span>}
      </span>
      <span className="flex shrink-0 flex-col items-end gap-0.5">
        <span className={cn("font-display text-2xl leading-none font-bold tabular", shame ? "text-loss" : "text-fg")}>
          {meta.format(r.holder.value)}
        </span>
        {under && <span className="max-w-32 truncate text-[10px] text-subtle">{under}</span>}
      </span>
    </Link>
  );
}

function Empty() {
  return (
    <div className="hidden h-[4.5rem] items-center justify-center rounded-xl border border-dashed border-border text-xs text-subtle md:flex">
      Sem dados ainda
    </div>
  );
}

export function LeagueRecords({
  records,
  latest,
  players,
  viewerId,
  newSince,
}: {
  records: LeagueRecord[];
  latest: LeagueRecord | null;
  players: Player[];
  viewerId: string | null;
  /** Recordes feitos a partir desta data levam o selo "Novo". */
  newSince: Date;
}) {
  const byId = new Map(players.map((p) => [p.id, p]));
  const byKey = new Map(records.filter((r) => byId.has(r.holder.playerId)).map((r) => [r.key, r]));
  const isNew = (r: LeagueRecord) => !TALLY_KEYS.has(r.key) && !!r.holder.date && new Date(r.holder.date) >= newSince;
  const name = (h: RecordHolder | null) => (h ? (byId.get(h.playerId)?.nickname ?? "ex-jogador") : null);

  if (!byKey.size)
    return (
      <p className="mt-6 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
        Ainda sem recordes neste período. Eles aparecem quando houver mixes finalizados com estatísticas.
      </p>
    );

  const cell = (key: RecordKey | null, shame: boolean) => {
    const r = key ? byKey.get(key) : undefined;
    if (!r) return null;
    const player = byId.get(r.holder.playerId)!;
    return (
      <Cell
        key={r.key}
        r={r}
        player={player}
        shame={shame}
        isNew={!shame && isNew(r)}
        viewer={player.id === viewerId}
        previousName={name(r.previous)}
      />
    );
  };
  // Só os pares com pelo menos um lado.
  const groups = GROUPS.map((g) => ({
    ...g,
    pairs: g.pairs.filter(([f, v]) => byKey.has(f) || (v != null && byKey.has(v))),
  })).filter((g) => g.pairs.length);

  const hero = latest && byId.has(latest.holder.playerId) ? latest : null;
  const heroMeta = hero ? META[hero.key] : null;
  const heroPlayer = hero ? byId.get(hero.holder.playerId)! : null;

  const label = (title: string) => (
    <h3 className="pt-1 text-[11px] font-bold tracking-[0.12em] text-subtle uppercase">{title}</h3>
  );
  const list = (shame: boolean) =>
    groups.map((g) => {
      const cells = g.pairs.map(([f, v]) => cell(shame ? v : f, shame)).filter(Boolean);
      return cells.length ? (
        <div key={g.title} className="flex flex-col gap-2">
          {label(g.title)}
          {cells}
        </div>
      ) : null;
    });

  return (
    <div className="mt-6 flex flex-col gap-5">
      {hero && heroMeta && heroPlayer && (
        <section className="flex flex-col gap-3 rounded-xl border border-brand/50 bg-[linear-gradient(100deg,rgba(255,106,0,0.16),transparent_60%)] p-4 sm:flex-row sm:items-center sm:gap-4 sm:p-5">
          <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
            <Avatar name={heroPlayer.nickname} src={heroPlayer.avatarUrl} size="md" className="sm:size-12" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-bold tracking-[0.14em] text-brand uppercase">Recorde quebrado</p>
              <h2 className="font-display text-base font-semibold sm:text-xl">
                {heroPlayer.nickname}: {heroMeta.format(hero.holder.value)} {heroMeta.unit}
                <span className="font-normal text-muted"> · {heroMeta.title.toLowerCase()}</span>
              </h2>
              {hero.previous && (
                <p className="text-sm text-muted">
                  Passou {name(hero.previous)}, que tinha {heroMeta.format(hero.previous.value)}.
                </p>
              )}
            </div>
          </div>
          <Link
            prefetch={false}
            href={target(hero, heroPlayer)}
            className="inline-flex h-11 shrink-0 items-center justify-center rounded-md border border-brand/60 px-4 text-sm font-semibold text-brand hover:bg-brand/10"
          >
            {hero.holder.mixId && !heroMeta.span ? "Ver o mix" : "Ver o jogador"}
          </Link>
        </section>
      )}

      {/* Computador: fama e vergonha lado a lado, uma linha por estatística. */}
      <div className="hidden flex-col gap-2 md:flex">
        <div className="grid grid-cols-2 gap-3">
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold tracking-wide text-brand uppercase">
            <span className="size-2 rounded-full bg-brand" aria-hidden />
            Hall da fama
          </h2>
          <h2 className="flex items-center gap-2 font-display text-sm font-semibold tracking-wide text-loss uppercase">
            <span className="size-2 rounded-full bg-loss" aria-hidden />
            Hall da vergonha
          </h2>
        </div>
        {groups.map((g) => (
          <div key={g.title} className="flex flex-col gap-2">
            {label(g.title)}
            {g.pairs.map(([f, v]) => (
              <div key={f} className="grid grid-cols-2 gap-3">
                {cell(f, false) ?? <Empty />}
                {cell(v, true) ?? <Empty />}
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Celular: abas. */}
      <RecordsTabs fame={list(false)} shame={list(true)} />

      <p className="text-xs text-subtle">
        Só mixes finalizados contam. Clique num recorde para ver o mix (ou o jogador, nas sequências e totais).
      </p>
    </div>
  );
}
