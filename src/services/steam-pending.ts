import "server-only";
import { invalidateData } from "@/lib/shared-cache";
import { fetchSteamProfile, parseSteamInput, SteamTemporaryError, type SteamInput } from "@/lib/integrations/steam";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Vínculos da Steam que ficaram para depois (salvos enquanto a Steam limitava as
 * consultas): a foto e, quando o link era um apelido (…/id/nick), também o SteamID64.
 * Roda no cron de avisos, poucos perfis por vez, para não esbarrar no limite.
 */
export async function syncPendingSteamAvatars(limit = 3) {
  const admin = createSupabaseAdminClient();
  if (!admin) return 0;
  const { data, error } = await admin
    .from("profiles")
    .select("id, steam_id, steam_url")
    .or("steam_id.not.is.null,steam_url.not.is.null")
    .is("steam_synced_at", null)
    .limit(limit);
  if (error) return 0;
  let done = 0;
  for (const p of data ?? []) {
    const synced = new Date().toISOString();
    const input: SteamInput | null = p.steam_id
      ? { kind: "id64", value: p.steam_id as string }
      : parseSteamInput((p.steam_url as string | null) ?? "");
    if (!input) {
      await admin.from("profiles").update({ steam_synced_at: synced }).eq("id", p.id);
      continue;
    }
    try {
      const profile = await fetchSteamProfile(input);
      const { error: updateError } = await admin
        .from("profiles")
        .update({
          steam_id: profile.steamId,
          steam_url: profile.profileUrl,
          avatar_url: profile.avatarUrl,
          steam_synced_at: synced,
        })
        .eq("id", p.id);
      // Esse SteamID já é de outro jogador: mantém o link como está e não insiste.
      if (updateError) await admin.from("profiles").update({ steam_synced_at: synced }).eq("id", p.id);
      else done++;
    } catch (e) {
      // Ainda limitando: tenta no próximo cron. Outro erro (perfil some): marca para não insistir.
      if (e instanceof SteamTemporaryError) break;
      await admin.from("profiles").update({ steam_synced_at: synced }).eq("id", p.id);
    }
  }
  // Foto nova: as listas e rankings mostram já na próxima página.
  if (done) invalidateData();
  return done;
}
