/**
 * Registro do desempate de mapas entre os capitães (quadro "Mapas do mix"): o que cada
 * capitão escolheu e por que cada mapa entrou. Mesma regra de `captainMaps`
 * (src/lib/map-tiebreak.ts): escolhido pelos dois entra; na discordância, vale a escolha
 * de quem perdeu o pedra-papel-tesoura; o que o admin fechou sem escolha, sorteio.
 * Função pura (roda no navegador).
 */
export interface TiebreakLogInput {
  captains: { userId: string; name: string; choice: string[] | null }[];
  /** Capitão que perdeu o PPT (null: PPT não concluído). */
  pptLoser: string | null;
  winning: string[];
  random: string[];
  mapName: (id: string) => string;
}

const list = (names: string[]) =>
  names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} e ${names[names.length - 1]}`;

export function captainTiebreakLog({ captains, pptLoser, winning, random, mapName }: TiebreakLogInput): string[] {
  const lines: string[] = [];
  for (const c of captains)
    lines.push(c.choice?.length ? `${c.name} escolheu ${list(c.choice.map(mapName))}` : `${c.name} não escolheu`);
  const choosers = (id: string) => captains.filter((c) => c.choice?.includes(id));
  const voted = captains.filter((c) => c.choice?.length);
  const loser = captains.find((c) => c.userId === pptLoser);
  for (const id of winning) {
    const who = choosers(id);
    if (who.length === captains.length && captains.length > 1) lines.push(`${mapName(id)}: escolhido pelos dois`);
    else if (loser && who.some((c) => c.userId === loser.userId) && voted.length === captains.length)
      lines.push(
        `${mapName(id)}: capitães divergiram, vale a escolha de ${loser.name}, que perdeu no pedra-papel-tesoura`,
      );
    else if (who.length)
      lines.push(`${mapName(id)}: escolha de ${list(who.map((c) => c.name))} (o outro capitão não escolheu)`);
    else lines.push(`${mapName(id)}: definido pelo admin`);
  }
  for (const id of random) lines.push(`${mapName(id)}: sorteado (fechado pelo admin)`);
  return lines;
}
