import "server-only";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cachedMusicUrl } from "./cached-reads";

/** Lê uma configuração geral (`app_settings`). Falha aberta: devolve null. */
export async function getAppSetting(key: string): Promise<string | null> {
  // A música é lida em toda página: vem do cache compartilhado (o admin apaga ao salvar).
  if (key === "music_url") {
    const cached = await cachedMusicUrl();
    if (cached) return cached.value;
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) return null;
  const { data, error } = await supabase.from("app_settings").select("value").eq("key", key).maybeSingle();
  if (error) return null;
  return (data?.value as string | null) ?? null;
}
