/** Configuração pública do Supabase. `null` enquanto as variáveis não forem definidas. */
export function supabaseConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Chave nova (sb_publishable_...) ou a antiga "anon key".
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return url && anonKey ? { url, anonKey } : null;
}

export const isAuthConfigured = () => supabaseConfig() !== null;

/**
 * Configuração para o SERVIDOR do site. Com SUPABASE_INTERNAL_URL (ex.: http://127.0.0.1:8000,
 * quando o Supabase roda na mesma máquina), o servidor fala com ele pelo caminho interno, sem
 * passar pelo Caddy/HTTPS. O navegador continua usando o endereço público.
 *
 * `cookieOptions` mantém o nome do cookie de login igual ao do endereço público
 * (sb-<primeira parte do host>-auth-token): sem isso a biblioteca derivaria o nome do endereço
 * interno e ninguém seria reconhecido como logado. Sem a variável, nada muda.
 */
export function supabaseServerConfig() {
  const config = supabaseConfig();
  if (!config) return null;
  const internal = process.env.SUPABASE_INTERNAL_URL?.trim().replace(/\/+$/, "");
  if (!internal) return { ...config, cookieOptions: undefined };
  const name = `sb-${new URL(config.url).hostname.split(".")[0]}-auth-token`;
  return { url: internal, anonKey: config.anonKey, cookieOptions: { name } };
}
