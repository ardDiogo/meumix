/**
 * Times equilibrados para o draft do campeonato (simulação): cada time fica com o seu
 * capitão e um jogador de cada pote, e a busca deixa a força dos times o mais parecida
 * possível. A força de cada jogador é a mesma do mix (playerStrength); aqui só se soma.
 * Funções puras (teste: `npm run test:campeonato`).
 */

export interface BalanceTeam {
  id: string;
  /** Força do capitão. */
  captain: number;
}

export interface BalancedResult {
  /** Por time: o jogador de cada pote (índice 0 = pote 1). */
  rosters: Record<string, string[]>;
  /** Força total de cada time (capitão + escolhidos). */
  totals: Record<string, number>;
}

/** Espalhamento: soma dos quadrados da diferença para a média (menor = mais equilibrado). */
const spread = (totals: number[]) => {
  const mean = totals.reduce((s, x) => s + x, 0) / totals.length;
  return totals.reduce((s, x) => s + (x - mean) ** 2, 0);
};

/** Gerador simples com semente (o mesmo grupo e a mesma semente dão o mesmo resultado). */
export function seededRandom(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/**
 * Distribui os potes entre os times. `pots[k]` tem exatamente um jogador por time.
 * Começa de várias ordens aleatórias e troca jogadores do mesmo pote entre dois times
 * enquanto a troca deixar os times mais parecidos; fica com o melhor resultado.
 */
export function balanceByPots(
  teams: BalanceTeam[],
  pots: { id: string; strength: number }[][],
  opts: { restarts?: number; random?: () => number } = {},
): BalancedResult | null {
  const n = teams.length;
  if (!n || pots.some((p) => p.length !== n)) return null;
  const random = opts.random ?? Math.random;
  const restarts = opts.restarts ?? 300;
  const str = (pot: number, i: number) => pots[pot]![i]!.strength;

  let best: { assign: number[][]; score: number } | null = null;
  for (let r = 0; r < restarts; r++) {
    // assign[pot][team] = índice do jogador do pote que vai para o time.
    const assign = pots.map(() => {
      const a = Array.from({ length: n }, (_, i) => i);
      for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [a[i], a[j]] = [a[j]!, a[i]!];
      }
      return a;
    });
    const totals = teams.map((t, ti) => t.captain + assign.reduce((s, a, pot) => s + str(pot, a[ti]!), 0));
    let score = spread(totals);
    let improved = true;
    while (improved) {
      improved = false;
      for (let pot = 0; pot < pots.length; pot++) {
        for (let i = 0; i < n; i++) {
          for (let j = i + 1; j < n; j++) {
            const a = assign[pot]!;
            const d = str(pot, a[j]!) - str(pot, a[i]!);
            if (!d) continue;
            totals[i]! += d;
            totals[j]! -= d;
            const next = spread(totals);
            if (next < score - 1e-9) {
              score = next;
              [a[i], a[j]] = [a[j]!, a[i]!];
              improved = true;
            } else {
              totals[i]! -= d;
              totals[j]! += d;
            }
          }
        }
      }
    }
    if (!best || score < best.score - 1e-9) best = { assign: assign.map((a) => [...a]), score };
  }
  const rosters: Record<string, string[]> = {};
  const totals: Record<string, number> = {};
  teams.forEach((t, ti) => {
    rosters[t.id] = best!.assign.map((a, pot) => pots[pot]![a[ti]!]!.id);
    totals[t.id] = t.captain + best!.assign.reduce((s, a, pot) => s + str(pot, a[ti]!), 0);
  });
  return { rosters, totals };
}

/**
 * Chance média de um time contra cada um dos outros, pela mesma conta do mix
 * (força A ÷ (força A + força B)). Times iguais = 50%.
 */
export function averageChance(totals: Record<string, number>) {
  const ids = Object.keys(totals);
  return Object.fromEntries(
    ids.map((id) => {
      const others = ids.filter((o) => o !== id);
      if (!others.length) return [id, 0.5];
      const sum = others.reduce((s, o) => {
        const a = totals[id]!;
        const b = totals[o]!;
        return s + (a + b > 0 ? a / (a + b) : 0.5);
      }, 0);
      return [id, sum / others.length];
    }),
  );
}
