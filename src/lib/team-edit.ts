/**
 * Times montados à mão pelo admin (arrastando no painel do mix). Confere que são uma divisão
 * válida da lista: só classificados, todos eles, sem repetir, metade em cada time e cada
 * capitão em 1º lugar no próprio time. Devolve a mensagem do problema ou null.
 */
export function teamEditError(input: {
  teamA: string[];
  teamB: string[];
  captainA: string;
  captainB: string;
  classified: string[];
}): string | null {
  const { teamA, teamB, captainA, captainB, classified } = input;
  if (teamA[0] !== captainA || teamB[0] !== captainB) return "Cada capitão precisa continuar no próprio time.";
  const all = [...teamA, ...teamB];
  if (new Set(all).size !== all.length) return "Um jogador aparece nos dois times.";
  const listed = new Set(classified);
  if (all.some((id) => !listed.has(id))) return "Só jogadores classificados podem estar nos times.";
  if (all.length !== classified.length) return "Todos os classificados precisam estar num time.";
  if (teamA.length !== teamB.length) return "Os dois times precisam ter o mesmo número de jogadores.";
  return null;
}

/** Quem mudou de time (para o histórico e o aviso). */
export function teamEditChanges(before: { a: string[]; b: string[] }, after: { a: string[]; b: string[] }) {
  const was = new Map<string, "A" | "B">([
    ...before.a.map((id) => [id, "A"] as const),
    ...before.b.map((id) => [id, "B"] as const),
  ]);
  const moves: { id: string; from: "A" | "B"; to: "A" | "B" }[] = [];
  for (const [list, to] of [
    [after.a, "A"],
    [after.b, "B"],
  ] as const)
    for (const id of list)
      if (was.get(id) !== to) moves.push({ id, from: was.get(id) ?? (to === "A" ? "B" : "A"), to });
  return moves;
}
