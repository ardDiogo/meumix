/**
 * "Simular times" (Jogadores): contas puras sobre dois times montados à mão.
 * Só informação: nada aqui muda ELO, ranking ou pontuação.
 */
import { AXIS_LABEL, PROFILE_AXES } from "./gc-profile";
import { teamProfile, usable, type PickProfile } from "./pick-profile";
import { winProbability, type BalancePlayer } from "./team-balance";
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

/** Um número do time antes e depois de uma troca, com o valor de quem saiu e de quem entrou. */
export interface SwapChange {
  key: string;
  label: string;
  from: number;
  to: number;
  /** Como mostrar: inteiro, porcentagem, duas casas (rating/perfil). */
  format: "int" | "pct" | "dec";
  /** Valor de quem saiu e de quem entrou (no mapa: % pura de vitórias). */
  out: number | null;
  in: number | null;
  /** Só mapas: jogos de quem saiu e de quem entrou, e se o time tem poucos jogos nele. */
  games?: { out: number; in: number };
  few?: boolean;
}

export type SwapGroup = "forca" | "estilo" | "mapas";

export interface SwapImpact {
  /** Chance de vitória do time (0–100), antes e depois. */
  win: { from: number; to: number };
  /** Maiores mudanças de cada grupo, da mais forte para a mais fraca (melhoras e pioras juntas). */
  groups: Record<SwapGroup, SwapChange[]>;
}

/** Menor mudança que vale mostrar, por número; também serve de régua para ordenar mudanças de escalas diferentes. */
export const SWAP_STEP = { elo: 10, winRate: 2, rating: 0.03, adr: 2, kast: 2, axis: 0.08, map: 3 } as const;
/** Quantos itens mostrar em cada grupo. */
export const SWAP_TOP: Record<SwapGroup, number> = { forca: 3, estilo: 3, mapas: 2 };

type Side2 = { team: SimPlayer[]; rival: SimPlayer[] };
const chanceOf = (t: Side2) =>
  winProbability(
    t.team.map((p) => p.balance),
    t.rival.map((p) => p.balance),
  );

/**
 * O que um time ganha e perde com uma troca: compara o time antes e depois (médias, perfil da GC e
 * % ajustada de cada mapa) e devolve as maiores mudanças de cada grupo. Só leitura dos mesmos
 * números que os cartões já mostram.
 */
export function swapImpact(
  before: Side2,
  after: Side2,
  pool: MapId[],
  mapName: (id: MapId) => string = (id) => id,
): SwapImpact {
  const ids = new Set(after.team.map((p) => p.id));
  const out = before.team.find((p) => !ids.has(p.id)) ?? null;
  const inn = after.team.find((p) => !before.team.some((q) => q.id === p.id)) ?? null;
  const all: Record<SwapGroup, (SwapChange & { score: number })[]> = { forca: [], estilo: [], mapas: [] };
  const push = (
    group: SwapGroup,
    c: Omit<SwapChange, "from" | "to"> & { from: number | null; to: number | null },
    step: number,
  ) => {
    if (c.from == null || c.to == null) return;
    const score = (c.to - c.from) / step;
    if (Math.abs(score) >= 1) all[group].push({ ...c, from: c.from, to: c.to, score });
  };
  const stat = (
    key: string,
    label: string,
    f: (p: SimPlayer) => number | null,
    step: number,
    format: SwapChange["format"],
  ) =>
    push(
      "forca",
      {
        key,
        label,
        format,
        from: teamAvg(before.team, f),
        to: teamAvg(after.team, f),
        out: out && f(out),
        in: inn && f(inn),
      },
      step,
    );
  stat("elo", "ELO médio", (p) => p.elo, SWAP_STEP.elo, "int");
  stat("winRate", "Vitórias na liga", (p) => p.winRate, SWAP_STEP.winRate, "pct");
  stat("rating", "Rating GC", (p) => p.rating, SWAP_STEP.rating, "dec");
  stat("adr", "ADR", (p) => p.adr, SWAP_STEP.adr, "int");
  stat("kast", "KAST", (p) => p.kast, SWAP_STEP.kast, "pct");

  const prof = (t: SimPlayer[]) => {
    const by = new Map(t.map((p) => [p.id, p.profile]));
    return teamProfile([...by.keys()], (id) => by.get(id)).profile;
  };
  const pa = prof(before.team);
  const pb = prof(after.team);
  const own = (p: SimPlayer | null) => (p ? usable(p.profile) : null);
  if (pa && pb)
    for (const ax of PROFILE_AXES)
      push(
        "estilo",
        {
          key: `axis:${ax}`,
          label: AXIS_LABEL[ax],
          format: "dec",
          from: pa[ax] ?? null,
          to: pb[ax] ?? null,
          out: own(out)?.[ax] ?? null,
          in: own(inn)?.[ax] ?? null,
        },
        SWAP_STEP.axis,
      );

  const rec = (p: SimPlayer | null, map: MapId) => {
    const r = p?.maps[map];
    return r && r[1] ? { rate: Math.round((r[0] / r[1]) * 100), games: r[1] } : { rate: null, games: 0 };
  };
  for (const map of pool) {
    const b = teamMap(before.team, map);
    const a = teamMap(after.team, map);
    const o = rec(out, map);
    const n = rec(inn, map);
    push(
      "mapas",
      {
        key: `map:${map}`,
        label: mapName(map),
        format: "pct",
        from: b.rate,
        to: a.rate,
        out: o.rate,
        in: n.rate,
        games: { out: o.games, in: n.games },
        few: Math.min(b.played, a.played) < FEW_MAP_GAMES,
      },
      SWAP_STEP.map,
    );
  }

  const top = (g: SwapGroup): SwapChange[] =>
    all[g]
      .sort((x, y) => Math.abs(y.score) - Math.abs(x.score))
      .slice(0, SWAP_TOP[g])
      .map(({ score, ...c }) => (void score, c));
  return {
    win: { from: Math.round(chanceOf(before) * 100), to: Math.round(chanceOf(after) * 100) },
    groups: { forca: top("forca"), estilo: top("estilo"), mapas: top("mapas") },
  };
}

/** Uma troca sugerida: quem sai de A, quem sai de B e a chance de A (0–100) depois dela. */
export interface SwapSuggestion {
  a: string;
  b: string;
  probA: number;
}

/**
 * Testa todas as trocas de um jogador de A por um de B (25 num 5 × 5) e devolve as que deixam a
 * chance de vitória mais perto de 50% do que está hoje, da melhor para a pior. Mesma conta do sorteio.
 */
export function suggestSwaps(A: SimPlayer[], B: SimPlayer[]): SwapSuggestion[] {
  const gap = (p: number) => Math.abs(p - 50);
  const now = gap(Math.round(chanceOf({ team: A, rival: B }) * 100));
  const list: SwapSuggestion[] = [];
  for (const x of A)
    for (const y of B) {
      const a2 = A.map((p) => (p.id === x.id ? y : p));
      const b2 = B.map((p) => (p.id === y.id ? x : p));
      const probA = Math.round(chanceOf({ team: a2, rival: b2 }) * 100);
      if (gap(probA) < now) list.push({ a: x.id, b: y.id, probA });
    }
  return list.sort((x, y) => gap(x.probA) - gap(y.probA));
}

/** Cada parte da força de um jogador (conferência); a soma é igual a playerStrength (ver teste). */
export interface StrengthParts {
  elo: number;
  winRate: number;
  mvp: number;
  lantern: number;
  experience: number;
  adr: number;
  kast: number;
  csrep: number;
}

/**
 * Abre a força do jogador nas mesmas parcelas de playerStrength (team-balance), só para mostrar.
 * A chance de vitória continua usando playerStrength; o teste garante que as duas batem.
 */
export function strengthParts(p: BalancePlayer): StrengthParts {
  const g = Math.max(0, p.games);
  const wr = g ? p.wins / g : 0.5;
  const prior = 30;
  const adjusted = g < prior ? (wr * g + 0.5 * prior) / (g + prior) : wr;
  return {
    elo: p.elo / 15,
    winRate: adjusted * 40,
    mvp: (g ? p.mvps / g : 0) * 30,
    lantern: -((g ? p.lanterns / g : 0) * 20) || 0,
    experience: Math.min(g, prior) / 3,
    adr: (p.adr ?? 70) * 0.1,
    kast: (p.kast ?? 65) * 0.1,
    csrep: p.hltv != null ? (p.hltv - 1) * 15 : 0,
  };
}

export interface CaptainSplit {
  /** Capitão em 1º nos dois times. */
  teamA: string[];
  teamB: string[];
  /** Chance do time A (0–1), com a fórmula de winProbability sem mudança. */
  probA: number;
}

/**
 * Proposta para os capitães: entre as 70 divisões com cada capitão de um lado,
 * a de chance mais perto de 50% × 50%. No empate, fica a primeira encontrada
 * (ordem fixa: o mesmo grupo sempre gera a mesma proposta).
 */
export function captainSplit(players: BalancePlayer[], captainA: string, captainB: string): CaptainSplit | null {
  const capA = players.find((p) => p.id === captainA);
  const capB = players.find((p) => p.id === captainB);
  if (!capA || !capB || captainA === captainB || players.length !== TEAM_SIZE * 2) return null;
  const rest = players.filter((p) => p.id !== captainA && p.id !== captainB);
  let best: CaptainSplit | null = null;
  let bestGap = Infinity;
  const n = rest.length;
  for (let mask = 0; mask < 1 << n; mask++) {
    let bits = 0;
    for (let m = mask; m; m &= m - 1) bits++;
    if (bits !== TEAM_SIZE - 1) continue;
    const a = [capA, ...rest.filter((_, i) => mask & (1 << i))];
    const b = [capB, ...rest.filter((_, i) => !(mask & (1 << i)))];
    const probA = winProbability(a, b);
    const gap = Math.abs(probA - 0.5);
    if (gap < bestGap - 1e-12) {
      bestGap = gap;
      best = { teamA: a.map((p) => p.id), teamB: b.map((p) => p.id), probA };
    }
  }
  return best;
}

/**
 * Divisão mais perto de 50% × 50% (winProbability sem mudança) entre as 126 divisões
 * dos 10 jogadores, sem capitão fixo. No empate, a primeira encontrada.
 */
export function evenSplit(players: BalancePlayer[]): CaptainSplit | null {
  if (players.length !== TEAM_SIZE * 2) return null;
  const [first, ...rest] = players;
  let best: CaptainSplit | null = null;
  let bestGap = Infinity;
  for (let mask = 0; mask < 1 << rest.length; mask++) {
    let bits = 0;
    for (let m = mask; m; m &= m - 1) bits++;
    if (bits !== TEAM_SIZE - 1) continue;
    const a = [first!, ...rest.filter((_, i) => mask & (1 << i))];
    const b = rest.filter((_, i) => !(mask & (1 << i)));
    const probA = winProbability(a, b);
    const gap = Math.abs(probA - 0.5);
    if (gap < bestGap - 1e-12) {
      bestGap = gap;
      best = { teamA: a.map((p) => p.id), teamB: b.map((p) => p.id), probA };
    }
  }
  return best;
}
