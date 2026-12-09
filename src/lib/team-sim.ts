/**
 * "Simular times" (Jogadores): contas puras sobre dois times montados à mão.
 * Só informação: nada aqui muda ELO, ranking ou pontuação.
 */
import type { PickProfile } from "./pick-profile";
import type { BalancePlayer } from "./team-balance";
import type { MapId } from "@/types/domain";

export const TEAM_SIZE = 5;
/** Abaixo disso, a % do mapa vem marcada como "poucos jogos". */
export const FEW_MAP_GAMES = 10;
/** Até essa diferença (pontos percentuais), o mapa é equilibrado. */
export const EVEN_MAP_DIFF = 3;

export interface SimPlayer {
  id: string;
  name: string;
  avatarUrl: string | null;
  href: string;
  elo: number;
  /** Mesmos dados do sorteio do mix (chance de vitória e "Equilibrar"). */
  balance: BalancePlayer;
  winRate: number;
  mixes: number;
  adr: number | null;
  kast: number | null;
  /** Rating da GC na liga. */
  rating: number | null;
  profile: PickProfile | null;
  /** Mapas jogados na liga: [vencidos, jogados]. */
  maps: Partial<Record<MapId, [number, number]>>;
}

/** Um mix terminado: quem jogou em cada lado e quem venceu a série (null: empate). */
export interface SimMix {
  a: string[];
  b: string[];
  w: "a" | "b" | null;
}

/* ------------------------------- Endereço -------------------------------- */

/** `?a=id,id&b=id`: no máximo 5 por time, sem repetir ninguém e só quem existe. */
export function parseTeams(a: unknown, b: unknown, valid: Set<string>): [string[], string[]] {
  const seen = new Set<string>();
  const list = (v: unknown) =>
    (typeof v === "string" ? v.split(",") : [])
      .filter((id) => valid.has(id) && !seen.has(id) && seen.add(id))
      .slice(0, TEAM_SIZE);
  const ta = list(a);
  return [ta, list(b)];
}

/* --------------------------------- Mapas --------------------------------- */

/**
 * Jogos "imaginários" a 50% somados a cada mapa: com poucos jogos a % fica perto de 50%
 * e vai se aproximando da real conforme os jogos aumentam (3 de 3 → 62%; 30 de 40 → 70%).
 */
export const MAP_PRIOR_GAMES = 10;

/** % de vitórias puxada para 50% com poucos jogos: (vitórias + 5) ÷ (jogos + 10). */
export const shrunkRate = (won: number, played: number) =>
  Math.round(((won + MAP_PRIOR_GAMES / 2) / (played + MAP_PRIOR_GAMES)) * 100);

export interface TeamMap {
  won: number;
  played: number;
  /** % de vitórias (0–100) ajustada pelos poucos jogos; null sem jogos. */
  rate: number | null;
  /** % pura (vitórias ÷ jogos); null sem jogos. */
  raw: number | null;
}

/** Vitórias do time no mapa: soma dos jogos dos 5 (quem jogou mais o mapa pesa mais). */
export function teamMap(team: SimPlayer[], map: MapId): TeamMap {
  let won = 0;
  let played = 0;
  for (const p of team) {
    const r = p.maps[map];
    if (!r) continue;
    won += r[0];
    played += r[1];
  }
  return played
    ? { won, played, rate: shrunkRate(won, played), raw: Math.round((won / played) * 100) }
    : { won, played, rate: null, raw: null };
}

export interface MapRow {
  map: MapId;
  a: TeamMap;
  b: TeamMap;
  /** % do time A na barra (A ÷ (A + B)) − 50; null sem dados de um dos lados. */
  edge: number | null;
  few: boolean;
}

export function mapRows(teamA: SimPlayer[], teamB: SimPlayer[], pool: MapId[]): MapRow[] {
  return pool.map((map) => {
    const a = teamMap(teamA, map);
    const b = teamMap(teamB, map);
    const edge =
      a.rate == null || b.rate == null
        ? null
        : a.rate + b.rate
          ? Math.round((a.rate / (a.rate + b.rate)) * 100) - 50
          : 0;
    return { map, a, b, edge, few: a.played < FEW_MAP_GAMES || b.played < FEW_MAP_GAMES };
  });
}

/**
 * Sugestão de veto: cada time bane o mapa em que está mais atrás; o mais justo é o de
 * menor diferença. Prefere mapas com jogos suficientes; null quando não há dados.
 */
export function vetoHints(rows: MapRow[]) {
  const known = rows.filter((r) => r.edge != null);
  const solid = known.filter((r) => !r.few);
  const base = solid.length >= 3 ? solid : known;
  if (!base.length) return null;
  const by = (f: (r: MapRow) => number) => [...base].sort((x, y) => f(x) - f(y) || x.map.localeCompare(y.map))[0]!;
  return {
    banA: by((r) => r.edge!).map,
    banB: by((r) => -r.edge!).map,
    fair: by((r) => Math.abs(r.edge!)).map,
  };
}

/* --------------------------------- Duelos -------------------------------- */

/** O maior ELO de um time contra o maior do outro, e assim por diante. */
export function duels(teamA: SimPlayer[], teamB: SimPlayer[]) {
  const sort = (t: SimPlayer[]) => [...t].sort((x, y) => y.elo - x.elo || x.name.localeCompare(y.name, "pt-BR"));
  const a = sort(teamA);
  const b = sort(teamB);
  return a.slice(0, b.length).map((pa, i) => {
    const pb = b[i]!;
    const winner =
      pa.rating == null || pb.rating == null || pa.rating === pb.rating ? null : pa.rating > pb.rating ? "a" : "b";
    return { a: pa, b: pb, winner: winner as "a" | "b" | null };
  });
}

/* ------------------------------ Entrosamento ----------------------------- */

export interface PairRecord {
  ids: [string, string];
  mixes: number;
  wins: number;
}

const sideOf = (m: SimMix, id: string) => (m.a.includes(id) ? "a" : m.b.includes(id) ? "b" : null);

/** Duplas do time que já jogaram no mesmo lado, das que mais jogaram juntas. */
export function teamPairs(team: string[], mixes: SimMix[]): PairRecord[] {
  const out: PairRecord[] = [];
  for (let i = 0; i < team.length; i++)
    for (let j = i + 1; j < team.length; j++) {
      const x = team[i]!;
      const y = team[j]!;
      let n = 0;
      let w = 0;
      for (const m of mixes) {
        const s = sideOf(m, x);
        if (!s || sideOf(m, y) !== s) continue;
        n++;
        if (m.w === s) w++;
      }
      if (n) out.push({ ids: [x, y], mixes: n, wins: w });
    }
  return out.sort((p, q) => q.mixes - p.mixes || q.wins - p.wins);
}

/** Mixes com o time inteiro no mesmo lado. */
export function fullTeamRecord(team: string[], mixes: SimMix[]) {
  let n = 0;
  let w = 0;
  if (team.length < 2) return { mixes: 0, wins: 0 };
  for (const m of mixes) {
    const s = sideOf(m, team[0]!);
    if (!s || !team.every((id) => sideOf(m, id) === s)) continue;
    n++;
    if (m.w === s) w++;
  }
  return { mixes: n, wins: w };
}

/** Frente a frente: mixes em lados opostos e vitórias de cada um. */
export function headToHead(x: string, y: string, mixes: SimMix[]) {
  let n = 0;
  let wx = 0;
  let wy = 0;
  for (const m of mixes) {
    const sx = sideOf(m, x);
    const sy = sideOf(m, y);
    if (!sx || !sy || sx === sy) continue;
    n++;
    if (m.w === sx) wx++;
    else if (m.w === sy) wy++;
  }
  return { mixes: n, x: wx, y: wy };
}

/* --------------------------------- Médias -------------------------------- */

/** Média do time (só de quem tem o dado); null se ninguém tem. */
export function teamAvg(team: SimPlayer[], f: (p: SimPlayer) => number | null): number | null {
  const v = team.map(f).filter((x): x is number => x != null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}
