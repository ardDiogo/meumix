import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { supabaseServerConfig } from "@/lib/supabase/config";
import { REMEMBER_COOKIE, sessionCookieOptions } from "@/lib/supabase/cookies";
import { fetchWithTimeout } from "@/lib/supabase/timeout-fetch";

/** Renova a sessão do Supabase a cada requisição (tokens expiram). */
export async function proxy(request: NextRequest) {
  const config = supabaseServerConfig();
  if (!config) return NextResponse.next();

  const remember = request.cookies.get(REMEMBER_COOKIE)?.value !== "0";
  let response = NextResponse.next({ request });

  const supabase = createServerClient(config.url, config.anonKey, {
    ...(config.cookieOptions && { cookieOptions: config.cookieOptions }),
    global: { fetch: fetchWithTimeout() },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, sessionCookieOptions(options, remember));
        }
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  // Valida e renova o token antes da renderização.
  await supabase.auth.getClaims();
  return response;
}

// Imagens e arquivos estáticos de public/ não passam pelo proxy (não precisam da sessão).
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|manifest.webmanifest|sw.js|offline.html|pwa/|brand/|brands/|badges/|maps/).*)",
  ],
};
