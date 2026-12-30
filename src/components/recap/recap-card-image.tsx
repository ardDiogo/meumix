import "server-only";
import { publicAsset } from "@/lib/og-assets";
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
/**
 * As patentes em PNG (o gerador não lê WebP), em /brand/: fora da checagem de login
 * do proxy, como o logo e a arte (senão o servidor recebe uma página, não a imagem).
 */
const pngOf = (image: string) => image.replace(/^\/patentes\/(\d+)\.webp(\?.*)?$/, "/brand/patentes/$1.png");

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

const WIDTH = 1080;
const HEIGHT = 1920;

function Stat({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        width: 304,
        padding: "20px 26px",
        borderRadius: 20,
        background: C.surface,
        border: `2px solid ${C.border}`,
      }}
    >
      <div style={{ fontSize: 24, color: C.muted }}>{label}</div>
      <div style={{ fontFamily: "Chakra Petch", fontSize: 64, fontWeight: 700, lineHeight: 1.05, color: tone ?? C.fg }}>
        {value}
      </div>
      {hint ? <div style={{ fontSize: 22, color: C.muted }}>{hint}</div> : <div style={{ height: 27 }} />}
    </div>
  );
}

function Line({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        padding: "20px 26px",
        borderRadius: 20,
        background: C.surface,
        border: `2px solid ${C.border}`,
        borderTop: `4px solid ${C.brand}`,
      }}
    >
      <div style={{ fontSize: 22, color: C.muted }}>{label}</div>
      <div style={{ fontSize: 34, fontWeight: 700 }}>{value}</div>
      <div style={{ fontSize: 22, color: C.muted }}>{hint}</div>
    </div>
  );
}

export async function renderRecapCard(view: RecapView, origin: string, host: string) {
  const me = view.me!;
  const s = me.stats;
  // Imagens do próprio site: do disco; se não der, pelo endereço (como antes).
  const asset = async (file: string | null) =>
    file ? ((await publicAsset(file)) ?? toDataUri(`${origin}${file}`)) : null;
  const [fonts, logo, hero, current, peak] = await Promise.all([
    loadFonts(),
    asset("/brand/logo.png"),
    asset("/brand/share-hero.jpg"),
    asset(me.rank ? pngOf(me.rank.current.image) : null),
    asset(me.rank && me.rank.peak.rank !== me.rank.current.rank ? pngOf(me.rank.peak.image) : null),
  ]);

  const lines = [
    me.bestGame && {
      label: "Melhor jogo",
      value: `${me.bestGame.kills} kills · ${me.bestGame.map}`,
      hint: [me.bestGame.day, me.bestGame.won ? "vitória" : me.bestGame.won === false ? "derrota" : null]
        .filter(Boolean)
        .join(" · "),
    },
    me.favoriteMap && {
      label: "Seu mapa",
      value: me.favoriteMap.map,
      hint: `${plural(me.favoriteMap.played, "jogo", "jogos")} · ${Math.round((me.favoriteMap.wins / me.favoriteMap.played) * 100)}% vitórias`,
    },
    me.partner && {
      label: "Dupla",
      value: cut(me.partner.player.nickname, 16),
      hint: `${plural(me.partner.together, "mix", "mixes")} juntos`,
    },
    me.nemesis && {
      label: "Carrasco",
      value: cut(me.nemesis.player.nickname, 16),
      hint: `venceu ${me.nemesis.losses} de ${me.nemesis.meetings}`,
    },
    {
      label: "Prêmios",
      value: [plural(s.mvps, "MVP", "MVPs"), plural(me.coringas, "Coringa", "Coringas")].join(" · "),
      hint: plural(s.lanterns, "Lanterna", "Lanternas"),
    },
  ]
    .filter((l): l is { label: string; value: string; hint: string } => !!l)
    .slice(0, 4);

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
        position: "relative",
      }}
    >
      {/* Arte do site no topo (a mesma do card do mix), escurecida à esquerda e embaixo. */}
      {hero && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={hero} width={WIDTH} height={600} style={{ position: "absolute", top: 0, left: 0 }} alt="" />
      )}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: WIDTH,
          height: 600,
          display: "flex",
          backgroundImage:
            "linear-gradient(90deg, #08090B 0%, rgba(8,9,11,0.9) 34%, rgba(8,9,11,0.35) 66%, rgba(8,9,11,0.1) 100%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 280,
          left: 0,
          width: WIDTH,
          height: 320,
          display: "flex",
          backgroundImage: "linear-gradient(180deg, rgba(8,9,11,0), #08090B)",
        }}
      />

      <div style={{ display: "flex", flexDirection: "column", padding: "0 56px 56px", flex: 1 }}>
        {/* Cabeçalho: logo e liga */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 140 }}>
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} height={64} width={261} alt="" />
          ) : (
            <div style={{ fontFamily: "Chakra Petch", fontSize: 48, fontWeight: 700, color: C.brand }}>meumix</div>
          )}
          <span
            style={{
              display: "flex",
              padding: "10px 18px",
              borderRadius: 10,
              border: "1px solid rgba(255,255,255,0.18)",
              background: "rgba(8,9,11,0.6)",
              fontSize: 24,
              fontWeight: 700,
            }}
          >
            {cut(view.leagueName, 22)}
          </span>
        </div>

        {/* Título */}
        <div style={{ display: "flex", flexDirection: "column", marginTop: 150 }}>
          <div
            style={{
              display: "flex",
              fontFamily: "Chakra Petch",
              fontSize: 120,
              fontWeight: 700,
              lineHeight: 0.95,
              color: C.brand,
            }}
          >
            {`RECAP ${view.year}`}
          </div>
          <div style={{ display: "flex", fontFamily: "Chakra Petch", fontSize: 76, fontWeight: 700, lineHeight: 1.1 }}>
            {cut(view.nickname ?? "Jogador", 18)}
          </div>
        </div>

        {/* Patente em destaque */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            marginTop: 36,
            padding: "34px 30px 30px",
            borderRadius: 28,
            background: "linear-gradient(180deg, #191C22 0%, #121419 100%)",
            border: `2px solid ${C.border}`,
          }}
        >
          <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: 4, color: C.brand }}>
            {me.rank ? "PATENTE ATUAL" : "ELO ATUAL"}
          </div>
          {current ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={current} width={438} height={180} style={{ objectFit: "contain", marginTop: 18 }} alt="" />
          ) : (
            <div style={{ display: "flex", fontFamily: "Chakra Petch", fontSize: 140, fontWeight: 700, marginTop: 6 }}>
              {String(me.elo.end)}
            </div>
          )}
          {me.rank && (
            <div style={{ display: "flex", fontSize: 52, fontWeight: 700, marginTop: 14 }}>{me.rank.current.name}</div>
          )}
          <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 10, fontSize: 26, color: C.muted }}>
            {peak && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={peak} width={97} height={40} style={{ objectFit: "contain" }} alt="" />
            )}
            <span>
              {me.rank
                ? `Pico na temporada: ${me.rank.peak.name} · ${me.elo.peak} de ELO`
                : `Pico na temporada: ${me.elo.peak} de ELO`}
            </span>
          </div>
        </div>

        {/* Números */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 20, marginTop: 24 }}>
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
            tone={me.elo.bestGain ? C.win : undefined}
          />
        </div>

        {/* Resultado de cada mix */}
        <div style={{ display: "flex", gap: 6, marginTop: 24 }}>
          {me.results.slice(-40).map((r, i) => (
            <div
              key={i}
              style={{
                display: "flex",
                flex: 1,
                height: 18,
                borderRadius: 5,
                background: r === "win" ? C.win : r === "loss" ? C.loss : C.draw,
              }}
            />
          ))}
        </div>

        {/* Destaques em grade 2×2 */}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 20, marginTop: 24 }}>
          {[lines.slice(0, 2), lines.slice(2, 4)]
            .filter((pair) => pair.length)
            .map((pair, i) => (
              <div key={i} style={{ display: "flex", gap: 20, width: "100%" }}>
                {pair.map((l) => (
                  <Line key={l.label} {...l} />
                ))}
              </div>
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
          <span style={{ color: C.brand, fontWeight: 700 }}>{`${host}/recap`}</span>
        </div>
      </div>
    </div>,
    {
      width: WIDTH,
      height: HEIGHT,
      fonts: fonts.length ? fonts : undefined,
      // Privado: cada pedido passa pela checagem de acesso.
      headers: { "cache-control": "private, max-age=300", vary: "Cookie" },
    },
  );
}
