/**
 * Endereço público do site para montar links e redirecionamentos. Atrás de um proxy
 * (Caddy na VPS, Vercel) o `request.url` do Next aponta para o servidor interno
 * (ex.: http://localhost:3000); o endereço real vem dos cabeçalhos do proxy.
 */
export function publicOrigin(request: Request): string {
  const h = request.headers;
  const host = (h.get("x-forwarded-host") ?? h.get("host"))?.split(",")[0]?.trim();
  if (!host) return new URL(request.url).origin;
  const local = /^(localhost|127\.|\[::1\])/.test(host);
  const proto = h.get("x-forwarded-proto")?.split(",")[0]?.trim() || (local ? "http" : "https");
  return `${proto}://${host}`;
}
