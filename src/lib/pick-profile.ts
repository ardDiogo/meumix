/**
 * Comparativo de perfil dos times no PICK (radar da GC de cada jogador na liga).
 * Só informação para os capitães: não muda ELO, chance de vitória nem a ordem. Funções puras.
 */
import { averageProfiles, MIN_PROFILE_MAPS, STYLE_MIN, type GcProfile } from "./gc-profile";

/** Perfil de um jogador no PICK: média dele na liga e quantos mapas da GC entraram. */
export interface PickProfile {
  profile: GcProfile;
  maps: number;
}

/** Só conta quem tem mapas suficientes para o radar dizer algo. */
export const usable = (p: PickProfile | null | undefined): GcProfile | null =>
  p && p.maps >= MIN_PROFILE_MAPS ? p.profile : null;

/** Ritmo: Opening contra a média de Trading e Utility (positivo = mais agressivo). */
export const paceOf = (p: GcProfile) => p.opening - (p.trading + p.utility) / 2;
/** Estrutura: média de Trading e Utility. */
const structureOf = (p: GcProfile) => (p.trading + p.utility) / 2;

/** Diferenças a partir das quais vale escrever a frase. */
export const PACE_DIFF = 0.06;
export const STRUCTURE_DIFF = 0.05;
export const CLOSING_DIFF = 0.1;

export interface TeamProfile {
  profile: GcProfile | null;
  /** Jogadores com perfil / jogadores no time. */
  withProfile: number;
  size: number;
  /** Jogadores do time com Sniping de AWPer. */
  awpers: string[];
}

export function teamProfile(ids: string[], profileOf: (id: string) => PickProfile | null | undefined): TeamProfile {
  const list = ids.map((id) => ({ id, p: usable(profileOf(id)) }));
  const ok = list.filter((x): x is { id: string; p: GcProfile } => !!x.p);
  return {
    profile: averageProfiles(ok.map((x) => x.p)),
    withProfile: ok.length,
    size: ids.length,
    awpers: ok.filter((x) => x.p.sniping >= STYLE_MIN).map((x) => x.id),
  };
}

export type CompareFact =
  | { kind: "pace"; side: "a" | "b" | null; a: number; b: number }
  | { kind: "structure"; side: "a" | "b" }
  | { kind: "closing"; side: "a" | "b"; a: number; b: number }
  | { kind: "awp"; side: "a" | "b" | "both" | null; a: string[]; b: string[] };

/** As frases do comparativo: ritmo, estrutura, quem fecha melhor e AWPer. */
export function compareTeams(a: TeamProfile, b: TeamProfile): CompareFact[] {
  if (!a.profile || !b.profile) return [];
  const pa = a.profile;
  const pb = b.profile;
  const out: CompareFact[] = [];
  const dp = paceOf(pa) - paceOf(pb);
  out.push({
    kind: "pace",
    side: Math.abs(dp) >= PACE_DIFF ? (dp > 0 ? "a" : "b") : null,
    a: pa.opening,
    b: pb.opening,
  });
  const ds = structureOf(pa) - structureOf(pb);
  if (Math.abs(ds) >= STRUCTURE_DIFF) out.push({ kind: "structure", side: ds > 0 ? "a" : "b" });
  const dc = pa.closing - pb.closing;
  if (Math.abs(dc) >= CLOSING_DIFF)
    out.push({ kind: "closing", side: dc > 0 ? "a" : "b", a: pa.closing, b: pb.closing });
  const awp = a.awpers.length && b.awpers.length ? "both" : a.awpers.length ? "a" : b.awpers.length ? "b" : null;
  out.push({ kind: "awp", side: awp, a: a.awpers, b: b.awpers });
  return out;
}
