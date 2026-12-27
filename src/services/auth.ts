import "server-only";
import { cache } from "react";
import {
  canManageAdmins,
  canManageMixes,
  isSuperAdminEmail,
  type PlatformRole,
  type SessionUser,
} from "@/lib/auth/permissions";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cookies } from "next/headers";
import { LEAGUE_COOKIE, pickLeagueSlug } from "@/lib/league";
import { leagueIdsWithMixToday } from "./league-today";
import { cachedMemberships, cachedSessionProfile } from "./cached-reads";
import { ensureProfile } from "./profile-ensure";
import type { CommunityRole } from "@/types/domain";

/**
 * Sessão do usuário atual (Supabase Auth). Deduplicada por requisição.
 *
 * Sem Supabase configurado, apenas em desenvolvimento local é possível
 * simular uma sessão com `MEUMIX_DEV_SESSION_EMAIL`.
 */
export const getSession = cache(async (): Promise<SessionUser | null> => {
  const supabase = await createSupabaseServerClient();
  if (!supabase) return devSession();

  // Valida o token sem ir ao Supabase a cada página quando o projeto usa chaves assimétricas
  // (a assinatura é conferida aqui); com a chave antiga (HS256), o próprio getClaims confere
  // no Supabase, como o getUser fazia. Incidente de 21/12: menos idas ao banco por página.
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  const userId = claims.sub;
  const email = (claims.email as string | undefined) ?? "";
  const metadata = (claims.user_metadata ?? {}) as { display_name?: string };
  const userMetadata = (claims.user_metadata ?? {}) as Record<string, unknown>;

  // Perfil e papel na liga ao mesmo tempo (cada consulta ao banco custa uma ida e volta).
  const [profile, communityRole, isSuperAdmin] = await Promise.all([
    sessionProfile(supabase, userId),
    leagueRole(supabase, userId),
    superAdminCheck(supabase, email),
  ]);

  // Logado sem perfil (regra do cadastro faltando no banco): cria agora, sem liga.
  if (!profile) await ensureProfile({ id: userId, email, user_metadata: userMetadata });

  return {
    id: userId,
    email,
    displayName: profile?.display_name ?? metadata.display_name ?? email.split("@")[0]!,
    role: profile?.role === "admin" ? "admin" : "user",
    isSuperAdmin,
    communityRole,
  };
});

type ServerClient = NonNullable<Awaited<ReturnType<typeof createSupabaseServerClient>>>;

/** Nome e papel na plataforma (cache compartilhado; sem ele, a leitura de antes). */
async function sessionProfile(supabase: ServerClient, userId: string) {
  const cached = await cachedSessionProfile(userId);
  if (cached) return cached.row;
  const { data } = await supabase.from("profiles").select("display_name, role").eq("id", userId).maybeSingle();
  return data;
}

/**
 * Super admin exige e-mail confirmado, que não vem no token: só quem tem um e-mail da
 * lista de super admins paga a consulta ao Supabase para conferir (os outros, nenhuma).
 */
async function superAdminCheck(supabase: ServerClient, email: string): Promise<boolean> {
  if (!isSuperAdminEmail(email, true)) return false;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return false;
  return isSuperAdminEmail(data.user.email ?? "", !!data.user.email_confirmed_at);
}

/**
 * Papel na liga atual (a do seletor do topo; sem escolha válida, a primeira liga em
 * que a pessoa joga, como em `getCurrentLeague`). Admin da liga gerencia os mixes dela.
 * Sem as migrações das ligas: nenhum.
 */
async function leagueRole(supabase: ServerClient, userId: string): Promise<CommunityRole | null> {
  // As ligas da pessoa (cache compartilhado) e as com mix hoje (deduplicada na requisição).
  const [cached, today] = await Promise.all([cachedMemberships(userId), leagueIdsWithMixToday()]);
  if (cached) {
    if (!cached.length) return null;
    const rows = cached
      .map((r) => ({ id: r.league_id, role: r.role, slug: r.slug, order: r.sort_order ?? 0, weekday: r.weekday }))
      .sort((a, b) => a.order - b.order);
    return pickRole(rows, today);
  }
  const { data, error } = await supabase
    .from("league_members")
    .select("league_id, role, active, communities(slug, sort_order, weekday)")
    .eq("user_id", userId)
    .eq("active", true);
  if (error || !data?.length) return null;
  const rows = data
    .map((r) => {
      const c = (Array.isArray(r.communities) ? r.communities[0] : r.communities) as
        { slug: string; sort_order: number | null; weekday: number | null } | null | undefined;
      return {
        id: r.league_id as string,
        role: r.role as string,
        slug: c?.slug ?? "",
        order: c?.sort_order ?? 0,
        weekday: c?.weekday ?? null,
      };
    })
    .sort((a, b) => a.order - b.order);
  return pickRole(rows, today);
}

interface RoleRow {
  id: string;
  role: string;
  slug: string;
  order: number;
  weekday: number | null;
}

async function pickRole(rows: RoleRow[], today: Set<string>): Promise<CommunityRole> {
  // A mesma escolha de getCurrentLeague (escolhida hoje, liga do dia, última escolhida;
  // inclui a liga com mix hoje pela agenda).
  const slug = pickLeagueSlug(
    (await cookies()).get(LEAGUE_COOKIE)?.value,
    rows,
    new Set(rows.map((r) => r.slug)),
    new Date(),
    new Set(rows.filter((r) => today.has(r.id)).map((r) => r.slug)),
  );
  const row = rows.find((r) => r.slug === slug) ?? rows[0]!;
  return row.role === "admin" ? "admin" : "player";
}

function devSession(): SessionUser | null {
  const email = process.env.MEUMIX_DEV_SESSION_EMAIL;
  if (process.env.NODE_ENV === "production" || !email) return null;
  return {
    id: "dev-user",
    email,
    displayName: email.split("@")[0]!,
    role: "user" satisfies PlatformRole,
    isSuperAdmin: isSuperAdminEmail(email, true),
    communityRole: null,
  };
}

export async function getPermissions() {
  const session = await getSession();
  return { session, canManageMixes: canManageMixes(session), canManageAdmins: canManageAdmins(session) };
}
