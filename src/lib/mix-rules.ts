/** Constantes das regras do mix (docs/regras-do-mix.md). */
/**
 * Quantidade de mapas do mix: cada agenda escolhe de 2 a 10 (coluna map_count, migração 0076).
 * Cada jogador vota em exatamente essa quantidade, e entram os mais votados até ela. Sem a
 * coluna (migração ainda não rodada), vale 4, como sempre foi.
 */
export const DEFAULT_MAP_COUNT = 4;
export const MAP_COUNT_MIN = 2;
export const MAP_COUNT_MAX = 10;
/** Quantidade de mapas da agenda (linha de mix_schedules), com o padrão de 4. */
export function mapCountOf(row: { map_count?: number | null } | null | undefined) {
  const n = Number(row?.map_count);
  return Number.isInteger(n) && n >= MAP_COUNT_MIN && n <= MAP_COUNT_MAX ? n : DEFAULT_MAP_COUNT;
}
/** Padrões de quando a agenda não é conhecida (mesmo valor de antes). */
export const MAP_VOTES_PER_PLAYER = DEFAULT_MAP_COUNT;
export const CAPTAIN_VOTES_PER_PLAYER = 2;
/** Quantidade de mapas que entram na rotação, quando a agenda não é conhecida. */
export const MAPS_IN_ROTATION = DEFAULT_MAP_COUNT;
export const CAPTAINS = 2;

/** Ranking de votos: [id, votos] do mais votado para o menos votado. */
export function tally(ids: string[]) {
  const counts = new Map<string, number>();
  for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/**
 * O voto de capitão do jogador ainda vale: pelo menos um dos escolhidos segue classificado.
 * Voto só em quem saiu do mix (ou foi para a reserva) não conta: ele precisa votar de novo.
 */
export const hasValidCaptainVote = (myCandidates: string[], classified: string[]) =>
  myCandidates.some((id) => classified.includes(id));

/**
 * Todos os classificados já votaram nos capitães (1 ou 2 votos cada). Votos de
 * reservas, ou em reservas, não contam.
 */
export function allClassifiedVoted(classified: string[], votes: { voter: string; candidate: string }[]) {
  if (!classified.length) return false;
  const voters = new Set(
    votes.filter((v) => classified.includes(v.voter) && classified.includes(v.candidate)).map((v) => v.voter),
  );
  return classified.every((id) => voters.has(id));
}

/**
 * Capitães já garantidos antes de todos votarem (seção 4): o 2º colocado não
 * pode mais ser alcançado pelo 3º. Cada classificado vota em até 2 jogadores,
 * no máximo 1 voto por jogador, então o 3º ganha no máximo 1 voto de cada
 * classificado que ainda tem voto sobrando (e que não votou nele).
 */
export function captainsDecided(
  classified: string[],
  votes: { voter: string; candidate: string }[],
): [string, string] | null {
  const counted = votes.filter((v) => classified.includes(v.voter) && classified.includes(v.candidate));
  const count = new Map(classified.map((id) => [id, 0]));
  const given = new Map(classified.map((id) => [id, [] as string[]]));
  for (const v of counted) {
    count.set(v.candidate, count.get(v.candidate)! + 1);
    given.get(v.voter)!.push(v.candidate);
  }
  const order = [...count.entries()].sort((a, b) => b[1] - a[1]);
  if (order.length < 3) return null;
  const [first, second] = order;
  if (second![1] === 0) return null;
  // Para cada outro jogador, o máximo que ele ainda pode alcançar.
  for (const [id, votesNow] of order.slice(2)) {
    const canStillGet = classified.filter((voter) => {
      const g = given.get(voter)!;
      return voter !== id && g.length < CAPTAIN_VOTES_PER_PLAYER && !g.includes(id);
    }).length;
    if (votesNow + canStillGet >= second![1]) return null;
  }
  return [first![0], second![0]];
}
