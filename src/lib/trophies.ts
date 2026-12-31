/**
 * Troféus dos campeonatos: ouro, prata e bronze para os três primeiros da
 * colocação final (a mesma da página do campeonato, finalPlacing). Todo jogador
 * do time recebe o troféu. Só campeonatos finalizados. Funções puras
 * (teste: `npm run test:campeonato`). Nada é gravado: tudo sai dos resultados.
 */

export type TrophyPlace = 1 | 2 | 3;
/** Troféus do pódio e a medalha de MVP. */
export type AwardKind = TrophyPlace | "mvp";
/** Endereços dos modelos 3D (.glb) do troféu e da medalha, quando existem em public/trofeus. */
export interface TrophyModels {
  trophy?: string;
  medal?: string;
  /** Arte da medalha de MVP (PNG/WebP com fundo transparente), usada como face em relevo. */
  medalImage?: string;
  /** Artes dos troféus de 1º, 2º e 3º lugar, do mesmo jeito. */
  goldImage?: string;
  silverImage?: string;
  bronzeImage?: string;
}

export interface Trophy {
  championshipId: string;
  slug: string;
  championship: string;
  /** Data que conta para a temporada: fim do campeonato (sem ela, o início). */
  date: string | null;
  place: TrophyPlace;
  teamId: string;
  teamName: string;
  teamColor: string;
  /** Jogadores do time (o capitão incluído). */
  playerIds: string[];
}

export const TROPHY_METAL: Record<
  AwardKind,
  { key: "ouro" | "prata" | "bronze" | "mvp"; label: string; color: string }
> = {
  1: { key: "ouro", label: "Ouro", color: "#f0c24b" },
  2: { key: "prata", label: "Prata", color: "#cfd6e0" },
  3: { key: "bronze", label: "Bronze", color: "#d98a52" },
  mvp: { key: "mvp", label: "MVP", color: "#ff9a3c" },
};

export const PLACE_LABEL: Record<AwardKind, string> = { 1: "1º lugar", 2: "2º lugar", 3: "3º lugar", mvp: "MVP" };

/** Medalha de MVP: o MVP do campeonato (o mesmo da página do campeonato: maior rating da GC). */
export interface MvpMedal {
  championshipId: string;
  slug: string;
  championship: string;
  date: string | null;
  userId: string;
  rating: number | null;
}

export function mvpMedal(
  c: { id: string; slug: string; name: string; status: string; startsOn: string | null; endsOn: string | null },
  mvp: { userId: string | null; rating: number | null } | null,
): MvpMedal | null {
  if (c.status !== "finished" || !mvp?.userId) return null;
  return {
    championshipId: c.id,
    slug: c.slug,
    championship: c.name,
    date: c.endsOn ?? c.startsOn,
    userId: mvp.userId,
    rating: mvp.rating,
  };
}

export function podiumTrophies(
  c: { id: string; slug: string; name: string; status: string; startsOn: string | null; endsOn: string | null },
  placing: (string | null)[],
  teams: { id: string; name: string; color: string; captainId: string | null }[],
  players: { userId: string; teamId: string | null }[],
): Trophy[] {
  if (c.status !== "finished") return [];
  const out: Trophy[] = [];
  ([1, 2, 3] as const).forEach((place) => {
    const teamId = placing[place - 1];
    const team = teamId ? teams.find((t) => t.id === teamId) : null;
    if (!team) return;
    const ids = new Set(players.filter((p) => p.teamId === team.id).map((p) => p.userId));
    if (team.captainId) ids.add(team.captainId);
    out.push({
      championshipId: c.id,
      slug: c.slug,
      championship: c.name,
      date: c.endsOn ?? c.startsOn,
      place,
      teamId: team.id,
      teamName: team.name,
      teamColor: team.color,
      playerIds: [...ids],
    });
  });
  return out;
}

/** Ano e mês (0–11) da temporada, pela data do troféu. */
export function trophySeason(date: string | null): { year: number; month: number } | null {
  const m = date ? /^(\d{4})-(\d{2})/.exec(date) : null;
  return m ? { year: Number(m[1]), month: Number(m[2]) - 1 } : null;
}

/** Contagem por metal. */
export function trophyCounts(list: { place: TrophyPlace }[]) {
  return {
    1: 0,
    2: 0,
    3: 0,
    ...Object.fromEntries(([1, 2, 3] as const).map((p) => [p, list.filter((t) => t.place === p).length])),
  } as Record<TrophyPlace, number>;
}
