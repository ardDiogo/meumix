import "server-only";
import { leagueScope } from "./league";
import { BADGE_RULES, MANUAL_BADGE_PRIORITY, type BadgeRule } from "@/lib/badge-engine";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { allPages } from "./db-batch";

export type BadgeKind = "permanent" | "dynamic";

export interface Badge {
  id: string;
  name: string;
  description: string | null;
  /** Como conquistar. */
  unlock: string | null;
  /** Quando deixa de valer (dinâmicas). */
  deactivation: string | null;
  icon: string;
  color: string;
  kind: BadgeKind;
  /** Regra automática; `null` = concedida pelo admin. */
  autoRule: BadgeRule | null;
  params: Record<string, number>;
  enabled: boolean;
  /** Jogadores com a insígnia ativa agora. */
  holders: number;
  /** Conquistas registradas (ativas + históricas). */
  conquests: number;
}

export interface PlayerBadge {
  id: string;
  badgeId: string;
  userId: string;
  name: string;
  description: string | null;
  unlock: string | null;
  deactivation: string | null;
  icon: string;
  color: string;
  note: string | null;
  createdAt: string;
  kind: BadgeKind;
  auto: boolean;
  /** Motivo da conquista (automáticas). */
  reason: string | null;
  /** Fim da conquista; `null` = ativa. */
  deactivatedAt: string | null;
  endReason: string | null;
  /** Mapa, no Rei do Mapa. */
  scope: string;
  /** Ordem de destaque (PICK e listas curtas). */
  priority: number;
  /** Desativada à mão pelo admin (o recálculo não reativa). */
  locked: boolean;
  /** Regra automática (null = manual). */
  rule: BadgeRule | null;
}

export interface BadgeProgressView {
  userId: string;
  badgeId: string;
  current: number;
  target: number;
  /** O que falta (ex.: "3º no ranking · faltam 120 de ELO"). */
  detail: string | null;
}

type BadgeRow = Record<string, unknown>;

const kindOf = (b: BadgeRow): BadgeKind => (b.kind === "dynamic" ? "dynamic" : "permanent");
const ruleOf = (b: BadgeRow): BadgeRule | null =>
  typeof b.auto_rule === "string" && b.auto_rule in BADGE_RULES ? (b.auto_rule as BadgeRule) : null;
const enabledOf = (b: BadgeRow) => b.enabled !== false;

function paramsOf(b: BadgeRow) {
  const rule = ruleOf(b);
  const raw = (b.params ?? {}) as Record<string, unknown>;
  const out: Record<string, number> = { ...(rule ? BADGE_RULES[rule].defaults : {}) };
  for (const [k, v] of Object.entries(raw)) if (typeof v === "number") out[k] = v;
  return out;
}

/**
 * Conquista visível na liga atual: as automáticas são da liga em que saíram; as
 * manuais (sem liga) valem em todas. Na aba Geral e sem ligas, todas.
 */
async function inLeague() {
  const scope = await leagueScope();
  return (row: Record<string, unknown>) =>
    !scope || scope === "all" || row.league_id == null || row.league_id === scope.id;
}

/**
 * O mesmo filtro de liga, aplicado no banco (para não trazer as linhas de outras ligas).
 * Devolve o texto do `or` do PostgREST, ou null sem filtro.
 */
async function leagueOr() {
  const scope = await leagueScope();
  return scope && scope !== "all" ? `league_id.is.null,league_id.eq.${scope.id}` : null;
}

type Rows = Record<string, unknown>[];
/**
 * Lê todas as páginas (o Supabase corta em 1000 linhas sem avisar). Com o filtro de liga
 * no banco; se a coluna ainda não existir (migração antiga), tenta sem ele (o filtro do
 * JavaScript continua valendo).
 */
async function readAll(
  build: (
    withLeague: string | null,
  ) => (from: number, to: number) => PromiseLike<{ data: Rows | null; error: unknown }>,
) {
  const or = await leagueOr();
  try {
    return await allPages(build(or));
  } catch {
    if (!or) return null;
    try {
      return await allPages(build(null));
    } catch {
      return null;
    }
  }
}

/** Todas as insígnias, com quantos jogadores têm agora e quantas conquistas já houve (na liga atual). */
export async function listBadges(): Promise<Badge[] | null> {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const [{ data, error }, links] = await Promise.all([
    supabase.from("badges").select("*").order("created_at"),
    // Só as colunas da contagem, em páginas.
    readAll((or) => (from, to) => {
      let q = supabase.from("player_badges").select("id, badge_id, deactivated_at, league_id");
      if (or) q = q.or(or);
      return q.order("id").range(from, to);
    }),
  ]);
  if (error) return null;
  const active = new Map<string, number>();
  const total = new Map<string, number>();
  const visible = await inLeague();
  for (const l of (links ?? []).filter(visible)) {
    const id = l.badge_id as string;
    total.set(id, (total.get(id) ?? 0) + 1);
    if (!l.deactivated_at) active.set(id, (active.get(id) ?? 0) + 1);
  }
  return (data ?? []).map((b) => ({
    id: b.id as string,
    name: b.name as string,
    description: (b.description as string | null) ?? null,
    unlock: (b.unlock_rule as string | null | undefined) ?? null,
    deactivation: (b.deactivation_rule as string | null | undefined) ?? null,
    icon: b.icon as string,
    color: b.color as string,
    kind: kindOf(b),
    autoRule: ruleOf(b),
    params: paramsOf(b),
    enabled: enabledOf(b),
    holders: active.get(b.id as string) ?? 0,
    conquests: total.get(b.id as string) ?? 0,
  }));
}

/**
 * Conquistas (de todos ou dos jogadores informados), da mais recente para a mais
 * antiga. Por padrão só as ativas de insígnias habilitadas; `history` inclui as encerradas.
 */
export async function playerBadges(userIds?: string[], opts: { history?: boolean } = {}): Promise<PlayerBadge[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase || (userIds && !userIds.length)) return [];
  // Em páginas e, sem o histórico, só as ativas (antes vinham todas e o resto era descartado aqui).
  const data = await readAll((or) => (from, to) => {
    let q = supabase.from("player_badges").select("*, badges(*)");
    if (userIds) q = q.in("user_id", userIds);
    if (!opts.history) q = q.is("deactivated_at", null);
    if (or) q = q.or(or);
    return q.order("created_at", { ascending: false }).order("id").range(from, to);
  });
  if (!data) return [];
  const visible = await inLeague();
  return (data ?? [])
    .filter(visible)
    .map((r) => {
      const b = ((Array.isArray(r.badges) ? r.badges[0] : r.badges) ?? {}) as BadgeRow;
      const rule = ruleOf(b);
      return {
        id: r.id as string,
        badgeId: r.badge_id as string,
        userId: r.user_id as string,
        name: (b.name as string) ?? "Insígnia",
        description: (b.description as string | null) ?? null,
        unlock: (b.unlock_rule as string | null | undefined) ?? null,
        deactivation: (b.deactivation_rule as string | null | undefined) ?? null,
        icon: (b.icon as string) ?? "trophy",
        color: (b.color as string) ?? "#FF6A00",
        note: (r.note as string | null) ?? null,
        createdAt: r.created_at as string,
        kind: kindOf(b),
        auto: r.source === "auto",
        reason: (r.reason as string | null | undefined) ?? null,
        deactivatedAt: (r.deactivated_at as string | null | undefined) ?? null,
        endReason: (r.end_reason as string | null | undefined) ?? null,
        scope: (r.scope as string | undefined) ?? "",
        priority: rule ? BADGE_RULES[rule].priority : MANUAL_BADGE_PRIORITY,
        locked: r.locked === true,
        rule,
        enabled: enabledOf(b),
      };
    })
    .filter((x) => x.enabled && (opts.history || !x.deactivatedAt))
    .map((x) => {
      const { enabled, ...rest } = x;
      void enabled;
      return rest;
    });
}

/** Progresso atual das insígnias automáticas (ex.: 2/3 vitórias seguidas). */
export async function badgeProgress(userIds: string[]): Promise<BadgeProgressView[]> {
  const supabase = await createSupabaseServerClient();
  if (!supabase || !userIds.length) return [];
  const data = await readAll((or) => (from, to) => {
    let q = supabase.from("badge_progress").select("*").in("user_id", userIds);
    if (or) q = q.or(or);
    return q.order("user_id").order("badge_id").order("league_id").range(from, to);
  });
  if (!data) return [];
  const visible = await inLeague();
  // Na aba Geral (várias ligas), fica o progresso mais adiantado de cada insígnia.
  const best = new Map<string, Record<string, unknown>>();
  for (const p of (data ?? []).filter(visible)) {
    const key = `${p.user_id}|${p.badge_id}`;
    const ratio = (x: Record<string, unknown>) => Number(x.current) / Math.max(Number(x.target), 1);
    const prev = best.get(key);
    if (!prev || ratio(p) > ratio(prev)) best.set(key, p);
  }
  return [...best.values()].map((p) => ({
    userId: p.user_id as string,
    badgeId: p.badge_id as string,
    current: p.current as number,
    target: p.target as number,
    detail: (p.detail as string | null | undefined) ?? null,
  }));
}

/** Insígnias ativas mais relevantes primeiro (PICK e listas curtas). */
export function byPriority<T extends Pick<PlayerBadge, "priority" | "createdAt">>(list: T[]) {
  return [...list].sort((a, b) => b.priority - a.priority || b.createdAt.localeCompare(a.createdAt));
}
