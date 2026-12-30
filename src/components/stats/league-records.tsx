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
import { Lantern } from "@/components/ui/lantern";
import { formatDate, formatDecimal, formatInt, formatSigned } from "@/lib/format";
import { mapName } from "@/lib/maps";
import { playerHref } from "@/lib/player-slug";
import {
  RECORD_MIN,
  SHAME_KEYS,
  TALLY_KEYS,
  type LeagueRecord,
  type RecordHolder,
  type RecordKey,
} from "@/lib/records";
import { cn } from "@/lib/utils";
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

const ORDER: RecordKey[] = [
  "kills",
  "adr",
  "rating",
  "winStreak",
  "eloGain",
  "clutches",
  "mvps",
  "bestKd",
  "mostAssists",
  "fewestDeaths",
  "bestWinRate",
  "captainWins",
  "mostMixes",
  "hs",
  "worstKd",
  "mostDeaths",
  "fewestKills",
  "lowestAdr",
  "worstRating",
  "eloDrop",
  "lossStreak",
  "worstWinRate",
  "captainLosses",
  "lanterns",
  "lanternStreak",
  "baiter",
  "firstDeaths",
];

/** Onde e quando: "Mirage · 29 dez", "de 03 nov a 01 dez" ou "até 29 dez". */
function context(meta: Meta, h: RecordHolder) {
  if (!h.date) return null;
  if (meta.span === "streak") return h.fromDate ? `de ${formatDate(h.fromDate)} a ${formatDate(h.date)}` : null;
  if (meta.span === "total") return `até ${formatDate(h.date)}`;
  if (meta.span === "average") return h.count ? `em ${formatInt(h.count)} mixes` : null;
  return [h.mapId ? mapName(h.mapId) : null, formatDate(h.date)].filter(Boolean).join(" · ");
}

/** Ícone pequeno ao lado do título (hall da vergonha). */
function ShameGlyph({ icon: Glyph }: { icon: Meta["icon"] }) {
  return Glyph === "lantern" ? (
    <Lantern glow={false} className="size-3.5" />
  ) : (
    <Glyph className="size-3.5 text-loss" aria-hidden />
  );
}

function Icon({ icon: Glyph }: { icon: Meta["icon"] }) {
  return (
    <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md", "bg-brand/10 text-brand")}>
      {Glyph === "lantern" ? <Lantern glow={false} className="size-5" /> : <Glyph className="size-4" aria-hidden />}
    </span>
  );
}

/** Recorde de um mix leva ao mix; sequências e totais, ao perfil do jogador. */
function target(r: LeagueRecord, player: Player) {
  return r.holder.mixId && !META[r.key].span ? `/mixes/${r.holder.mixId}` : playerHref(player);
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
  const sorted = ORDER.flatMap((k) => records.filter((r) => r.key === k && byId.has(r.holder.playerId)));
  const fame = sorted.filter((r) => !SHAME_KEYS.has(r.key));
  const shame = sorted.filter((r) => SHAME_KEYS.has(r.key));
  const isNew = (r: LeagueRecord) => !TALLY_KEYS.has(r.key) && !!r.holder.date && new Date(r.holder.date) >= newSince;
  const name = (h: RecordHolder | null) => (h ? (byId.get(h.playerId)?.nickname ?? "ex-jogador") : null);

  if (!sorted.length)
    return (
      <p className="mt-6 rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted">
        Ainda sem recordes neste período. Eles aparecem quando houver mixes finalizados com estatísticas.
      </p>
    );

  const hero = latest && byId.has(latest.holder.playerId) ? latest : null;
  const heroMeta = hero ? META[hero.key] : null;

  return (
    <div className="mt-6 flex flex-col gap-6">
      {hero && heroMeta && (
        <section className="flex flex-col gap-3 rounded-xl border border-brand/50 bg-[linear-gradient(100deg,rgba(255,106,0,0.16),transparent_60%)] p-4 sm:flex-row sm:items-center sm:gap-5 sm:p-5">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand text-black">
            <Trophy className="size-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold tracking-[0.14em] text-brand uppercase">Recorde quebrado</p>
            <h2 className="font-display text-lg font-semibold sm:text-xl">
              {name(hero.holder)}: {heroMeta.format(hero.holder.value)} {heroMeta.unit}
              <span className="font-normal text-muted"> · {heroMeta.title.toLowerCase()}</span>
            </h2>
            {hero.previous && (
              <p className="text-sm text-muted">
                Passou {name(hero.previous)}, que tinha {heroMeta.format(hero.previous.value)}.
              </p>
            )}
          </div>
          {hero.holder.mixId && (
            <Link
              prefetch={false}
              href={`/mixes/${hero.holder.mixId}`}
              className="inline-flex h-11 shrink-0 items-center justify-center rounded-md border border-brand/60 px-4 text-sm font-semibold text-brand hover:bg-brand/10"
            >
              Ver o mix
            </Link>
          )}
        </section>
      )}

      <section>
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-sm font-semibold tracking-wide text-muted uppercase">Hall da fama</h2>
          <span className="text-xs text-subtle">Só mixes finalizados contam</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {fame.map((r) => {
            const meta = META[r.key];
            const player = byId.get(r.holder.playerId)!;
            const ctx = context(meta, r.holder);
            return (
              <Link
                prefetch={false}
                key={r.key}
                href={target(r, player)}
                title={r.holder.mixId && !meta.span ? "Ver o mix" : "Ver o jogador"}
                className={cn(
                  "group flex flex-col gap-2.5 rounded-xl border bg-surface p-3 transition-colors hover:bg-surface-2 sm:gap-3 sm:p-4",
                  isNew(r) ? "border-brand" : "border-border hover:border-brand/50",
                )}
              >
                <div className="flex items-center gap-2">
                  <Icon icon={meta.icon} />
                  <h3 className="flex-1 text-sm font-semibold text-muted">{meta.title}</h3>
                  {isNew(r) && (
                    <span className="rounded-full bg-brand px-2 py-0.5 text-[10px] font-bold tracking-widest text-black">
                      NOVO
                    </span>
                  )}
                </div>
                <div className="hidden items-baseline gap-2 sm:flex">
                  <span className="font-display text-4xl leading-none font-bold tabular">
                    {meta.format(r.holder.value)}
                  </span>
                  <span className="text-sm text-subtle">{meta.unit}</span>
                </div>
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={player.nickname} src={player.avatarUrl} size="md" className="sm:size-14 sm:text-lg" />
                  <span className="flex min-w-0 flex-col">
                    <span
                      className={cn(
                        "truncate text-sm font-semibold group-hover:text-brand",
                        player.id === viewerId && "text-brand",
                      )}
                    >
                      {player.nickname}
                    </span>
                    {ctx && <span className="text-xs text-subtle">{ctx}</span>}
                  </span>
                  <span className="ml-auto flex shrink-0 items-baseline gap-1 pl-2 sm:hidden">
                    <span className="font-display text-2xl leading-none font-bold tabular">
                      {meta.format(r.holder.value)}
                    </span>
                    <span className="text-xs text-subtle">{meta.unit}</span>
                  </span>
                </div>
                <p className="mt-auto border-t border-border pt-2 text-[11px] text-subtle sm:text-xs">
                  {r.previous
                    ? `antes: ${meta.format(r.previous.value)} · ${name(r.previous)}`
                    : (meta.hint ?? "primeiro a marcar")}
                </p>
              </Link>
            );
          })}
        </div>
      </section>

      {shame.length > 0 && (
        <section>
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-sm font-semibold tracking-wide text-loss uppercase">Hall da vergonha</h2>
            <span className="text-xs text-subtle">Para a resenha</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {shame.map((r) => {
              const meta = META[r.key];
              const player = byId.get(r.holder.playerId)!;
              const ctx = context(meta, r.holder);
              return (
                <Link
                  prefetch={false}
                  key={r.key}
                  href={target(r, player)}
                  title={r.holder.mixId && !meta.span ? "Ver o mix" : "Ver o jogador"}
                  className="group flex min-w-0 items-center gap-3 rounded-xl border border-loss/30 bg-loss/5 p-3 transition-colors hover:border-loss/60 hover:bg-loss/10"
                >
                  <Avatar name={player.nickname} src={player.avatarUrl} size="md" className="sm:size-12" />
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="flex items-center gap-1.5 text-xs text-muted">
                      <ShameGlyph icon={meta.icon} />
                      {meta.title}
                    </span>
                    <span className="truncate text-sm font-semibold group-hover:text-brand">
                      {player.nickname}
                      {ctx && <span className="font-normal text-subtle"> · {ctx}</span>}
                    </span>
                  </div>
                  <span className="font-display text-2xl font-bold text-loss tabular">
                    {meta.format(r.holder.value)}
                  </span>
                </Link>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
