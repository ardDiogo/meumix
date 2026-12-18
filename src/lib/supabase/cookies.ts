import type { CookieOptions } from "@supabase/ssr";

/**
 * Cookie que indica "não lembrar de mim". Quando presente, os cookies de
 * sessão do Supabase são gravados sem validade (expiram ao fechar o navegador).
 */
export const REMEMBER_COOKIE = "mm-remember";

/** Em produção (só https), os cookies de sessão só viajam por conexão segura. */
const secure = process.env.NODE_ENV === "production";

export function sessionCookieOptions(options: CookieOptions, remember: boolean): CookieOptions {
  const base = secure ? { ...options, secure: true } : options;
  if (remember) return base;
  // Mantém remoções (maxAge 0) e transforma o resto em cookie de sessão.
  if (options.maxAge === 0) return base;
  return { ...base, maxAge: undefined, expires: undefined };
}
