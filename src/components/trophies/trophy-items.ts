import type { Trophy } from "@/lib/trophies";

const ROLE = { 1: "Campeão", 2: "Vice-campeão", 3: "Terceiro lugar" } as const;
import type { CaseItem } from "./trophy-case";

/** Troféu → card da estante (nomes dos jogadores pelo mapa id → nick). */
export function toCaseItem(t: Trophy, nick: Map<string, string>): CaseItem {
  const names = t.playerIds.map((id) => nick.get(id) ?? "Jogador").sort((a, b) => a.localeCompare(b, "pt-BR"));
  const when = t.date ? ` Encerrado em ${t.date.slice(8, 10)}/${t.date.slice(5, 7)}/${t.date.slice(0, 4)}.` : "";
  return {
    id: `${t.championshipId}-${t.place}`,
    place: t.place,
    title: t.championship,
    subtitle: t.teamName,
    detail: names.join(" · "),
    description: `${ROLE[t.place]} do campeonato ${t.championship}, com o ${t.teamName}.${when} Jogadores: ${names.join(", ")}. Cada um recebe este troféu no perfil.`,
    href: `/campeonatos/${t.slug}`,
  };
}

/** Troféus ainda sem dono de um campeonato em andamento: os três lugares, "em disputa". */
export function contestedItems(c: { id: string; slug: string; name: string }): CaseItem[] {
  return ([1, 2, 3] as const).map((place) => ({
    id: `${c.id}-${place}-disputa`,
    place,
    title: c.name,
    subtitle: "Em disputa",
    detail: "Sem dono ainda",
    description: `Em disputa: vai para o ${ROLE[place].toLowerCase()} do campeonato ${c.name} quando ele terminar. Todo jogador do time recebe o troféu no perfil.`,
    href: `/campeonatos/${c.slug}`,
  }));
}
