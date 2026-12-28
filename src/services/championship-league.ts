import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getSession } from "./auth";
import { getCurrentLeague, visibleLeagues } from "./league";

/**
 * Campeonato por liga (migração 0075): só os membros da liga do campeonato o veem e se
 * inscrevem. Sem a migração, ou campeonato sem liga: vale para todos, como antes.
 */

type Admin = NonNullable<ReturnType<typeof createSupabaseAdminClient>>;

/** Liga de cada campeonato; null = sem a coluna (migração 0075 não rodou). */
export async function championshipLeagues(ids: string[]): Promise<Map<string, string | null> | null> {
  const admin = createSupabaseAdminClient();
  if (!admin) return null;
  if (!ids.length) return new Map();
  const { data, error } = await admin.from("championships").select("id, league_id").in("id", ids);
  if (error) return null;
  return new Map((data ?? []).map((r) => [r.id as string, (r.league_id as string | null) ?? null]));
}

/** Só os campeonatos da liga escolhida no topo (e os sem liga). */
export async function filterByCurrentLeague<T extends { id: string }>(list: T[]): Promise<T[]> {
  const leagues = await championshipLeagues(list.map((c) => c.id));
  if (!leagues) return list;
  const current = await getCurrentLeague();
  if (!current) return list;
  return list.filter((c) => {
    const league = leagues.get(c.id) ?? null;
    return league === null || (!current.none && league === current.id);
  });
}

/** A pessoa logada pode ver o campeonato? (membro da liga dele; super admin: sempre). */
export async function canSeeChampionship(id: string): Promise<boolean> {
  const leagues = await championshipLeagues([id]);
  const league = leagues?.get(id) ?? null;
  if (!league) return true;
  return (await visibleLeagues()).some((l) => l.id === league);
}

/** Para se inscrever: membro ativo da liga do campeonato (super admin: sempre). */
export async function memberOfChampionshipLeague(admin: Admin, championshipId: string): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  if (session.isSuperAdmin) return true;
  const { data, error } = await admin.from("championships").select("league_id").eq("id", championshipId).maybeSingle();
  if (error || !data?.league_id) return true;
  const { data: member } = await admin
    .from("league_members")
    .select("active")
    .eq("league_id", data.league_id as string)
    .eq("user_id", session.id)
    .maybeSingle();
  return !!member && member.active !== false;
}

/** Liga do campeonato novo: a escolhida no topo (sem a coluna, ignora). */
export async function setChampionshipLeague(admin: Admin, slug: string) {
  const current = await getCurrentLeague();
  if (!current || current.none) return;
  await admin.from("championships").update({ league_id: current.id }).eq("slug", slug);
}
