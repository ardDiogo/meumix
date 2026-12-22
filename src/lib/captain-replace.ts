/**
 * Capitão substituto quando um capitão sai da lista (docs/regras-do-mix.md, seção 6).
 *
 * O outro capitão continua. Entra o jogador de maior nível do time de quem saiu (com o
 * reserva que subiu no lugar dele, se os times já foram tirados); sem time ainda, o de maior
 * nível entre os classificados. Empate no nível: maior ELO; empate no ELO: quem se inscreveu
 * primeiro.
 */
export interface CaptainCandidate {
  id: string;
  level: number;
  elo: number;
}

/** `candidates` em ordem de inscrição. Devolve null se não houver ninguém. */
export function pickReplacementCaptain(candidates: CaptainCandidate[]): string | null {
  let best: CaptainCandidate | null = null;
  for (const c of candidates) {
    if (!best || c.level > best.level || (c.level === best.level && c.elo > best.elo)) best = c;
  }
  return best?.id ?? null;
}

/**
 * Quem pode substituir o capitão que saiu, em ordem de inscrição: os classificados do time dele
 * (menos ele) e, com os times já tirados, também quem ficou sem time (o reserva que subiu no
 * lugar dele). Se o time dele ainda não tem ninguém além dele, todos os classificados menos o
 * capitão que ficou.
 */
export function replacementPool(input: {
  classified: string[];
  team: string[];
  otherTeam: string[];
  gone: string;
  stay: string;
  teamsDone: boolean;
}): string[] {
  const { classified, team, otherTeam, gone, stay, teamsDone } = input;
  const inTeams = new Set([...team, ...otherTeam]);
  const own = new Set(team.filter((id) => id !== gone && id !== stay));
  const pool = classified.filter((id) => own.has(id) || (teamsDone && id !== stay && !inTeams.has(id)));
  return own.size && pool.length ? pool : classified.filter((id) => id !== stay);
}
