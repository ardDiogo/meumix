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
 * Coringa do BOLÃO de cada mix com Coringa (data a partir de `CORINGA_SINCE`), numa passada
 * pela história em ordem: média só dos mixes anteriores, para os pontos não mudarem depois.
 * Só entra quem tinha `CORINGA_MIN_MIXES` mixes antes. Sem ninguém elegível, null.
 */
export function coringaByMatch(matches: CoringaMatch[]): Record<string, CoringaResult | null> {
  const ordered = [...matches].sort(
    (a, b) =>
      a.eventDate.localeCompare(b.eventDate) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
  const acc = new Map<string, Acc>();
  const out: Record<string, CoringaResult | null> = {};
  for (const m of ordered) {
    if (coringaActive(m.eventDate))
      out[m.id] = bestOf(m, (r) => {
        const a = acc.get(r.userId);
        return a && a.mixes >= CORINGA_MIN_MIXES ? a : null;
      });
    // Depois de conferir, este mix entra na média dos próximos.
    for (const r of m.records) add(acc, r, 1);
  }
  return out;
}

/**
 * Coringa de cada mix para MOSTRAR (destaques, tabela, imagem, perfil, líderes): o 1º do
 * "Geral" do Desempenho no mix, com a média de cada um nos OUTROS mixes (antes e depois).
 * Acompanha o quadro, então pode mudar quando novos mixes acontecem (o bolão não muda).
 */
export function coringaByOverall(matches: CoringaMatch[]): Record<string, CoringaResult | null> {
  const total = new Map<string, Acc>();
  for (const m of matches) for (const r of m.records) add(total, r, 1);
  const out: Record<string, CoringaResult | null> = {};
  for (const m of matches) {
    // Média nos outros mixes = história toda menos este mix.
    const others = new Map<string, Acc>();
    for (const r of m.records) add(others, r, -1, others.get(r.userId) ?? { ...total.get(r.userId)! });
    out[m.id] = bestOf(m, (r) => {
      const a = others.get(r.userId)!;
      return a.mixes >= 1 ? a : null;
    });
  }
  return out;
}

/** Quem mais passou da própria média no mix (empate exato: todos). */
function bestOf(m: CoringaMatch, avgOf: (r: CoringaRecord) => Acc | null): CoringaResult | null {
  let best: CoringaResult | null = null;
  for (const r of m.records) {
    const a = avgOf(r);
    if (!a) continue;
    const value = overall(statRow(r), averageOf(a))?.value;
    if (value == null) continue;
    if (!best || value > best.pct + 1e-9) best = { ids: [r.userId], pct: value };
    else if (Math.abs(value - best.pct) <= 1e-9 && !best.ids.includes(r.userId)) best.ids.push(r.userId);
  }
  return best;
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
