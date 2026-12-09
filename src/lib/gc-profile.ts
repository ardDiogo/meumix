/**
 * Perfil de jogo da GC (o radar da página da partida). A própria GC calcula as notas de cada
 * jogador em cada mapa: 1,0 é a média e 0,4 é o mínimo (nada naquele quesito). Aqui só
 * guardamos, juntamos e lemos. Funções puras.
 *
 * Os 5 eixos de sempre (Opening, Trading, Closing, Sniping, Utility) são obrigatórios. Fragging
 * e Lurking entraram no radar da GC em dez/2026: são opcionais (mapas importados antes não os
 * têm) e só contam onde existem. Sem eles, tudo fica exatamente como era.
 */

/** Ordem do radar (a mesma da GC): Fragging no topo, no sentido horário. */
export const PROFILE_AXES = ["fragging", "opening", "trading", "closing", "lurking", "sniping", "utility"] as const;
export type ProfileAxis = (typeof PROFILE_AXES)[number];
/** Eixos que todo perfil tem. */
export const CORE_AXES = ["opening", "trading", "closing", "sniping", "utility"] as const;
export type CoreAxis = (typeof CORE_AXES)[number];
/** Eixos novos da GC: só nos mapas importados depois da mudança. */
export const EXTRA_AXES = ["fragging", "lurking"] as const;
export type ExtraAxis = (typeof EXTRA_AXES)[number];
export type GcProfile = Record<CoreAxis, number> & Partial<Record<ExtraAxis, number>>;

/** Eixos que este perfil tem, na ordem do radar. */
export const axesOf = (p: GcProfile): ProfileAxis[] => PROFILE_AXES.filter((ax) => p[ax] != null);
/** Eixos que todos os perfis têm (para comparar lado a lado). */
export const sharedAxes = (list: GcProfile[]): ProfileAxis[] =>
  PROFILE_AXES.filter((ax) => list.every((p) => p[ax] != null));
/** A média da GC (1,0 em todos os eixos): a linha tracejada dos radares. */
export const AVG_PROFILE: GcProfile = {
  fragging: 1,
  opening: 1,
  trading: 1,
  closing: 1,
  lurking: 1,
  sniping: 1,
  utility: 1,
};
/** Valor do eixo (0 se o perfil não o tem; use `axesOf` para saber). */
export const axisValue = (p: GcProfile, ax: ProfileAxis): number => p[ax] ?? 0;

export const AXIS_LABEL: Record<ProfileAxis, string> = {
  fragging: "Fragging",
  lurking: "Lurking",
  opening: "Opening",
  trading: "Trading",
  closing: "Closing",
  sniping: "Sniping",
  utility: "Utility",
};

/** O que cada eixo diz sobre o jogador. */
export const AXIS_HINT: Record<ProfileAxis, string> = {
  fragging: "Abates: mata muito",
  lurking: "Joga sozinho, pelas costas do adversário",
  opening: "Abre os rounds: duelos de entrada vencidos",
  trading: "Troca a morte do companheiro e é trocado",
  closing: "Fecha os rounds: clutches vencidos",
  sniping: "Jogo de AWP",
  utility: "Granadas: dano, cegos e flash assists",
};

/** Nome do estilo quando um eixo se destaca. */
export const STYLE_LABEL: Record<ProfileAxis, string> = {
  fragging: "Fragger",
  lurking: "Lurker",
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

const axisNumber = (v: unknown): number | null => {
  const n = Number(v);
  return v === null || v === undefined || v === "" || !Number.isFinite(n) || n < 0 || n > 10
    ? null
    : Math.round(n * 1000) / 1000;
};
/** Nomes que a GC usa para os eixos novos (o Lurking vem como `solo`). */
const EXTRA_KEYS: Record<ExtraAxis, string[]> = {
  fragging: ["fragging", "frag"],
  lurking: ["solo", "lurking", "lurk"],
};

/** Só Fragging e Lurking do `profile` da GC (os que vierem válidos). */
export function parseExtraAxes(raw: unknown): Partial<Record<ExtraAxis, number>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const o = raw as Record<string, unknown>;
  const out: Partial<Record<ExtraAxis, number>> = {};
  for (const ax of EXTRA_AXES) {
    const key = EXTRA_KEYS[ax].find((k) => axisNumber(o[k]) !== null);
    if (key) out[ax] = axisNumber(o[key])!;
  }
  return out;
}

/**
 * Lê o `profile` da GC; null se faltar um dos 5 eixos de sempre ou vier fora do esperado.
 * Fragging e Lurking entram só se vierem válidos.
 */
export function parseProfile(raw: unknown): GcProfile | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const out = {} as GcProfile;
  for (const ax of CORE_AXES) {
    const n = axisNumber(o[ax]);
    if (n === null) return null;
    out[ax] = n;
  }
  return { ...out, ...parseExtraAxes(o) };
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
  for (const ax of CORE_AXES)
    profile[ax] = Math.round((ok.reduce((s, p) => s + p.profile![ax] * p.rounds, 0) / rounds) * 1000) / 1000;
  // Eixos novos: média só dos mapas que os têm (pelos rounds deles).
  for (const ax of EXTRA_AXES) {
    const has = ok.filter((p) => p.profile![ax] != null);
    const r = has.reduce((s, p) => s + p.rounds, 0);
    if (r) profile[ax] = Math.round((has.reduce((s, p) => s + p.profile![ax]! * p.rounds, 0) / r) * 1000) / 1000;
  }
  return { profile, maps: ok.length, rounds };
}

/** Estilo: o eixo mais alto, se passar de STYLE_MIN; senão, "Equilibrado". */
export function profileStyle(p: GcProfile): { axis: ProfileAxis | null; label: string } {
  const best = profileLean(p);
  return p[best]! >= STYLE_MIN ? { axis: best, label: STYLE_LABEL[best] } : { axis: null, label: "Equilibrado" };
}

/**
 * Para onde o jogador puxa: o eixo mais alto, mesmo abaixo de STYLE_MIN. No empate, vale a
 * ordem de antes (Opening, Trading, Closing, Sniping, Utility) e depois Fragging e Lurking.
 */
export function profileLean(p: GcProfile): ProfileAxis {
  let best: ProfileAxis = CORE_AXES[0];
  for (const ax of [...CORE_AXES, ...EXTRA_AXES]) if (p[ax] != null && p[ax]! > p[best]!) best = ax;
  return best;
}

/** Média simples de vários perfis (ex.: os 5 de um time). Eixos novos: média de quem os tem. */
export function averageProfiles(list: GcProfile[]): GcProfile | null {
  if (!list.length) return null;
  const out = {} as GcProfile;
  for (const ax of CORE_AXES) out[ax] = list.reduce((s, p) => s + p[ax], 0) / list.length;
  for (const ax of EXTRA_AXES) {
    const has = list.filter((p) => p[ax] != null);
    if (has.length) out[ax] = has.reduce((s, p) => s + p[ax]!, 0) / has.length;
  }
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
  /** Desses mapas, quantos têm Fragging/Lurking (importados depois da mudança da GC). */
  extraMaps: number;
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
    extraMaps: chosen.filter((m) => m.rounds > 0 && EXTRA_AXES.some((ax) => m.profile?.[ax] != null)).length,
    mixes: perMix.length,
    archetypes: countArchetypes(chosen.map((m) => m.archetype)),
    recent: perMix.slice(0, recent).reverse(),
  };
}
