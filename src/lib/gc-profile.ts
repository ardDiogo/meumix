/**
 * Perfil de jogo da GC (o radar Opening, Trading, Closing, Sniping e Utility da página
 * da partida). A própria GC calcula as notas de cada jogador em cada mapa: 1,0 é a média
 * e 0,4 é o mínimo (nada naquele quesito). Aqui só guardamos, juntamos e lemos. Funções puras.
 */

export const PROFILE_AXES = ["opening", "trading", "closing", "sniping", "utility"] as const;
export type ProfileAxis = (typeof PROFILE_AXES)[number];
export type GcProfile = Record<ProfileAxis, number>;

export const AXIS_LABEL: Record<ProfileAxis, string> = {
  opening: "Opening",
  trading: "Trading",
  closing: "Closing",
  sniping: "Sniping",
  utility: "Utility",
};

/** O que cada eixo diz sobre o jogador. */
export const AXIS_HINT: Record<ProfileAxis, string> = {
  opening: "Abre os rounds: duelos de entrada vencidos",
  trading: "Troca a morte do companheiro e é trocado",
  closing: "Fecha os rounds: clutches vencidos",
  sniping: "Jogo de AWP",
  utility: "Granadas: dano, cegos e flash assists",
};

/** Nome do estilo quando um eixo se destaca. */
export const STYLE_LABEL: Record<ProfileAxis, string> = {
  opening: "Entry",
  trading: "Trade",
  closing: "Clutcher",
  sniping: "AWPer",
  utility: "Suporte",
};

/** Eixo a partir do qual o jogador "tem" aquele estilo (15% acima da média da GC). */
export const STYLE_MIN = 1.15;
/** Mapas da GC com perfil para mostrar o radar no perfil do jogador. */
export const MIN_PROFILE_MAPS = 5;
/** Topo da escala dos gráficos (a GC passa de 1,5 só em casos raros). */
export const PROFILE_MAX = 1.6;

/** Selos de partida da GC (campo `archetype.key`). Os desconhecidos aparecem pela chave. */
export const ARCHETYPE_LABEL: Record<string, string> = {
  mvp: "MVP do jogo",
  ice_cold: "Sangue frio",
  avenger: "Vingador",
  flash_banger: "Flashbanger",
  x_ray: "Raio-X",
  quad_kill: "Quad kill",
  ace: "Ace",
};
export const archetypeLabel = (key: string) =>
  ARCHETYPE_LABEL[key] ?? key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

/** Lê o `profile` da GC; null se faltar algum eixo ou vier fora do esperado. */
export function parseProfile(raw: unknown): GcProfile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const out = {} as GcProfile;
  for (const ax of PROFILE_AXES) {
    const n = Number(o[ax]);
    if (o[ax] === null || o[ax] === undefined || o[ax] === "" || !Number.isFinite(n) || n < 0 || n > 10) return null;
    out[ax] = Math.round(n * 1000) / 1000;
  }
  return out;
}

/** Selo da partida (`archetype.key`), só letras minúsculas e "_". */
export function parseArchetype(raw: unknown): string | null {
  if (!raw || typeof raw !== "object") return null;
  const key = (raw as Record<string, unknown>).key;
  return typeof key === "string" && /^[a-z0-9_]{1,32}$/.test(key) ? key : null;
}

/** Junta vários mapas: média de cada eixo ponderada pelos rounds. Mapas sem perfil ficam de fora. */
export function mergeProfiles(parts: { profile?: GcProfile | null; rounds: number }[]): {
  profile: GcProfile | null;
  maps: number;
  rounds: number;
} {
  const ok = parts.filter((p) => p.profile && p.rounds > 0);
  const rounds = ok.reduce((s, p) => s + p.rounds, 0);
  if (!rounds) return { profile: null, maps: 0, rounds: 0 };
  const profile = {} as GcProfile;
  for (const ax of PROFILE_AXES)
    profile[ax] = Math.round((ok.reduce((s, p) => s + p.profile![ax] * p.rounds, 0) / rounds) * 1000) / 1000;
  return { profile, maps: ok.length, rounds };
}

/** Estilo: o eixo mais alto, se passar de STYLE_MIN; senão, "Equilibrado". */
export function profileStyle(p: GcProfile): { axis: ProfileAxis | null; label: string } {
  let best: ProfileAxis = PROFILE_AXES[0];
  for (const ax of PROFILE_AXES) if (p[ax] > p[best]) best = ax;
  return p[best] >= STYLE_MIN ? { axis: best, label: STYLE_LABEL[best] } : { axis: null, label: "Equilibrado" };
}

/** Para onde o jogador puxa: o eixo mais alto, mesmo abaixo de STYLE_MIN (no empate, o primeiro). */
export function profileLean(p: GcProfile): ProfileAxis {
  let best: ProfileAxis = PROFILE_AXES[0];
  for (const ax of PROFILE_AXES) if (p[ax] > p[best]) best = ax;
  return best;
}

/** Média simples de vários perfis (ex.: os 5 de um time). */
export function averageProfiles(list: GcProfile[]): GcProfile | null {
  if (!list.length) return null;
  const out = {} as GcProfile;
  for (const ax of PROFILE_AXES) out[ax] = list.reduce((s, p) => s + p[ax], 0) / list.length;
  return out;
}

/** Quantas vezes cada selo apareceu, do mais comum para o menos comum. */
export function countArchetypes(keys: (string | null | undefined)[]): { key: string; count: number }[] {
  const m = new Map<string, number>();
  for (const k of keys) if (k) m.set(k, (m.get(k) ?? 0) + 1);
  return [...m].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** Um mapa da GC de um jogador, só com o que o perfil usa. */
export interface ProfileMap {
  matchId: string;
  rounds: number;
  profile: GcProfile | null;
  archetype: string | null;
}

export interface PlayerProfileView {
  profile: GcProfile | null;
  /** Mapas e mixes que entraram no radar. */
  maps: number;
  mixes: number;
  archetypes: { key: string; count: number }[];
  /** Radar de cada um dos últimos mixes com perfil, do mais antigo para o mais novo. */
  recent: { matchId: string; profile: GcProfile }[];
}

/**
 * Perfil de jogo do jogador nos mixes escolhidos (`matchIds`, do mais novo para o mais
 * antigo): média pelos rounds de todos os mapas, selos e o radar dos últimos `recent` mixes.
 */
export function playerProfileView(maps: ProfileMap[], matchIds: string[], recent = 10): PlayerProfileView {
  const byMatch = new Map<string, ProfileMap[]>();
  for (const m of maps) byMatch.set(m.matchId, [...(byMatch.get(m.matchId) ?? []), m]);
  const chosen = matchIds.flatMap((id) => byMatch.get(id) ?? []);
  const merged = mergeProfiles(chosen);
  const perMix = matchIds.flatMap((id) => {
    const p = mergeProfiles(byMatch.get(id) ?? []).profile;
    return p ? [{ matchId: id, profile: p }] : [];
  });
  return {
    profile: merged.profile,
    maps: merged.maps,
    mixes: perMix.length,
    archetypes: countArchetypes(chosen.map((m) => m.archetype)),
    recent: perMix.slice(0, recent).reverse(),
  };
}
