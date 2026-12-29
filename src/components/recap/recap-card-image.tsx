import "server-only";
import { ImageResponse } from "next/og";
import { formatDecimal } from "@/lib/format";
import type { RecapView } from "@/services/recap";

/**
 * Imagem do Recap para compartilhar (PNG 1080×1920, formato de story): patente,
 * números da temporada, a faixa de resultados e os destaques. Mesmas cores do site.
 */

const C = {
  bg: "#08090B",
  surface: "#121419",
  surface2: "#191C22",
  border: "#2A2D34",
  brand: "#FF6A00",
  fg: "#F5F5F5",
  muted: "#A1A1AA",
  subtle: "#71717A",
  win: "#22C55E",
  loss: "#F05252",
  draw: "#3F3F46",
};

type Font = { name: string; data: ArrayBuffer; weight: 400 | 700; style: "normal" };
let fontsPromise: Promise<Font[]> | null = null;

async function googleFont(family: string, weight: 400 | 700): Promise<Font | null> {
  try {
    const css = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family)}:wght@${weight}`, {
      signal: AbortSignal.timeout(4000),
    }).then((r) => r.text());
    const url = css.match(/src: url\((.+?)\) format\('(?:truetype|opentype)'\)/)?.[1];
    if (!url) return null;
    const data = await fetch(url, { signal: AbortSignal.timeout(4000) }).then((r) => r.arrayBuffer());
    return { name: family, data, weight, style: "normal" };
  } catch {
    return null;
  }
}

/** Inter e Chakra Petch (as do card do mix); sem rede, a fonte padrão. */
function loadFonts() {
  fontsPromise ??= Promise.all([
    googleFont("Inter", 400),
    googleFont("Inter", 700),
    googleFont("Chakra Petch", 700),
  ]).then((list) => {
    const ok = list.filter((f): f is Font => f != null);
    if (ok.length < list.length) fontsPromise = null;
    return ok;
  });
  return fontsPromise;
}

async function toDataUri(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "image/png";
    if (!type.startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 600_000) return null;
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

/** As imagens das patentes em PNG (o gerador de imagem não lê WebP). */
const pngOf = (image: string) => image.replace(/^\/patentes\/(\d+)\.webp$/, "/patentes/png/$1.png");

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 298,
        padding: "26px 28px",
        borderRadius: 24,
        background: C.surface,
        border: `2px solid ${C.border}`,
      }}
    >
      <div style={{ fontSize: 26, color: C.muted }}>{label}</div>
      <div style={{ fontFamily: "Chakra Petch", fontSize: 72, fontWeight: 700, lineHeight: 1.05 }}>{value}</div>
      {hint ? <div style={{ fontSize: 24, color: C.muted }}>{hint}</div> : <div style={{ height: 29 }} />}
    </div>
  );
}

function Line({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 24,
        padding: "22px 30px",
        borderRadius: 22,
        background: C.surface,
        border: `2px solid ${C.border}`,
      }}
    >
      <div style={{ display: "flex", width: 14, height: 14, borderRadius: 7, background: C.brand, flexShrink: 0 }} />
      <div style={{ display: "flex", flexDirection: "column", minWidth: 0 }}>
        <div style={{ fontSize: 24, color: C.muted }}>{label}</div>
        <div style={{ fontSize: 36, fontWeight: 700 }}>{value}</div>
        <div style={{ fontSize: 24, color: C.muted }}>{hint}</div>
      </div>
    </div>
  );
}

export async function renderRecapCard(view: RecapView, origin: string, host: string) {
  const me = view.me!;
  const s = me.stats;
  const [fonts, current, peak] = await Promise.all([
    loadFonts(),
    toDataUri(me.rank ? `${origin}${pngOf(me.rank.current.image)}` : null),
    toDataUri(me.rank && me.rank.peak.rank !== me.rank.current.rank ? `${origin}${pngOf(me.rank.peak.image)}` : null),
  ]);

  const lines = [
    me.bestGame && {
      label: "Melhor jogo",
      value: `${me.bestGame.kills} kills na ${me.bestGame.map}`,
      hint: [
        me.bestGame.day,
        `${me.bestGame.kills}/${me.bestGame.deaths}`,
        me.bestGame.score
          ? `${me.bestGame.won ? "vitória" : me.bestGame.won === false ? "derrota" : "empate"} ${me.bestGame.score[0]}–${me.bestGame.score[1]}`
          : null,
      ]
        .filter(Boolean)
        .join(" · "),
    },
    me.favoriteMap && {
      label: "Seu mapa",
      value: me.favoriteMap.map,
      hint: `${plural(me.favoriteMap.played, "jogo", "jogos")} · ${Math.round((me.favoriteMap.wins / me.favoriteMap.played) * 100)}% de vitórias`,
    },
    me.partner && {
      label: "Dupla mais frequente",
      value: cut(me.partner.player.nickname, 26),
      hint: `${plural(me.partner.together, "mix", "mixes")} no mesmo time`,
    },
    me.nemesis && {
      label: "Seu carrasco",
      value: cut(me.nemesis.player.nickname, 26),
      hint: `venceu você em ${me.nemesis.losses} dos ${me.nemesis.meetings} confrontos`,
    },
    {
      label: "Prêmios",
      value: [plural(s.mvps, "MVP", "MVPs"), plural(me.coringas, "Coringa", "Coringas")].join(" · "),
      hint: plural(s.lanterns, "Lanterna", "Lanternas"),
    },
  ].filter((l): l is { label: string; value: string; hint: string } => !!l);

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        background: C.bg,
        color: C.fg,
        fontFamily: "Inter",
        padding: "84px 72px 64px",
        position: "relative",
      }}
    >
      {/* Anel laranja de fundo (mesmo motivo da capa do Recap). */}
      <div
        style={{
          position: "absolute",
          right: -220,
          top: 120,
          width: 640,
          height: 640,
          borderRadius: 320,
          border: `90px solid ${C.brand}`,
          opacity: 0.1,
        }}
      />

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
        <div style={{ display: "flex", fontFamily: "Chakra Petch", fontSize: 40, fontWeight: 700 }}>
          meumix<span style={{ color: C.subtle, margin: "0 14px" }}>·</span>
          <span style={{ color: C.brand }}>{`Recap ${view.year}`}</span>
        </div>
        <div style={{ fontSize: 28, color: C.muted }}>{cut(view.leagueName, 24)}</div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", marginTop: 72, gap: 10 }}>
        <div
          style={{ fontSize: 30, fontWeight: 700, letterSpacing: 4, color: C.brand }}
        >{`TEMPORADA ${view.year}`}</div>
        <div style={{ fontFamily: "Chakra Petch", fontSize: 104, fontWeight: 700, lineHeight: 1 }}>
          {cut(view.nickname ?? "Jogador", 16)}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 36,
          marginTop: 44,
          padding: "30px 36px",
          borderRadius: 28,
          background: C.surface,
          border: `2px solid ${C.border}`,
        }}
      >
        {current && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={current} width={292} height={120} style={{ objectFit: "contain" }} alt="" />
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <div style={{ fontSize: 26, color: C.muted }}>{me.rank ? "Patente atual" : "ELO atual"}</div>
          <div style={{ fontSize: 48, fontWeight: 700 }}>{me.rank ? me.rank.current.name : String(me.elo.end)}</div>
          <div style={{ display: "flex", alignItems: "center", gap: 14, fontSize: 26, color: C.muted }}>
            {peak && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={peak} width={88} height={36} style={{ objectFit: "contain" }} alt="" />
            )}
            <span>
              {me.rank ? `Pico: ${me.rank.peak.name} · ${me.elo.peak} de ELO` : `Pico: ${me.elo.peak} de ELO`}
            </span>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 20, marginTop: 28 }}>
        <Stat label="Mixes" value={String(s.mixes)} hint={`${s.wins}V · ${s.draws}E · ${s.losses}D`} />
        <Stat label="Vitórias" value={`${formatDecimal(s.winRate, 0)}%`} hint="win rate" />
        <Stat label="Kills" value={String(s.kills)} hint={`${me.killsPerMix} por mix`} />
        <Stat
          label="K/D"
          value={formatDecimal(s.kd, 2)}
          hint={s.adr != null ? `ADR ${formatDecimal(s.adr, 1)}` : undefined}
        />
        <Stat
          label="First kills"
          value={String(s.firstKills)}
          hint={s.kast != null ? `KAST ${formatDecimal(s.kast, 0)}%` : undefined}
        />
        <Stat
          label="Maior subida"
          value={me.elo.bestGain ? `+${me.elo.bestGain.delta}` : "—"}
          hint={me.bestGainDay ? `em ${me.bestGainDay}` : undefined}
        />
      </div>

      <div style={{ display: "flex", gap: 6, marginTop: 28 }}>
        {me.results.slice(-40).map((r, i) => (
          <div
            key={i}
            style={{
              display: "flex",
              flex: 1,
              height: 30,
              borderRadius: 6,
              background: r === "win" ? C.win : r === "loss" ? C.loss : C.draw,
            }}
          />
        ))}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 28 }}>
        {lines.slice(0, 4).map((l) => (
          <Line key={l.label} {...l} />
        ))}
      </div>

      <div
        style={{
          display: "flex",
          marginTop: "auto",
          justifyContent: "space-between",
          alignItems: "center",
          fontSize: 28,
          color: C.muted,
        }}
      >
        <span>Veja o seu Recap</span>
        <span style={{ color: C.brand, fontWeight: 700 }}>{host}/recap</span>
      </div>
    </div>,
    {
      width: 1080,
      height: 1920,
      fonts: fonts.length ? fonts : undefined,
      // Privado: cada pedido passa pela checagem de acesso.
      headers: { "cache-control": "private, max-age=300", vary: "Cookie" },
    },
  );
}
