import "server-only";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Titulares da liga e o atraso de inscrição de quem não é titular (0 = desligado).
 * Falha aberta: sem a migração 0054 ou com erro, ninguém tem atraso.
 */
export async function starterRule(leagueId: string | null): Promise<{ delayMinutes: number; starters: Set<string> }> {
  const off = { delayMinutes: 0, starters: new Set<string>() };
  const admin = createSupabaseAdminClient();
  if (!admin || !leagueId) return off;
  const [{ data: league, error }, { data: members }] = await Promise.all([
    // Só a coluna usada (a linha da liga tem a foto, pesada).
    admin.from("communities").select("non_starter_delay_minutes").eq("id", leagueId).maybeSingle(),
    admin.from("league_members").select("*").eq("league_id", leagueId),
  ]);
  if (error || !league) return off;
  const delayMinutes = Number(league.non_starter_delay_minutes ?? 0) || 0;
  const starters = new Set(
    (members ?? []).filter((m) => m.starter === true && m.active !== false).map((m) => m.user_id as string),
  );
  return { delayMinutes, starters };
}

/**
 * Atraso (em segundos) da inscrição de um jogador por não ser titular. Mesma regra de
 * `starterRule`, lendo só o necessário: o atraso da liga e, se houver atraso, só a linha do
 * jogador (antes vinha a liga inteira e todos os membros, a cada abertura do painel).
 */
export async function starterDelaySeconds(leagueId: string | null, userId: string | null): Promise<number> {
  const admin = createSupabaseAdminClient();
  if (!userId || !admin || !leagueId) return 0;
  // Falha aberta, como em starterRule: sem a coluna (migração 0054) ou com erro, sem atraso.
  const { data: league, error } = await admin
    .from("communities")
    .select("non_starter_delay_minutes")
    .eq("id", leagueId)
    .maybeSingle();
  if (error || !league) return 0;
  const delayMinutes = Number(league.non_starter_delay_minutes ?? 0) || 0;
  if (delayMinutes <= 0) return 0;
  const { data: member } = await admin
    .from("league_members")
    .select("starter, active")
    .eq("league_id", leagueId)
    .eq("user_id", userId)
    .maybeSingle();
  const isStarter = member?.starter === true && member.active !== false;
  return isStarter ? 0 : delayMinutes * 60;
}
