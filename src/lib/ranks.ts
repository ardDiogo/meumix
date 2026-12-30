/**
 * Patentes: camada visual sobre o ELO da liga (não mexem no cálculo do ELO, no ranking
 * nem no balanceamento). 18 faixas; só o ELO mínimo de cada uma é editável no admin.
 * Ligadas/desligadas em feature_settings ("ranks"); faixas em app_settings ("rank_mins").
 */
import { ELO_CAP } from "./levels";

export const RANK_NAMES = [
  "Prata I",
  "Prata II",
  "Prata III",
  "Prata IV",
  "Prata Elite",
  "Prata Elite Master",
  "Ouro I",
  "Ouro II",
  "Ouro III",
  "Ouro IV",
  "AK I",
  "AK II",
  "AK Cruzada",
  "Xerife",
  "Águia I",
  "Águia II",
  "Supremo",
  "Global",
] as const;

/** Faixas aprovadas em 29/12/2026 (pelos ELOs do Lanterna + Jantinha). */
export const DEFAULT_RANK_MINS: readonly number[] = [
  0, 200, 300, 350, 400, 450, 520, 620, 670, 720, 760, 820, 900, 1000, 1050, 1100, 1200, 1350,
];

/** Sobe quando as imagens mudam: o navegador e o Cloudflare guardam cada uma por horas. */
const RANK_IMAGE_VERSION = 2;

export interface RankDef {
  /** 1–18. */
  rank: number;
  name: string;
  min: number;
  /** Último ELO da faixa (a última vai até o teto do ELO). */
  max: number;
  image: string;
}

export function buildRanks(mins: readonly number[] = DEFAULT_RANK_MINS): RankDef[] {
  return RANK_NAMES.map((name, i) => ({
    rank: i + 1,
    name,
    min: mins[i]!,
    max: i < RANK_NAMES.length - 1 ? mins[i + 1]! - 1 : ELO_CAP,
    image: `/patentes/${String(i + 1).padStart(2, "0")}.webp?v=${RANK_IMAGE_VERSION}`,
  }));
}

export function rankForElo(elo: number, ranks: readonly RankDef[]): RankDef {
  let found = ranks[0]!;
  for (const r of ranks) if (Math.max(elo, 0) >= r.min) found = r;
  return found;
}

export function nextRank(rank: RankDef, ranks: readonly RankDef[]): RankDef | null {
  return ranks.find((r) => r.rank === rank.rank + 1) ?? null;
}

/** Valida os mínimos editados no admin. Devolve a mensagem de erro ou null. */
export function validateRankMins(mins: unknown): string | null {
  if (!Array.isArray(mins) || mins.length !== RANK_NAMES.length) return `Informe as ${RANK_NAMES.length} patentes.`;
  if (mins[0] !== 0) return `${RANK_NAMES[0]} deve começar em 0.`;
  for (let i = 0; i < mins.length; i++) {
    const v = mins[i];
    if (!Number.isInteger(v)) return `${RANK_NAMES[i]}: use números inteiros.`;
    if (i > 0 && v <= mins[i - 1]) return `${RANK_NAMES[i]}: o mínimo deve ser maior que o de ${RANK_NAMES[i - 1]}.`;
    if (v > ELO_CAP) return `${RANK_NAMES[i]}: no máximo ${ELO_CAP} (teto do ELO).`;
  }
  return null;
}

/** Lê o valor salvo (JSON); inválido ou ausente: as faixas padrão. */
export function parseRankMins(value: string | null | undefined): number[] {
  if (!value) return [...DEFAULT_RANK_MINS];
  try {
    const mins = JSON.parse(value);
    return validateRankMins(mins) ? [...DEFAULT_RANK_MINS] : (mins as number[]);
  } catch {
    return [...DEFAULT_RANK_MINS];
  }
}
