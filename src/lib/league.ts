/** Ligas: tipos e nomes, sem dependência do servidor. */

export interface League {
  id: string;
  slug: string;
  name: string;
  /** Dia do mix (0 = domingo). */
  weekday: number | null;
  /** Foto (capa) da liga: URL da imagem, ou null (mostra a letra). */
  logoUrl?: string | null;
  /** Quem não participa de nenhuma liga (as consultas voltam vazias). */
  none?: boolean;
}

/** Cookie com o slug da liga escolhida no seletor. */
export const LEAGUE_COOKIE = "meumix_liga";

/** A liga principal nasceu como "MeuMix": no site ela é o Mix da Lanterna (segunda). */
export function leagueLabel(slug: string, name: string) {
  return slug === "principal" && (!name || name === "MeuMix") ? "Mix da Lanterna" : name;
}

/** URL da foto da liga; muda quando a foto é trocada (cache longo do navegador). */
export const leagueLogoUrl = (id: string, updatedAt: string | null | undefined) =>
  updatedAt ? `/api/ligas/${id}/foto?v=${new Date(updatedAt).getTime()}` : null;

export const validLeagueSlug = (s: unknown): s is string => typeof s === "string" && /^[a-z0-9-]{1,40}$/.test(s);

const WEEKDAY_FULL = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];

/** Subtítulo da liga: "Mix de Segunda-feira". */
export const leagueDayLabel = (weekday: number | null | undefined) =>
  weekday == null ? null : `Mix de ${WEEKDAY_FULL[weekday] ?? ""}`;

const WEEKDAY_PLURAL = ["Domingos", "Segundas", "Terças", "Quartas", "Quintas", "Sextas", "Sábados"];
const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** Dia curto da liga: "Segundas" (lista) ou "Seg" (botão do topo). */
export const leagueDayShort = (weekday: number | null | undefined, kind: "plural" | "short" = "plural") =>
  weekday == null ? null : ((kind === "plural" ? WEEKDAY_PLURAL : WEEKDAY_SHORT)[weekday] ?? null);

/** Nome sem o "Mix da/do/de": "Lanterna". */
export const leagueShortName = (name: string) => name.replace(/^Mix d[aeo] /i, "");

const LEAGUE_COLORS = [
  "from-orange-500 to-orange-700",
  "from-violet-500 to-violet-700",
  "from-sky-500 to-sky-700",
  "from-emerald-500 to-emerald-700",
  "from-rose-500 to-rose-700",
  "from-amber-500 to-amber-700",
];

/** Cor fixa da liga (classes do gradiente): Lanterna laranja, Jantinha roxa; as outras, pelo slug. */
export function leagueColor(slug: string) {
  if (slug === "principal") return LEAGUE_COLORS[0]!;
  if (slug === "terca") return LEAGUE_COLORS[1]!;
  let h = 0;
  for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return LEAGUE_COLORS[1 + (h % (LEAGUE_COLORS.length - 1))]!;
}

/**
 * "Hoje" no fuso de Brasília, com o dia virando às 6h: o mix de segunda que passa
 * da meia-noite continua sendo segunda.
 */
export function leagueToday(now = new Date()) {
  const local = new Date(now.getTime() - (3 + 6) * 3_600_000);
  return { date: local.toISOString().slice(0, 10), weekday: local.getUTCDay() };
}

/** Valor do cookie: a liga escolhida e o dia da escolha ("terca|2026-11-10"). */
export const leagueCookieValue = (slug: string, now = new Date()) => `${slug}|${leagueToday(now).date}`;

/**
 * Qual liga abrir. Ordem: a escolhida no seletor hoje; a liga com mix hoje (pela agenda,
 * `withMixToday`, ex.: um jogo numa quinta; senão pelo dia de costume: segunda →
 * Lanterna); a última escolhida; a primeira em que a pessoa joga; a primeira visível.
 */
export function pickLeagueSlug(
  cookie: string | null | undefined,
  visible: { slug: string; weekday: number | null }[],
  memberSlugs: Set<string>,
  now = new Date(),
  withMixToday: Set<string> = new Set(),
): string | null {
  if (!visible.length) return null;
  const has = (s: string | undefined) => !!s && visible.some((l) => l.slug === s);
  const [chosen, day] = (cookie ?? "").split("|");
  const today = leagueToday(now);
  if (has(chosen) && day === today.date) return chosen!;
  const ofToday = [
    ...visible.filter((l) => withMixToday.has(l.slug)),
    ...visible.filter((l) => !withMixToday.has(l.slug) && l.weekday === today.weekday),
  ];
  const pick = ofToday.find((l) => memberSlugs.has(l.slug)) ?? ofToday[0];
  if (pick) return pick.slug;
  if (has(chosen)) return chosen!;
  return (visible.find((l) => memberSlugs.has(l.slug)) ?? visible[0]!).slug;
}
