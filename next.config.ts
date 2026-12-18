import type { NextConfig } from "next";

/**
 * Cabeçalhos de segurança (docs/seguranca, P-04). A CSP libera só o que o site usa:
 * Supabase (API e tempo real), players da Twitch, do YouTube e do Allstar, imagens e áudio em https.
 * Scripts inline continuam liberados porque o Next.js os usa na hidratação.
 */
function securityHeaders() {
  const dev = process.env.NODE_ENV !== "production";
  const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const connect = ["'self'", supabase, supabase?.replace(/^http/, "ws")].filter(Boolean);
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https:",
    "font-src 'self' data:",
    `connect-src ${connect.join(" ")}`,
    "frame-src https://player.twitch.tv https://clips.twitch.tv https://allstar.gg https://*.allstar.gg https://www.youtube-nocookie.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
  return [
    { key: "Content-Security-Policy", value: csp },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
    // HSTS: depois da 1ª visita, o navegador só abre o site por https (1 ano; sem subdomínios).
    ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=31536000" }]),
  ];
}

/**
 * VPS pequena (1 GB, deploy/vps): a checagem de tipos da compilação não cabe na memória e
 * já roda no CI antes de o código entrar na branch; e um só processo gera as páginas.
 */
const lowMemory = process.env.MEUMIX_LOW_MEMORY === "1";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  typescript: { ignoreBuildErrors: lowMemory },
  experimental: {
    // Prints da GC são enviados um por vez, já reduzidos no navegador.
    serverActions: { bodySizeLimit: "4mb" },
    ...(lowMemory ? { cpus: 1 } : {}),
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders() },
      // Service worker do PWA: sempre a versão mais nova.
      {
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
    ];
  },
};

export default nextConfig;
