/**
 * Coringa do bolão: quem mais jogou acima da própria média no mix. É o 1º do "Geral" do
 * Desempenho no mix (`overall`), com a média de cada jogador nos mixes ANTERIORES a este:
 * no mix mais recente dá o mesmo que o quadro, e o resultado de um mix antigo não muda
 * quando outros mixes acontecem depois. Funções puras, testadas em `coringa.test.ts`.
 */
import type { StatRow } from "./match-highlights";
import { overall } from "./performance";
import { CORINGA_MIN_MIXES, coringaActive, type CoringaResult } from "./bolao";

/** Linha de um jogador num mix (como está em `player_match_records`). */
export interface CoringaRecord {
  userId: string;
  kills: number | null;
  deaths: number | null;
  firstKills: number | null;
  adr: number | string | null;
  kast: number | string | null;
}

export interface CoringaMatch {
  id: string;
  eventDate: string;
  /** Desempate da ordem no mesmo dia (ex.: finalized_at). */
  createdAt: string;
  records: CoringaRecord[];
}

const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

/** Somas da média de um jogador (a mesma conta de `averagesFromRows`). */
interface Acc {
  mixes: number;
  kills: number;
  deaths: number;
  fk: number;
  adr: number;
  adrN: number;
  kast: number;
  kastN: number;
}

const averageOf = (a: Acc) => ({
  mixes: a.mixes,
  kdr: a.deaths ? a.kills / a.deaths : a.kills,
  adr: a.adrN ? a.adr / a.adrN : null,
  fk: a.mixes ? a.fk / a.mixes : 0,
  kast: a.kastN ? a.kast / a.kastN : null,
});

/** Linha no formato que o "Geral" lê (só KDR, ADR, FK e KAST importam). */
const statRow = (r: CoringaRecord) =>
  ({
    k: r.kills ?? 0,
    d: r.deaths ?? 0,
    fk: r.firstKills ?? 0,
    adr: num(r.adr),
    kast: num(r.kast),
  }) as StatRow;

/**
 * Coringa de cada mix com Coringa (data a partir de `CORINGA_SINCE`), numa passada pela
 * história em ordem. Só entra quem tinha `CORINGA_MIN_MIXES` mixes antes. Sem ninguém
 * elegível, o mix fica sem Coringa (null). Com `all`, também os mixes antigos (histórico,
 * só para mostrar; o bolão só conta a partir de `CORINGA_SINCE`): num mix antigo em que
 * ninguém tinha `CORINGA_MIN_MIXES` mixes antes (começo da liga), o Coringa é o 1º do
 * "Geral" do Desempenho no mix, com a média nos OUTROS mixes (antes e depois).
 */
export function coringaByMatch(
  matches: CoringaMatch[],
  { all = false }: { all?: boolean } = {},
): Record<string, CoringaResult | null> {
  const ordered = [...matches].sort(
    (a, b) =>
      a.eventDate.localeCompare(b.eventDate) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  const acc = new Map<string, Acc>();
  const out: Record<string, CoringaResult | null> = {};
  // Mixes antigos sem ninguém elegível: conferidos no fim, com a média de toda a história menos o mix.
  const fallback: CoringaMatch[] = [];
  for (const m of ordered) {
    if (all || coringaActive(m.eventDate)) {
      let best: CoringaResult | null = null;
      for (const r of m.records) {
        const a = acc.get(r.userId);
        if (!a || a.mixes < CORINGA_MIN_MIXES) continue;
        const value = overall(statRow(r), averageOf(a))?.value;
        if (value == null) continue;
        if (!best || value > best.pct + 1e-9) best = { ids: [r.userId], pct: value };
        else if (Math.abs(value - best.pct) <= 1e-9 && !best.ids.includes(r.userId)) best.ids.push(r.userId);
      }
      out[m.id] = best;
      if (!best && all && !coringaActive(m.eventDate)) fallback.push(m);
    }
    // Depois de conferir, este mix entra na média dos próximos.
    for (const r of m.records) add(acc, r, 1);
  }
  // `acc` agora tem a história toda: tira o próprio mix e fica a média "nos outros mixes".
  for (const m of fallback) {
    const others = new Map<string, Acc>();
    for (const r of m.records) {
      const a = others.get(r.userId) ?? { ...acc.get(r.userId)! };
      add(others, r, -1, a);
    }
    let best: CoringaResult | null = null;
    for (const r of m.records) {
      const a = others.get(r.userId)!;
      if (a.mixes < 1) continue;
      const value = overall(statRow(r), averageOf(a))?.value;
      if (value == null) continue;
      if (!best || value > best.pct + 1e-9) best = { ids: [r.userId], pct: value };
      else if (Math.abs(value - best.pct) <= 1e-9 && !best.ids.includes(r.userId)) best.ids.push(r.userId);
    }
    out[m.id] = best;
  }
  return out;
}

/** Soma (sign 1) ou tira (sign -1) uma linha da média de um jogador. */
function add(map: Map<string, Acc>, r: CoringaRecord, sign: 1 | -1, start?: Acc) {
  const a = start ?? map.get(r.userId) ?? { mixes: 0, kills: 0, deaths: 0, fk: 0, adr: 0, adrN: 0, kast: 0, kastN: 0 };
  a.mixes += sign;
  a.kills += sign * (r.kills ?? 0);
  a.deaths += sign * (r.deaths ?? 0);
  a.fk += sign * (r.firstKills ?? 0);
  const adr = num(r.adr);
  if (adr != null) {
    a.adr += sign * adr;
    a.adrN += sign;
  }
  const kast = num(r.kast);
  if (kast != null) {
    a.kast += sign * kast;
    a.kastN += sign;
  }
  map.set(r.userId, a);
}
