import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { invalidateData } from "@/lib/shared-cache";

/**
 * Perfil de quem tem login (incidente de 26/12: na mudança do banco para a VPS, a regra
 * `on_auth_user_created`, que cria o perfil no cadastro, ficou para trás; quem se
 * cadastrou entrava no site mas, sem perfil, não aparecia na lista nem entrava em liga).
 *
 * Rede de segurança no site, além da regra do banco: o perfil é criado aqui com os mesmos
 * valores da regra (nick, nível da GC, ELO e nível iniciais pelas funções do próprio banco),
 * sem nenhuma liga: um admin inclui a pessoa ou ela entra pelo código de convite.
 */
export interface AuthUserLike {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** Cria o perfil se faltar. Devolve true se criou. Nunca lança erro. */
export async function ensureProfile(user: AuthUserLike, client?: Admin): Promise<boolean> {
  try {
    const admin = client ?? createSupabaseAdminClient();
    if (!admin || !user.id) return false;
    const { data: existing, error } = await admin.from("profiles").select("id").eq("id", user.id).maybeSingle();
    if (error || existing) return false;
    const created = await insertProfile(admin, user);
    if (created) {
      console.warn("[perfil] criado pelo site (a regra on_auth_user_created do banco não criou):", user.id);
      invalidateData();
    }
    return created;
  } catch (e) {
    console.error("[perfil] falha ao criar:", e instanceof Error ? e.message : e);
    return false;
  }
}

async function insertProfile(admin: Admin, user: AuthUserLike) {
  const meta = user.user_metadata ?? {};
  const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
  const gcRaw = Number(meta.gc_level);
  const gc = Number.isInteger(gcRaw) && gcRaw >= 0 && gcRaw <= 20 ? gcRaw : null;
  // As mesmas funções do banco que a regra do cadastro usa (ELO e nível iniciais).
  const { data: elo, error: eloError } = await admin.rpc("initial_elo_from_gc", { p_gc: gc });
  if (eloError || typeof elo !== "number") return false;
  const { data: level, error: levelError } = await admin.rpc("level_for_elo", { p_elo: elo });
  if (levelError || typeof level !== "number") return false;
  const { error } = await admin.from("profiles").upsert(
    {
      id: user.id,
      display_name: text(meta.display_name) ?? (user.email ?? "").split("@")[0] ?? "Jogador",
      full_name: text(meta.full_name),
      gc_level: gc,
      elo,
      level,
    },
    { onConflict: "id", ignoreDuplicates: true },
  );
  return !error;
}

/**
 * Confere todos os logins e cria os perfis que faltam (rotina a cada 5 min). Devolve
 * quantos criou: mais que 0 indica que a regra do banco não está funcionando.
 */
export async function ensureMissingProfiles(): Promise<number> {
  const admin = createSupabaseAdminClient();
  if (!admin) return 0;
  try {
    const ids = new Set<string>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await admin
        .from("profiles")
        .select("id")
        .range(from, from + 999);
      if (error) return 0;
      for (const r of data ?? []) ids.add(r.id as string);
      if (!data || data.length < 1000) break;
    }
    let created = 0;
    for (let page = 1; page <= 50; page++) {
      const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) break;
      for (const u of data.users) {
        if (!ids.has(u.id) && (await ensureProfile(u, admin))) created++;
      }
      if (data.users.length < 1000) break;
    }
    if (created)
      console.warn(`[perfil] ${created} perfil(is) criado(s) pela rotina: confira a regra on_auth_user_created.`);
    return created;
  } catch (e) {
    console.error("[perfil] rotina:", e instanceof Error ? e.message : e);
    return 0;
  }
}
