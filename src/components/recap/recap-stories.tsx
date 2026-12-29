"use client";

import {
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Download,
  Loader2,
  Map as MapIcon,
  Share2,
  Skull,
  Star,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { formatDecimal } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { RecapView } from "@/services/recap";
import { RankImage } from "../players/level-badge";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function Label({ children }: { children: React.ReactNode }) {
  return <div className="text-[11px] font-bold tracking-[0.14em] text-brand uppercase">{children}</div>;
}

function Title({ children }: { children: React.ReactNode }) {
  return <h2 className="font-display text-[28px] leading-[1.08] font-bold">{children}</h2>;
}

function Tile({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: string; tone?: string }) {
  return (
    <div className="rounded-xl border border-border bg-surface px-4 py-3">
      <div className="text-xs text-muted">{label}</div>
      <div className={cn("font-display text-3xl font-bold", tone)}>{value}</div>
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  );
}

function Row({ icon: Icon, label, value, hint }: { icon: typeof Star; label: string; value: string; hint: string }) {
  return (
    <div className="flex items-center gap-3.5 rounded-xl border border-border bg-surface px-4 py-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-brand">
        <Icon className="size-5" aria-hidden />
      </span>
      <div className="min-w-0">
        <div className="text-xs text-muted">{label}</div>
        <div className="text-[17px] leading-snug font-bold break-words">{value}</div>
        <div className="text-xs text-muted">{hint}</div>
      </div>
    </div>
  );
}

/** Gráfico simples do ELO na temporada (pico marcado). */
function EloLine({ points, peak }: { points: number[]; peak: number }) {
  if (points.length < 2) return null;
  const W = 300;
  const H = 100;
  const min = Math.min(...points);
  const max = Math.max(...points);
  const span = Math.max(1, max - min);
  const x = (i: number) => (i / (points.length - 1)) * W;
  const y = (v: number) => 14 + (1 - (v - min) / span) * (H - 22);
  const peakIndex = points.indexOf(peak);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-24 w-full overflow-visible"
      role="img"
      aria-label={`ELO na temporada, pico de ${peak}`}
    >
      <polyline
        points={points.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
        fill="none"
        stroke="var(--color-brand)"
        strokeWidth={3}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {peakIndex >= 0 && (
        <>
          <circle cx={x(peakIndex)} cy={y(peak)} r={5} fill="var(--color-brand)" />
          <text x={x(peakIndex)} y={y(peak) - 9} fill="var(--color-fg)" fontSize={11} textAnchor="middle">
            {peak}
          </text>
        </>
      )}
    </svg>
  );
}

export function RecapStories({ view }: { view: RecapView }) {
  const { me, league, year } = view;
  const [index, setIndex] = useState(0);

  // Imagem do card (PNG): baixada quando chega no último card, para compartilhar logo após o clique.
  const [image, setImage] = useState<File | null>(null);
  const [imageState, setImageState] = useState<"idle" | "loading" | "error">("idle");
  const fileName = `recap-${year}-${(view.nickname ?? "meumix").replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}.png`;

  const shareText = () => {
    const url = `${window.location.origin}/recap`;
    const parts = me
      ? [
          `Meu Recap ${year} no ${view.leagueName}:`,
          `${plural(me.stats.mixes, "mix", "mixes")}, ${me.stats.kills} kills, ${formatDecimal(me.stats.winRate, 0)}% de vitórias`,
          me.rank
            ? `patente ${me.rank.current.name} (pico ${me.rank.peak.name})`
            : `ELO ${me.elo.end} (pico ${me.elo.peak})`,
        ]
      : [`Recap ${year} do ${view.leagueName}`];
    return `${parts.join(" · ")}. Veja o seu: ${url}`;
  };

  const download = () => {
    if (!image) return;
    const url = URL.createObjectURL(image);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Baixa a imagem uma vez, ao chegar no último card. Sem cancelar na troca de estado
  // (antes o "carregando" cancelava o próprio download e o botão ficava girando).
  const started = useRef(false);
  const loadImage = () => {
    if (started.current) return;
    started.current = true;
    setImageState("loading");
    fetch("/api/recap/card")
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
      .then((blob) => {
        setImage(new File([blob], fileName, { type: "image/png" }));
        setImageState("idle");
      })
      .catch(() => {
        started.current = false; // permite tentar de novo
        setImageState("error");
      });
  };

  const share = async () => {
    const text = shareText();
    // Celular: o menu de compartilhar com a imagem e o texto.
    if (image && navigator.canShare?.({ files: [image] })) {
      try {
        await navigator.share({ files: [image], text });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    if (!image && navigator.share) {
      try {
        await navigator.share({ title: `Recap ${year}`, text });
        return;
      } catch (e) {
        if ((e as Error).name === "AbortError") return;
      }
    }
    // Computador: baixa a imagem e abre o WhatsApp com o texto (anexe a imagem baixada).
    if (image) {
      download();
      toast.success("Imagem baixada. Anexe no WhatsApp junto com o texto.");
    }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/recap`);
      toast.success("Link copiado.");
    } catch {
      toast.error("Não foi possível copiar.");
    }
  };

  const slides: React.ReactNode[] = [];

  slides.push(
    <div key="capa" className="flex h-full flex-col justify-between">
      <div className="pointer-events-none absolute top-40 -right-28 size-80 rounded-full border-[44px] border-brand opacity-10" />
      <div className="space-y-1">
        <Label>{view.leagueName}</Label>
        <div className="text-sm text-muted">Temporada {year}</div>
      </div>
      <div className="space-y-3">
        <h1 className="font-display text-[64px] leading-[0.92] font-bold tracking-tight">
          {me ? "Seu" : "O"}
          <br />
          Recap
          <br />
          <span className="text-brand">{year}</span>
        </h1>
        <p className="text-[17px] leading-snug text-fg/80">
          {me
            ? `${view.nickname ?? "Jogador"}, bora ver como foi a sua temporada no mix?`
            : `Você não jogou no ${view.leagueName} em ${year}, mas dá para ver como foi a liga.`}
        </p>
      </div>
      <div className="text-center text-xs text-subtle">Toque nos lados para avançar ou voltar</div>
    </div>,
  );

  if (me) {
    const s = me.stats;
    slides.push(
      <div key="numeros" className="flex h-full flex-col gap-5">
        <div className="space-y-1.5">
          <Label>Seus números</Label>
          <Title>
            Você entrou em campo <span className="text-brand">{plural(s.mixes, "vez", "vezes")}</span>
          </Title>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Tile label="Vitórias" value={s.wins} hint={`${formatDecimal(s.winRate, 0)}% de win rate`} />
          <Tile label="Kills" value={s.kills} hint={`${me.killsPerMix} por mix`} />
          <Tile
            label="K/D"
            value={formatDecimal(s.kd, 2)}
            hint={s.adr != null ? `ADR ${formatDecimal(s.adr, 1)}` : undefined}
          />
          <Tile
            label="First kills"
            value={s.firstKills}
            hint={s.kast != null ? `KAST ${formatDecimal(s.kast, 0)}%` : undefined}
          />
        </div>
        <div className="space-y-2.5 rounded-xl border border-border bg-surface px-4 py-3">
          <div className="text-xs text-muted">Seus {plural(me.results.length, "mix", "mixes")}</div>
          <div className="flex gap-1">
            {me.results.map((r, i) => (
              <span
                key={i}
                title={r === "win" ? "Vitória" : r === "loss" ? "Derrota" : "Empate"}
                className={cn(
                  "h-6 min-w-1 flex-1 rounded",
                  r === "win" ? "bg-win" : r === "loss" ? "bg-loss" : "bg-surface-3",
                )}
              />
            ))}
          </div>
          <div className="flex gap-3.5 text-[11px] text-muted">
            <span className="text-win">■ vitória</span>
            <span>■ empate</span>
            <span className="text-loss">■ derrota</span>
          </div>
        </div>
        <p className="text-sm leading-snug text-fg/80">
          {me.presencePct >= 50 ? (
            <>
              Mais mixes que <b className="text-fg">{me.presencePct}%</b> da liga. Presença garantida.
            </>
          ) : (
            <>Em {year + 1} tem mais mix te esperando.</>
          )}
        </p>
      </div>,
    );

    slides.push(
      <div key="patente" className="flex h-full flex-col gap-5">
        <div className="space-y-1.5">
          <Label>{me.rank ? "Sua patente" : "Seu ELO"}</Label>
          <Title>
            {me.rank ? (
              <>
                Você chegou a <span className="text-brand">{me.rank.peak.name}</span>
              </>
            ) : (
              <>
                Pico de <span className="text-brand">{me.elo.peak}</span> de ELO
              </>
            )}
          </Title>
          {me.peakDay && (
            <p className="text-sm text-muted">
              Pico de {me.elo.peak} de ELO em {me.peakDay}
            </p>
          )}
        </div>
        {me.rank && (
          <div className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-surface px-4 py-5">
            <div className="flex flex-col items-center gap-2">
              <RankImage rank={me.rank.peak} size="md" />
              <span className="text-xs text-muted">Pico · {me.rank.peak.name}</span>
            </div>
            <ChevronRight className="size-5 text-subtle" aria-hidden />
            <div className="flex flex-col items-center gap-2">
              <RankImage rank={me.rank.current} size="md" />
              <span className="text-xs text-muted">Hoje · {me.rank.current.name}</span>
            </div>
          </div>
        )}
        <div className="space-y-2 rounded-2xl border border-border bg-surface px-4 py-3">
          <div className="flex justify-between text-xs text-muted">
            <span>Seu ELO na temporada</span>
            <span>
              {me.elo.start} → {me.elo.end}
            </span>
          </div>
          <EloLine points={me.elo.series.map((p) => p.elo)} peak={me.elo.peak} />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Tile
            label="Maior subida"
            value={me.elo.bestGain ? `+${me.elo.bestGain.delta}` : "—"}
            hint={me.bestGainDay ? `em ${me.bestGainDay}` : undefined}
            tone={me.elo.bestGain ? "text-win" : undefined}
          />
          {me.rank ? (
            <Tile
              label="Patentes por onde passou"
              value={me.rank.visited}
              hint={me.rank.visited > 1 ? `de ${me.rank.lowest.name} a ${me.rank.peak.name}` : me.rank.peak.name}
            />
          ) : (
            <Tile
              label="Saldo na temporada"
              value={`${me.elo.end - me.elo.start >= 0 ? "+" : ""}${me.elo.end - me.elo.start}`}
            />
          )}
        </div>
      </div>,
    );

    const awards = [
      plural(s.mvps, "MVP", "MVPs"),
      plural(me.coringas, "Coringa", "Coringas"),
      plural(s.lanterns, "Lanterna", "Lanternas"),
    ].join(" · ");
    slides.push(
      <div key="destaques" className="flex h-full flex-col gap-3">
        <div className="mb-1.5 space-y-1.5">
          <Label>Seus destaques</Label>
          <Title>Os momentos da sua temporada</Title>
        </div>
        {me.bestGame && (
          <Row
            icon={Crosshair}
            label="Melhor jogo"
            value={`${me.bestGame.kills} kills na ${me.bestGame.map}`}
            hint={[
              me.bestGame.day,
              `${me.bestGame.kills}/${me.bestGame.deaths}`,
              me.bestGame.score
                ? `${me.bestGame.won ? "vitória" : me.bestGame.won === false ? "derrota" : "empate"} ${me.bestGame.score[0]}–${me.bestGame.score[1]}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          />
        )}
        {me.favoriteMap && (
          <Row
            icon={MapIcon}
            label="Seu mapa"
            value={me.favoriteMap.map}
            hint={`${plural(me.favoriteMap.played, "jogo", "jogos")} · ${Math.round((me.favoriteMap.wins / me.favoriteMap.played) * 100)}% de vitórias`}
          />
        )}
        {me.partner && (
          <Row
            icon={Users}
            label="Dupla mais frequente"
            value={me.partner.player.nickname}
            hint={`${plural(me.partner.together, "mix", "mixes")} no mesmo time · ${plural(me.partner.wins, "vitória", "vitórias")}`}
          />
        )}
        {me.nemesis && (
          <Row
            icon={Skull}
            label="Seu carrasco"
            value={me.nemesis.player.nickname}
            hint={`venceu você em ${me.nemesis.losses} dos ${me.nemesis.meetings} confrontos`}
          />
        )}
        <Row icon={Star} label="Prêmios" value={awards} hint="MVP do mix, Coringa e Lanterna" />
      </div>,
    );
  }

  const leagueRows = [
    league.mostMvps && ["Mais MVPs", league.mostMvps.player.nickname, plural(league.mostMvps.value, "MVP", "MVPs")],
    league.bestKd && ["Melhor K/D", league.bestKd.player.nickname, formatDecimal(league.bestKd.value, 2)],
    league.biggestGain && ["Maior evolução", league.biggestGain.player.nickname, `+${league.biggestGain.value} ELO`],
    league.mostPresent && [
      "Mais presente",
      league.mostPresent.player.nickname,
      plural(league.mostPresent.value, "mix", "mixes"),
    ],
    league.mostCoringas && ["Mais Coringas", league.mostCoringas.player.nickname, String(league.mostCoringas.value)],
    league.topMapName && league.topMap && ["Mapa da liga", league.topMapName, `jogado ${league.topMap.played}×`],
  ].filter((r): r is string[] => !!r);

  slides.push(
    <div key="liga" className="flex h-full flex-col gap-4">
      <div className="space-y-1.5">
        <Label>
          {view.leagueName} em {year}
        </Label>
        <Title>
          {plural(league.mixes, "mix", "mixes")}, {plural(league.players, "jogador", "jogadores")}
        </Title>
      </div>
      {league.top && (
        <div className="flex items-center gap-4 rounded-2xl border border-brand bg-surface px-4 py-4">
          {league.topRank && <RankImage rank={league.topRank} size="md" />}
          <div className="min-w-0">
            <div className="text-xs text-muted">Topo do ranking</div>
            <div className="truncate text-xl font-extrabold">{league.top.player.nickname}</div>
            <div className="text-xs text-muted">
              {league.topRank ? league.topRank.name : `${league.top.elo} de ELO`}
            </div>
          </div>
        </div>
      )}
      <div className="flex flex-col">
        {leagueRows.map(([label, who, value]) => (
          <div key={label} className="flex items-center gap-3 border-b border-border/60 py-3">
            <span className="w-32 shrink-0 text-xs text-muted">{label}</span>
            <span className="min-w-0 flex-1 truncate text-[15px] font-bold">{who}</span>
            <span className="text-[13px] font-semibold whitespace-nowrap text-brand">{value}</span>
          </div>
        ))}
      </div>
    </div>,
  );

  slides.push(
    <div key="fim" className="flex h-full flex-col gap-5">
      <div className="space-y-1.5">
        <Label>Fim da temporada</Label>
        <Title>{me ? "Compartilhe o seu Recap" : `Nos vemos em ${year + 1}`}</Title>
      </div>
      {me && (
        <div className="relative space-y-4 overflow-hidden rounded-2xl border border-border bg-surface p-5">
          <div className="pointer-events-none absolute -top-14 -right-14 size-44 rounded-full border-[26px] border-brand opacity-15" />
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-display text-[15px] font-bold">
              meumix · <span className="text-brand">Recap {year}</span>
            </span>
            <span className="truncate text-[11px] text-muted">{view.leagueName}</span>
          </div>
          <div className="flex items-center gap-3.5">
            {me.rank && <RankImage rank={me.rank.current} size="rk" />}
            <div className="min-w-0">
              <div className="truncate text-[22px] font-extrabold">{view.nickname}</div>
              <div className="text-xs text-muted">
                {me.rank
                  ? `${me.rank.current.name} · pico ${me.rank.peak.name}`
                  : `ELO ${me.elo.end} · pico ${me.elo.peak}`}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              [String(me.stats.mixes), me.stats.mixes === 1 ? "mix" : "mixes"],
              [String(me.stats.kills), "kills"],
              [`${formatDecimal(me.stats.winRate, 0)}%`, "vitórias"],
            ].map(([v, l]) => (
              <div key={l} className="rounded-lg bg-bg px-1 py-2.5">
                <div className="font-display text-[22px] font-bold">{v}</div>
                <div className="text-[11px] text-muted">{l}</div>
              </div>
            ))}
          </div>
          <div className="text-[13px] text-fg/80">
            {[
              me.bestGame && `Melhor jogo: ${me.bestGame.kills} kills na ${me.bestGame.map}`,
              me.favoriteMap && `Mapa: ${me.favoriteMap.map}`,
              me.partner && `Dupla: ${me.partner.player.nickname}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>
      )}
      <div className="relative z-10 mt-auto flex flex-col gap-2.5">
        <button
          type="button"
          onClick={share}
          className="flex items-center justify-center gap-2 rounded-xl bg-brand py-3.5 font-bold text-brand-fg transition-colors hover:bg-brand-hover"
        >
          <Share2 className="size-4" aria-hidden /> Compartilhar
        </button>
        {me && (
          <button
            type="button"
            onClick={() => (image ? download() : loadImage())}
            disabled={imageState === "loading"}
            className="flex items-center justify-center gap-2 rounded-xl border border-border py-3 text-sm font-semibold hover:bg-surface-2 disabled:opacity-60"
          >
            {imageState === "loading" ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Download className="size-4" aria-hidden />
            )}
            {imageState === "error" ? "Tentar de novo" : "Baixar imagem"}
          </button>
        )}
        <button type="button" onClick={copy} className="py-1.5 text-sm text-muted hover:text-fg">
          Copiar link
        </button>
        <button type="button" onClick={() => setIndex(0)} className="py-2 text-sm text-brand hover:underline">
          Ver de novo
        </button>
      </div>
    </div>,
  );

  const last = slides.length - 1;
  const go = (d: number) => {
    const next = Math.min(last, Math.max(0, index + d));
    setIndex(next);
    // Começa a gerar a imagem ao chegar no último card (para compartilhar logo após o clique).
    if (next === last && me) loadImage();
  };

  return (
    <section aria-label={`Recap ${year}`} className="mx-auto w-full max-w-sm">
      <div className="relative flex h-[min(780px,calc(100dvh-140px))] min-h-[560px] flex-col overflow-hidden rounded-3xl border border-border bg-bg px-6 pt-10 pb-6 select-none">
        <div className="absolute top-4 right-24 left-5 z-20 flex gap-1" aria-hidden>
          {slides.map((_, i) => (
            <span key={i} className={cn("h-[3px] flex-1 rounded-full", i <= index ? "bg-brand" : "bg-surface-3")} />
          ))}
        </div>
        <Link
          prefetch={false}
          href="/dashboard"
          className="absolute top-1.5 right-3 z-30 inline-flex items-center gap-1 rounded-full px-2.5 py-1.5 text-xs font-semibold text-muted transition-colors hover:bg-surface-2 hover:text-fg"
        >
          <X className="size-4" aria-hidden /> Sair
        </Link>
        {/* Toque à esquerda volta, à direita avança (fora dos botões do último card). */}
        {index > 0 && (
          <button
            type="button"
            aria-label="Voltar"
            onClick={() => go(-1)}
            className="absolute inset-y-0 left-0 z-0 w-1/3 cursor-w-resize"
          />
        )}
        {index < last && (
          <button
            type="button"
            aria-label="Avançar"
            onClick={() => go(1)}
            className="absolute inset-y-0 right-0 z-0 w-2/3 cursor-e-resize"
          />
        )}
        <div key={index} className="pointer-events-none relative z-10 flex-1 [&_button]:pointer-events-auto">
          {slides[index]}
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between text-sm text-muted">
        <button
          type="button"
          onClick={() => go(-1)}
          disabled={index === 0}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 hover:text-fg disabled:opacity-40"
        >
          <ChevronLeft className="size-4" aria-hidden /> Voltar
        </button>
        <span aria-live="polite">
          {index + 1} de {slides.length}
        </span>
        <button
          type="button"
          onClick={() => go(1)}
          disabled={index === last}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 hover:text-fg disabled:opacity-40"
        >
          Avançar <ChevronRight className="size-4" aria-hidden />
        </button>
      </div>
    </section>
  );
}
