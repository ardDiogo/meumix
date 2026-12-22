import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { supabaseServerConfig } from "./config";
import { REMEMBER_COOKIE, sessionCookieOptions } from "./cookies";
import { fetchWithTimeout } from "./timeout-fetch";

/**
 * Cliente Supabase para Server Components, Server Actions e Route Handlers.
 * Retorna `null` quando o Supabase não está configurado.
 */
export async function createSupabaseServerClient({ remember }: { remember?: boolean } = {}) {
  const config = supabaseServerConfig();
  if (!config) return null;
  const cookieStore = await cookies();
  const keep = remember ?? cookieStore.get(REMEMBER_COOKIE)?.value !== "0";

  return createServerClient(config.url, config.anonKey, {
    ...(config.cookieOptions && { cookieOptions: config.cookieOptions }),
    global: { fetch: fetchWithTimeout() },
    cookies: {
      getAll: () => cookieStore.getAll(),
      setAll(cookiesToSet) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, sessionCookieOptions(options, keep));
          }
        } catch {
          // Server Components não podem gravar cookies; o proxy renova a sessão.
        }
      },
    },
  });
}
