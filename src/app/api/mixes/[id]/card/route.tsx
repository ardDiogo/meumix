import { ImageResponse } from "next/og";
import { publicOrigin } from "@/lib/public-origin";
import { publicAsset } from "@/lib/og-assets";
import { byMixScore, diffOf, kdrOf, matchHighlights, type HighlightKey, type StatRow } from "@/lib/match-highlights";
import {
  aggregateGc,
  GC_HIGHLIGHT_TEXT,
  gcHighlights,
  orderHighlights,
  roundBreakAfter,
  type GcHighlightKey,
} from "@/lib/gc-analysis";
import { getGcMaps } from "@/services/gc-maps";
import { mapIcon, mapName } from "@/lib/maps";
import { seriesScore, seriesWinner } from "@/lib/stats";
import { getMatchReport, playerAverages } from "@/services/match-report";
import { coringaHistory } from "@/services/coringa";
import { coringaPct } from "@/lib/bolao";
import { NO_AVG, overall, toneColor } from "@/lib/performance";
import { getDataSource } from "@/services";
import { getSession } from "@/services/auth";
import { leagueOfMatch, listLeagues, visibleLeagues } from "@/services/league";

/**
 * Card único do resultado do mix (PNG, 1080×1920) para compartilhar no
 * WhatsApp: topo com a arte do site, placar com as fotos dos times, mapas com
 * os rounds, resumo, MVP e lanterna, destaques e as estatísticas dos
 * jogadores. A crônica vai escrita na mensagem, não na imagem.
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
};

const WIDTH = 1080;
const HEIGHT = 1920;

/* --------------------------------- Fontes -------------------------------- */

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

/** Inter e Chakra Petch (identidade do site); sem rede, usa a fonte padrão. */
function loadFonts() {
  fontsPromise ??= Promise.all([
    googleFont("Inter", 400),
    googleFont("Inter", 700),
    googleFont("Chakra Petch", 700),
  ]).then((list) => {
    const ok = list.filter((f): f is Font => f != null);
    if (ok.length < list.length) fontsPromise = null; // tenta de novo na próxima
    return ok;
  });
  return fontsPromise;
}

/* --------------------------------- Imagens -------------------------------- */

async function toDataUri(url: string | null, timeout = 3500): Promise<string | null> {
  if (!url) return null;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeout) });
    if (!res.ok) return null;
    const type = res.headers.get("content-type") ?? "image/jpeg";
    if (!type.startsWith("image/")) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > 600_000) return null;
    return `data:${type};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

const initials = (name: string) =>
  name
    .replace(/[^\p{L}\p{N} ]/gu, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("") || "?";

/** Cores dos times (as mesmas da página do mix). */
const TEAM_COLOR = { A: "#5da3e8", B: "#e3bd5a" } as const;

/** Foto do jogador. `ring`: contorno na cor do time (no empate, para saber quem é de qual time). */
function Avatar({ name, src, size, ring }: { name: string; src: string | null; size: number; ring?: string | null }) {
  const border = ring ? `${Math.max(2, Math.round(size / 18))}px solid ${ring}` : undefined;
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      width={size}
      height={size}
      style={{ borderRadius: size / 6, objectFit: "cover", flexShrink: 0, ...(border ? { border } : {}) }}
      alt=""
    />
  ) : (
    <div
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        borderRadius: size / 6,
        background: C.surface2,
        border: border ?? `1px solid ${C.border}`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: C.muted,
        fontSize: size * 0.38,
        fontWeight: 700,
      }}
    >
      {initials(name)}
    </div>
  );
}

/* --------------------------------- Layout -------------------------------- */

const fmt = (n: number | null, digits = 0) =>
  n == null ? "-" : n.toLocaleString("pt-BR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));
const tone = (n: number) => (n > 0 ? C.win : n < 0 ? C.loss : C.muted);

type Row = StatRow & { hs: number | null };
type Cell = { text: string; color?: string; bold?: boolean; box?: string };

/** Colunas da tabela (S e DROP ficam de fora: quase sempre vazias). HS% só com os dados da GC. */
const COLS: { label: string; width: number; gc?: boolean; cell: (r: Row) => Cell }[] = [
  { label: "K", width: 56, cell: (r) => ({ text: String(r.k), color: C.win, bold: true, box: C.win }) },
  { label: "A", width: 40, cell: (r) => ({ text: String(r.a), color: "#D4D4D8" }) },
  { label: "D", width: 56, cell: (r) => ({ text: String(r.d), color: C.loss, bold: true, box: C.loss }) },
  { label: "DIFF", width: 56, cell: (r) => ({ text: signed(diffOf(r)), color: tone(diffOf(r)) }) },
  { label: "ADR", width: 68, cell: (r) => ({ text: fmt(r.adr, 1) }) },
  { label: "KDR", width: 60, cell: (r) => ({ text: fmt(kdrOf(r), 2), bold: true }) },
  { label: "KAST", width: 64, cell: (r) => ({ text: r.kast == null ? "-" : `${fmt(r.kast)}%` }) },
  { label: "HS%", width: 62, gc: true, cell: (r) => ({ text: r.hs == null ? "-" : `${fmt(r.hs)}%` }) },
  { label: "FA", width: 36, cell: (r) => ({ text: String(r.fa) }) },
  { label: "MK", width: 40, cell: (r) => ({ text: String(r.mk) }) },
  { label: "FK", width: 38, cell: (r) => ({ text: String(r.fk) }) },
  { label: "ELO", width: 52, cell: (r) => ({ text: signed(r.rp), color: tone(r.rp) }) },
];

const HL: Record<HighlightKey, { title: string; color: string; detail: (r: StatRow) => string }> = {
  mvp: { title: "MVP", color: "#FBBF24", detail: (r) => `${r.k}K / ${r.a}A / ${r.d}D` },
  kills: { title: "Maior matador", color: "#F97316", detail: (r) => `${r.k} kills` },
  adr: { title: "Maior ADR", color: "#EC4899", detail: (r) => `${fmt(r.adr, 2)} ADR` },
  kdr: { title: "Maior KDR", color: "#10B981", detail: (r) => `${fmt(kdrOf(r), 2)} KDR` },
  fk: { title: "Mais first kills", color: "#06B6D4", detail: (r) => `${r.fk} first kills` },
  assists: { title: "Mais assistências", color: "#3B82F6", detail: (r) => `${r.a} assists` },
  deaths: { title: "Mais mortes", color: "#EF4444", detail: (r) => `${r.d} mortes` },
  worst: {
    title: "Pior performance",
    color: "#A1A1AA",
    // Duas linhas: numa só não cabe no card.
    detail: (r) => `${r.k}K / ${fmt(r.adr, 1)} ADR|${fmt(kdrOf(r), 2)} KDR`,
  },
};

/** Cores dos destaques que vêm da importação da GC. */
const GC_HL: Record<GcHighlightKey, string> = {
  entry: "#0EA5E9",
  trader: "#14B8A6",
  clutch: "#D946EF",
  // Branco (a luz da flash), para não repetir o dourado do MVP.
  flash: "#E4E4E7",
  nade: "#84CC16",
  aim: "#6366F1",
};

/* --------------------------------- Peças --------------------------------- */

/** Título de seção: texto laranja e um traço até o fim. */
function Section({ title, display }: { title: string; display: string }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 12 }}>
      <span style={{ fontFamily: display, fontSize: 18, fontWeight: 700, letterSpacing: 2, color: C.brand }}>
        {title.toUpperCase()}
      </span>
      <div
        style={{ display: "flex", flex: 1, height: 1, backgroundImage: `linear-gradient(90deg, ${C.border}, ${C.bg})` }}
      />
    </div>
  );
}

/** Cartão com fundo escuro translúcido (por cima da arte do topo). */
const card = {
  display: "flex",
  borderRadius: 16,
  border: `1px solid ${C.border}`,
  background: "rgba(18,20,25,0.9)",
} as const;

export async function GET(request: Request, ctx: RouteContext<"/api/mixes/[id]/card">) {
  const { id } = await ctx.params;
  const ds = getDataSource();
  // Só quem pode ver o mix (logado e da liga dele, ou admin; P-07). A imagem é gerada no
  // navegador de quem compartilha e vai como arquivo: o link não precisa abrir sem login.
  if (ds.kind === "supabase") {
    const denied = () =>
      new Response("Resultado não encontrado.", { status: 404, headers: { "cache-control": "no-store" } });
    if (!(await getSession())) return denied();
    const league = await leagueOfMatch(id);
    if ((await listLeagues()) && (!league || !(await visibleLeagues()).some((l) => l.id === league.id)))
      return denied();
  }
  const [mix, report, gcMaps] = await Promise.all([ds.getMix(id), getMatchReport(id), getGcMaps(id)]);
  if (!mix || mix.status !== "finished" || !report?.rows.length) {
    return new Response("Resultado não encontrado.", { status: 404 });
  }

  // Dados da GC por jogador (HS%, clutches) quando o mix foi importado da GC.
  const gcLines = gcMaps.length ? aggregateGc(gcMaps) : [];
  const gcOf = (r: StatRow) => gcLines.find((l) => (r.userId ? l.userId === r.userId : l.nick === r.name));
  // Mesma ordem da tabela: MVP primeiro, lanterna por último, o resto pela pontuação do mix.
  const rows: Row[] = [...report.rows].sort(byMixScore).map((r) => ({ ...r, hs: gcOf(r)?.hsRate ?? null }));
  const cols = COLS.filter((c) => !c.gc || gcLines.length > 0);

  const stats = matchHighlights(rows);
  const mvp = stats.find((h) => h.key === "mvp")?.row ?? null;
  const worst = stats.find((h) => h.key === "worst")?.row ?? null;
  // Os outros destaques (sem MVP e lanterna, que têm o card próprio), na ordem da página.
  // Na imagem, só os destaques principais (da GC, só "Mais cegados"); o resto fica na página do mix.
  const gcList = gcLines.length ? gcHighlights(gcLines).filter((h) => h.key === "flash") : [];
  const highlights = orderHighlights(
    stats.filter((h) => h.key !== "mvp" && h.key !== "worst" && h.key !== "deaths"),
    gcList,
  ).map(({ stat, gc }) => {
    if (stat) {
      const h = HL[stat.key];
      return {
        key: stat.key,
        title: h.title,
        color: h.color,
        row: stat.row as StatRow | null,
        name: stat.row.name,
        detail: h.detail(stat.row),
      };
    }
    const row = rows.find((r) => (gc.line.userId ? r.userId === gc.line.userId : r.name === gc.line.nick)) ?? null;
    const t = GC_HIGHLIGHT_TEXT[gc.key];
    return {
      key: `gc-${gc.key}`,
      // Título curto no card da imagem (o nome inteiro não cabe com a fonte maior).
      title: gc.key === "flash" ? "Mais cegados" : t.title,
      color: GC_HL[gc.key],
      row,
      name: row?.name ?? gc.line.nick,
      detail: t.detail(gc.line),
    };
  });

  const winner = seriesWinner(mix);
  const score = seriesScore(mix) ?? [0, 0];
  const origin = new URL(request.url).origin;

  // Coringa do mix (o mesmo do bolão; nos mixes antigos, só para mostrar); falha = sem o card.
  const coringa = (await coringaHistory().catch(() => ({}) as Awaited<ReturnType<typeof coringaHistory>>))[id] ?? null;
  const jokers = (coringa?.ids ?? []).map((u) => rows.find((r) => r.userId === u)).filter((r) => r != null);
  const joker = jokers[0] ?? null;
  // Coringa e lanterna lado a lado: cards mais compactos.
  const both = !!(joker && worst);
  const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
  // Imagens do próprio site: do disco; se não der, pelo endereço (como antes).
  const asset = async (file: string | null) =>
    file ? ((await publicAsset(file)) ?? toDataUri(`${origin}${file}`)) : null;
  const [fonts, logo, hero, lanternImg, jokerImg, ...avatars] = await Promise.all([
    loadFonts(),
    asset("/brand/logo.png"),
    asset("/brand/share-hero.jpg"),
    asset("/brand/lanterna.svg"),
    asset(joker ? "/brand/coringa-chapeu.png" : null),
    ...rows.map((r) => toDataUri(r.avatarUrl)),
  ]);
  const avatarOf = new Map(rows.map((r, i) => [r.key, avatars[i] ?? null]));
  const avatar = (r: StatRow | null) => (r ? (avatarOf.get(r.key) ?? null) : null);
  const mapIcons = await Promise.all(
    mix.maps.map((mp) => {
      const icon = mapIcon(mp.mapId);
      return icon?.startsWith("/") ? asset(icon) : toDataUri(icon ?? null);
    }),
  );

  const sideColor = (side: "A" | "B") => (!winner ? C.muted : winner === side ? C.win : C.loss);
  // Empate: placar e rótulos ficam cinza, mas cada jogador é marcado com a cor do time.
  const ring = (r: StatRow | null) => (!winner && r ? TEAM_COLOR[r.team] : null);
  const barColor = (side: "A" | "B") => (winner ? sideColor(side) : TEAM_COLOR[side]);
  // Round: verde para o vencedor da série e vermelho para o outro (empate: as cores dos times).
  const roundColor = (side: "A" | "B") => (winner ? sideColor(side) : TEAM_COLOR[side]);
  const sideLabel = (side: "A" | "B") => (!winner ? "EMPATE" : winner === side ? "VENCEDOR" : "DERROTA");
  const teamName = (side: "A" | "B") => mix.teams.find((t) => t.side === side)?.name ?? `Time ${side}`;
  const when = new Date(mix.scheduledAt);
  const date = when.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  const hour = when.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  const display = fonts.some((f) => f.name === "Chakra Petch") ? "Chakra Petch" : "Inter";

  const rounds = mix.maps.reduce((s, m) => s + (m.scoreA ?? 0) + (m.scoreB ?? 0), 0);
  // Desempenho no mix (Geral): cada um comparado com a média dele nos mixes anteriores, de quem mais passou a quem ficou mais abaixo.
  const averages = await playerAverages(
    mix.id,
    rows.map((r) => r.userId).filter((u): u is string => !!u),
  ).catch(() => ({}) as Awaited<ReturnType<typeof playerAverages>>);
  const perf = rows
    .map((r) => ({ r, v: overall(r, r.userId ? averages[r.userId] : undefined)?.value ?? null }))
    .sort((a, b) => Number(b.v != null) - Number(a.v != null) || (b.v ?? 0) - (a.v ?? 0) || byMixScore(a.r, b.r));
  const perfScale = Math.max(...perf.map((p) => Math.abs(p.v ?? 0)), 1);
  const perfRows = (col: typeof perf) =>
    col.map(({ r, v }) => {
      const color = v == null ? NO_AVG : toneColor(v / 100);
      const w = v == null ? 0 : Math.max((Math.abs(v) / perfScale) * 64, 2);
      return (
        <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 8, height: 23 }}>
          <Avatar name={r.name} src={avatar(r)} size={22} ring={ring(r)} />
          <span style={{ width: 104, fontSize: 15, fontWeight: 700, whiteSpace: "nowrap" }}>
            {r.name.length > 12 ? `${r.name.slice(0, 11)}…` : r.name}
          </span>
          {/* Barra a partir do centro: à direita acima da média, à esquerda abaixo. */}
          <div style={{ display: "flex", width: 130, height: 12, position: "relative" }}>
            <div
              style={{
                display: "flex",
                position: "absolute",
                left: 64,
                top: -2,
                width: 1,
                height: 14,
                background: "#3F3F46",
              }}
            />
            {v != null && v !== 0 && (
              <div
                style={{
                  display: "flex",
                  position: "absolute",
                  top: 0,
                  height: 12,
                  width: w,
                  left: v > 0 ? 65 : 64 - w,
                  borderRadius: 2,
                  background: color,
                }}
              />
            )}
          </div>
          <span
            style={{
              display: "flex",
              justifyContent: "flex-end",
              width: 56,
              fontSize: 15,
              fontWeight: 700,
              color: v == null ? C.subtle : color,
            }}
          >
            {v == null
              ? r.userId
                ? "estreia"
                : "convidado"
              : `${v > 0 ? "+" : v < 0 ? "−" : "±"}${fmt(Math.abs(v))}%`}
          </span>
        </div>
      );
    });

  // Mais de 10 jogadores ou 12 destaques: a imagem cresce para caber.
  const ROW_H = 50;
  const height =
    HEIGHT + Math.max(0, rows.length - 10) * ROW_H + Math.max(0, Math.ceil(highlights.length / 3) - 4) * 82;
  const bgLeft =
    winner === "A" ? "rgba(34,197,94,0.24)" : winner === "B" ? "rgba(240,82,82,0.22)" : "rgba(161,161,170,0.12)";
  const bgRight =
    winner === "B" ? "rgba(34,197,94,0.24)" : winner === "A" ? "rgba(240,82,82,0.22)" : "rgba(161,161,170,0.12)";

  const teamBlock = (side: "A" | "B", right: boolean) => (
    <div
      style={{ display: "flex", flexDirection: "column", alignItems: right ? "flex-end" : "flex-start", width: 330 }}
    >
      <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: 3, color: sideColor(side) }}>{sideLabel(side)}</span>
      <span
        style={{
          fontFamily: display,
          fontSize: 38,
          fontWeight: 700,
          textTransform: "uppercase",
          margin: "6px 0 12px",
          color: winner && winner !== side ? "#D4D4D8" : C.fg,
          whiteSpace: "nowrap",
        }}
      >
        {teamName(side).length > 16 ? `${teamName(side).slice(0, 15)}…` : teamName(side)}
      </span>
      <div style={{ display: "flex", gap: 6 }}>
        {rows
          .filter((r) => r.team === side)
          .map((r) => (
            <Avatar key={r.key} name={r.name} src={avatar(r)} size={36} ring={ring(r)} />
          ))}
      </div>
    </div>
  );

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
      {/* Arte do site no topo, escurecida à esquerda e embaixo. */}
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
            "linear-gradient(90deg, #08090B 0%, rgba(8,9,11,0.92) 30%, rgba(8,9,11,0.35) 62%, rgba(8,9,11,0.12) 100%)",
        }}
      />
      <div
        style={{
          position: "absolute",
          top: 300,
          left: 0,
          width: WIDTH,
          height: 300,
          display: "flex",
          backgroundImage: "linear-gradient(180deg, rgba(8,9,11,0), #08090B)",
        }}
      />

      <div style={{ display: "flex", flexDirection: "column", padding: "0 40px", flex: 1 }}>
        {/* Cabeçalho */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: 120 }}>
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} height={56} width={228} alt="" />
          ) : (
            <div style={{ fontFamily: display, fontSize: 44, fontWeight: 700, color: C.brand }}>meumix</div>
          )}
          <div style={{ display: "flex", gap: 10 }}>
            <span
              style={{
                display: "flex",
                padding: "8px 14px",
                borderRadius: 8,
                border: "1px solid rgba(255,255,255,0.18)",
                background: "rgba(8,9,11,0.6)",
                fontSize: 19,
                fontWeight: 700,
              }}
            >
              {`${date} · ${hour}`}
            </span>
            <span
              style={{
                display: "flex",
                padding: "8px 14px",
                borderRadius: 8,
                border: "1px solid rgba(255,255,255,0.18)",
                background: "rgba(8,9,11,0.6)",
                fontSize: 19,
                fontWeight: 700,
              }}
            >
              {`${rounds} rounds`}
            </span>
            <span
              style={{
                display: "flex",
                padding: "8px 14px",
                borderRadius: 8,
                border: `1px solid ${C.brand}`,
                color: C.brand,
                fontFamily: display,
                fontSize: 19,
                fontWeight: 700,
              }}
            >
              {`MD${mix.maps.length}`}
            </span>
          </div>
        </div>
        {/* Placar */}
        <div
          style={{
            ...card,
            // Sem título: a arte do site fica à mostra acima do placar.
            marginTop: 40,
            alignItems: "center",
            justifyContent: "space-between",
            padding: "26px 34px",
            backgroundImage: `linear-gradient(90deg, ${bgLeft}, rgba(18,20,25,0.92) 42%, rgba(18,20,25,0.92) 58%, ${bgRight})`,
          }}
        >
          {teamBlock("A", false)}
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontFamily: display,
                fontSize: 128,
                fontWeight: 700,
                lineHeight: 1,
              }}
            >
              <span style={{ color: sideColor("A") }}>{score[0]}</span>
              <span style={{ color: "#52525B", fontSize: 84, margin: "0 18px" }}>:</span>
              <span style={{ color: sideColor("B") }}>{score[1]}</span>
            </div>
            <span style={{ fontSize: 14, letterSpacing: 4, color: C.muted, marginTop: 6 }}>
              {mix.maps.length > 1 ? `MELHOR DE ${mix.maps.length}` : "MAPA ÚNICO"}
            </span>
          </div>
          {teamBlock("B", true)}
        </div>

        {/* Mapas lado a lado (como no placar do site): emblema no círculo, placar e rounds embaixo. */}
        <div
          style={{
            ...card,
            flexDirection: "column",
            marginTop: 16,
            overflow: "hidden",
            border: "1px solid rgba(255,106,0,0.45)",
          }}
        >
          <div style={{ display: "flex" }}>
            {mix.maps.map((mp, mi) => {
              const gm = gcMaps[mi];
              const n = mix.maps.length;
              const w = Math.floor((WIDTH - 82 - (n - 1)) / n);
              // Quadradinho do round do tamanho que couber na largura do mapa (7 a 10px; com 4 mapas e prorrogação, quebra a linha).
              const breaks = gm
                ? gm.rounds.filter((_, i) => roundBreakAfter(i + 1) && i + 1 < gm.rounds.length).length
                : 0;
              const dot = gm ? Math.max(7, Math.min(10, Math.floor((w - 36 - breaks * 5) / gm.rounds.length) - 2)) : 0;
              return (
                <div
                  key={mp.order}
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    width: w,
                    padding: "14px 18px",
                    borderLeft: mi ? `1px solid ${C.border}` : "1px solid transparent",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        width: 58,
                        height: 58,
                        borderRadius: 999,
                        border: `3px solid ${C.brand}`,
                        background: "#191C22",
                      }}
                    >
                      {mapIcons[mi] ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={mapIcons[mi]!} width={36} height={36} style={{ objectFit: "contain" }} alt="" />
                      ) : (
                        <span style={{ fontSize: 16, fontWeight: 700, color: C.muted }}>
                          {mapName(mp.mapId).slice(0, 2).toUpperCase()}
                        </span>
                      )}
                    </div>
                    <div style={{ display: "flex", flexDirection: "column" }}>
                      <span
                        style={{
                          fontFamily: display,
                          fontSize: 20,
                          fontWeight: 700,
                          letterSpacing: 1,
                          textTransform: "uppercase",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {mapName(mp.mapId)}
                      </span>
                      <span
                        style={{ display: "flex", fontFamily: display, fontSize: 28, fontWeight: 700, color: C.muted }}
                      >
                        <span style={{ color: mp.winner === "A" ? C.brand : C.muted }}>{mp.scoreA ?? "-"}</span>
                        <span style={{ color: "#52525B", margin: "0 8px" }}>–</span>
                        <span style={{ color: mp.winner === "B" ? C.brand : C.muted }}>{mp.scoreB ?? "-"}</span>
                      </span>
                    </div>
                  </div>
                  {gm && (
                    <div
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        gap: 2,
                        rowGap: 3,
                        marginTop: 10,
                      }}
                    >
                      {gm.rounds.map((r, i) => (
                        <div
                          key={i}
                          style={{
                            display: "flex",
                            width: dot,
                            height: dot,
                            borderRadius: 2,
                            background: roundColor(r.w),
                            marginRight: roundBreakAfter(i + 1) && i + 1 < gm.rounds.length ? 5 : 0,
                          }}
                        />
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {gcMaps.length > 0 && winner && (
            <div
              style={{
                display: "flex",
                gap: 16,
                padding: "8px 18px",
                fontSize: 13,
                color: C.muted,
                borderTop: `1px solid ${C.border}`,
              }}
            >
              {(["A", "B"] as const).map((side) => (
                <span key={side} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <div
                    style={{ display: "flex", width: 10, height: 10, borderRadius: 2, background: roundColor(side) }}
                  />
                  {`round do ${teamName(side)}`}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* MVP e lanterna + destaques */}
        <div style={{ display: "flex", gap: 16, marginTop: 16 }}>
          {mvp && (
            <div
              style={{
                ...card,
                flexDirection: "column",
                alignItems: "center",
                width: 300,
                padding: 20,
                border: "1px solid rgba(251,191,36,0.55)",
                backgroundImage: "linear-gradient(180deg, rgba(251,191,36,0.2), rgba(18,20,25,0.94) 62%)",
              }}
            >
              <span style={{ fontSize: 15, fontWeight: 700, letterSpacing: 3, color: "#FBBF24" }}>MVP DA PARTIDA</span>
              <div style={{ display: "flex", position: "relative", marginTop: 26 }}>
                <div style={{ display: "flex", borderRadius: 22, border: "3px solid #F59E0B" }}>
                  <Avatar name={mvp.name} src={avatar(mvp)} size={116} ring={ring(mvp)} />
                </div>
                {/* Coroa do MVP no canto superior esquerdo da foto. */}
                <svg
                  width={48}
                  height={48}
                  viewBox="0 0 24 24"
                  fill="#FBBF24"
                  stroke="#D97706"
                  strokeWidth={1.75}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ position: "absolute", left: -24, top: -24, transform: "rotate(-28deg)" }}
                >
                  <path d="M11.562 3.266a.5.5 0 0 1 .876 0L15.39 8.87a1 1 0 0 0 1.516.294L21.183 5.5a.5.5 0 0 1 .798.519l-2.834 10.246a1 1 0 0 1-.956.734H5.81a1 1 0 0 1-.957-.734L2.02 6.02a.5.5 0 0 1 .798-.519l4.276 3.664a1 1 0 0 0 1.516-.294z" />
                  <path d="M5 21h14" />
                </svg>
              </div>
              <span style={{ fontFamily: display, fontSize: 30, fontWeight: 700, marginTop: 12, whiteSpace: "nowrap" }}>
                {mvp.name.length > 15 ? `${mvp.name.slice(0, 14)}…` : mvp.name}
              </span>
              <span style={{ fontSize: 17, color: "#D4D4D8" }}>{`${mvp.k}K / ${mvp.a}A / ${mvp.d}D`}</span>
              <span
                style={{
                  display: "flex",
                  marginTop: 8,
                  padding: "4px 12px",
                  borderRadius: 999,
                  fontSize: 14,
                  fontWeight: 700,
                  color: "#FCD34D",
                  background: "rgba(251,191,36,0.14)",
                }}
              >
                {`${signed(mvp.rp)} ELO · ${fmt(kdrOf(mvp), 2)} KDR`}
              </span>
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
            <Section title="Destaques da partida" display={display} />
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
              {highlights.map(({ key, title, color, row, name, detail }) => (
                <div
                  key={key}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    width: 221,
                    height: 80,
                    padding: "0 12px",
                    borderRadius: 12,
                    border: `1px solid ${color}80`,
                    // Degradê como o do Coringa e o da lanterna: a cor à esquerda, escurecendo até o fundo.
                    backgroundImage: `linear-gradient(90deg, ${color}38, rgba(18,20,25,0.92) 80%)`,
                  }}
                >
                  <Avatar name={name} src={avatar(row)} size={40} ring={ring(row)} />
                  <div style={{ display: "flex", flexDirection: "column" }}>
                    <span style={{ fontSize: 14, fontWeight: 700, color, whiteSpace: "nowrap" }}>{title}</span>
                    <span style={{ fontSize: 19, fontWeight: 700, whiteSpace: "nowrap" }}>
                      {name.length > 12 ? `${name.slice(0, 11)}…` : name}
                    </span>
                    <span style={{ fontSize: 14, color: C.muted, whiteSpace: "nowrap" }}>
                      {detail.length > 22 ? `${detail.slice(0, 21)}…` : detail}
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {/* Coringa e lanterna: menores que o MVP, maiores que os outros destaques (lado a lado). */}
            <div style={{ display: "flex", gap: 10, marginTop: 10 }}>
              {joker && coringa && (
                <div
                  style={{
                    ...card,
                    flex: 1,
                    alignItems: "center",
                    gap: 14,
                    padding: "14px 16px",
                    border: "1px solid rgba(168,85,247,0.55)",
                    backgroundImage: "linear-gradient(90deg, rgba(168,85,247,0.24), rgba(18,20,25,0.92) 75%)",
                  }}
                >
                  <div style={{ display: "flex", position: "relative" }}>
                    <div style={{ display: "flex", borderRadius: 14, border: "2px solid #A855F7" }}>
                      <Avatar name={joker.name} src={avatar(joker)} size={both ? 60 : 72} ring={ring(joker)} />
                    </div>
                    {jokerImg && (
                      // Chapéu de bobo no canto superior esquerdo da foto (como a coroa do MVP).
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={jokerImg}
                        width={44}
                        height={44}
                        alt=""
                        style={{ position: "absolute", left: -18, top: -18, transform: "rotate(-20deg)" }}
                      />
                    )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, letterSpacing: 3, color: "#C084FC" }}>CORINGA</span>
                    <span
                      style={{ fontFamily: display, fontSize: both ? 24 : 28, fontWeight: 700, whiteSpace: "nowrap" }}
                    >
                      {cut(jokers.map((r) => r.name).join(" e "), both ? 11 : 18)}
                    </span>
                    <span style={{ fontSize: 15, color: "#D4D4D8" }}>{`${joker.k}K / ${joker.a}A / ${joker.d}D`}</span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                    <span
                      style={{
                        display: "flex",
                        padding: "4px 12px",
                        borderRadius: 999,
                        fontSize: 15,
                        fontWeight: 700,
                        color: "#D8B4FE",
                        background: "rgba(168,85,247,0.2)",
                      }}
                    >
                      {coringaPct(coringa.pct)}
                    </span>
                    <span style={{ fontSize: 13, color: C.muted }}>da própria média</span>
                  </div>
                </div>
              )}
              {worst && (
                <div
                  style={{
                    ...card,
                    flex: 1,
                    alignItems: "center",
                    gap: both ? 14 : 16,
                    padding: both ? "14px 16px" : "14px 18px",
                    border: "1px solid rgba(240,82,82,0.5)",
                    backgroundImage: "linear-gradient(90deg, rgba(240,82,82,0.2), rgba(18,20,25,0.92) 70%)",
                  }}
                >
                  <div style={{ display: "flex", position: "relative" }}>
                    <div style={{ display: "flex", borderRadius: 14, border: `2px solid ${C.loss}` }}>
                      <Avatar name={worst.name} src={avatar(worst)} size={both ? 60 : 72} ring={ring(worst)} />
                    </div>
                    {lanternImg && (
                      // Lanterna no canto inferior direito da foto (como a coroa do MVP).
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={lanternImg}
                        width={both ? 38 : 52}
                        height={both ? 48 : 65}
                        alt=""
                        style={{ position: "absolute", right: both ? -14 : -22, bottom: both ? -14 : -18 }}
                      />
                    )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
                    <span style={{ fontSize: 14, fontWeight: 700, letterSpacing: 3, color: C.loss }}>LANTERNA</span>
                    <span
                      style={{ fontFamily: display, fontSize: both ? 24 : 28, fontWeight: 700, whiteSpace: "nowrap" }}
                    >
                      {cut(worst.name, both ? 11 : 18)}
                    </span>
                    <span style={{ fontSize: 16, color: "#D4D4D8" }}>{`${worst.k}K / ${worst.a}A / ${worst.d}D`}</span>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                    <span
                      style={{
                        display: "flex",
                        padding: "4px 12px",
                        borderRadius: 999,
                        fontSize: 15,
                        fontWeight: 700,
                        color: C.loss,
                        background: "rgba(240,82,82,0.14)",
                      }}
                    >
                      {`${fmt(kdrOf(worst), 2)} KDR`}
                    </span>
                    <span style={{ fontSize: 14, color: C.muted }}>
                      {both ? `${signed(worst.rp)} ELO` : `${fmt(worst.adr, 1)} ADR · ${signed(worst.rp)} ELO`}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Estatísticas dos jogadores */}
        <div style={{ ...card, flexDirection: "column", marginTop: 16, overflow: "hidden" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              padding: "14px 22px",
              backgroundImage: "linear-gradient(90deg, rgba(255,106,0,0.25), rgba(255,106,0,0) 70%)",
              borderBottom: `1px solid ${C.border}`,
            }}
          >
            <span style={{ fontFamily: display, fontSize: 18, fontWeight: 700, letterSpacing: 2, color: C.brand }}>
              ESTATÍSTICAS DOS JOGADORES
            </span>
            <span
              style={{
                display: "flex",
                fontSize: 12,
                fontWeight: 700,
                color: C.muted,
                border: `1px solid ${C.border}`,
                borderRadius: 6,
                padding: "3px 8px",
              }}
            >
              {report.platform === "gc" ? "GC" : report.platform === "faceit" ? "FACEIT" : "MANUAL"}
            </span>
          </div>
          <div
            style={{
              display: "flex",
              padding: "10px 18px",
              fontSize: 14,
              fontWeight: 700,
              letterSpacing: 1,
              color: C.muted,
            }}
          >
            <span style={{ width: 30 }}>#</span>
            <span style={{ flex: 1 }}>JOGADOR</span>
            {cols.map((c) => (
              <span key={c.label} style={{ width: c.width, display: "flex", justifyContent: "center" }}>
                {c.label}
              </span>
            ))}
          </div>
          {rows.map((r, idx) => (
            <div
              key={r.key}
              style={{
                display: "flex",
                alignItems: "center",
                height: ROW_H,
                padding: "0 18px",
                fontSize: 21,
                borderTop: "1px solid rgba(42,45,52,0.7)",
                background: idx % 2 ? "rgba(255,255,255,0.015)" : "transparent",
              }}
            >
              <span style={{ width: 30, color: C.subtle }}>{idx + 1}</span>
              <div style={{ flex: 1, display: "flex", alignItems: "center", gap: 10, overflow: "hidden" }}>
                <div style={{ display: "flex", width: 5, height: 26, borderRadius: 3, background: barColor(r.team) }} />
                <Avatar name={r.name} src={avatar(r)} size={34} ring={ring(r)} />
                <span style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
                  {/* Com duas etiquetas (ex.: MVP e Coringa), o nome fica mais curto. */}
                  {cut(r.name, jokers.includes(r) && (r === mvp || r === worst) ? 12 : 18)}
                </span>
                {(r === mvp || r === worst) && (
                  <span
                    style={{
                      display: "flex",
                      fontSize: 10.5,
                      fontWeight: 700,
                      letterSpacing: 1,
                      padding: "3px 6px",
                      borderRadius: 5,
                      color: r === mvp ? "#FCD34D" : C.loss,
                      background: r === mvp ? "rgba(251,191,36,0.16)" : "rgba(240,82,82,0.14)",
                    }}
                  >
                    {r !== mvp && lanternImg ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={lanternImg} width={11} height={14} alt="" style={{ marginRight: 3 }} />
                    ) : null}
                    {r === mvp ? "MVP" : "LANTERNA"}
                  </span>
                )}
                {jokers.includes(r) && (
                  <span
                    style={{
                      display: "flex",
                      alignItems: "center",
                      fontSize: 10.5,
                      fontWeight: 700,
                      letterSpacing: 1,
                      padding: "3px 6px",
                      borderRadius: 5,
                      color: "#D8B4FE",
                      background: "rgba(168,85,247,0.2)",
                    }}
                  >
                    {jokerImg ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={jokerImg} width={13} height={13} alt="" style={{ marginRight: 3 }} />
                    ) : null}
                    CORINGA
                  </span>
                )}
              </div>
              {cols.map((c) => {
                const v = c.cell(r);
                return (
                  <span key={c.label} style={{ width: c.width, display: "flex", justifyContent: "center" }}>
                    <span
                      style={{
                        display: "flex",
                        justifyContent: "center",
                        // Só K e D têm a caixinha (o gerador não aceita estilo vazio).
                        ...(v.box
                          ? {
                              minWidth: 48,
                              padding: "2px 0",
                              borderRadius: 7,
                              border: `1px solid ${v.box}59`,
                              background: `${v.box}1F`,
                            }
                          : {}),
                        color: v.color ?? C.fg,
                        fontWeight: v.bold ? 700 : 400,
                      }}
                    >
                      {v.text}
                    </span>
                  </span>
                );
              })}
            </div>
          ))}
        </div>

        {/* Desempenho no mix: largura toda, em duas colunas, embaixo da tabela. */}
        <div style={{ ...card, flexDirection: "column", marginTop: 16, padding: "16px 18px" }}>
          <Section title="Desempenho no mix" display={display} />
          <div style={{ display: "flex", gap: 40 }}>
            {[perf.slice(0, Math.ceil(perf.length / 2)), perf.slice(Math.ceil(perf.length / 2))].map((col, ci) => (
              <div key={ci} style={{ display: "flex", flexDirection: "column", gap: 3, flex: 1 }}>
                {perfRows(col)}
              </div>
            ))}
          </div>
          <span style={{ fontSize: 11, color: C.subtle, marginTop: 8 }}>
            comparado com a média de cada um nos mixes anteriores
          </span>
        </div>
      </div>

      {/* Rodapé com as faixas laranja do site */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: 120,
          marginTop: 22,
          padding: "0 40px",
          borderTop: `3px solid ${C.brand}`,
          backgroundImage: "linear-gradient(90deg, #08090B 40%, rgba(255,106,0,0.18))",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div style={{ display: "flex", flexDirection: "column" }}>
          <span style={{ fontFamily: display, fontSize: 28, fontWeight: 700, color: C.brand }}>
            {new URL(publicOrigin(request)).host}
          </span>
          <span style={{ fontSize: 17, color: C.muted }}>Estatísticas, ranking e próximos mixes</span>
        </div>
        <div style={{ display: "flex", gap: 14, marginRight: -40 }}>
          {[0.9, 0.55, 0.25].map((o) => (
            <div
              key={o}
              style={{
                display: "flex",
                width: 46,
                height: 120,
                background: C.brand,
                opacity: o,
                transform: "skewX(-28deg)",
              }}
            />
          ))}
        </div>
      </div>
    </div>,
    {
      width: WIDTH,
      height,
      fonts: fonts.length ? fonts : undefined,
      // Privado: a CDN não guarda (cada pedido passa pela checagem de acesso acima).
      headers: { "cache-control": "private, max-age=300", vary: "Cookie" },
    },
  );
}
