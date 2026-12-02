import { cronUnauthorized } from "@/lib/cron-auth";
import { isLoopbackForwardedFor } from "@/lib/loopback";
import { invalidateData } from "@/lib/shared-cache";

export const dynamic = "force-dynamic";

/**
 * Outro processo do site, nesta mesma máquina, apagou o cache de dados: apaga o daqui
 * também (src/lib/shared-cache.ts). Só aceita chamada direta da própria máquina (pelo
 * Caddy, de fora, o X-Forwarded-For traz o IP de quem acessou) e com o CRON_SECRET.
 * `?propagar=1` também avisa os outros processos (usado só para testar a VPS).
 */
export async function POST(request: Request) {
  if (!isLoopbackForwardedFor(request.headers.get("x-forwarded-for"))) {
    return Response.json({ ok: false }, { status: 404 });
  }
  const denied = cronUnauthorized(request);
  if (denied) return denied;
  invalidateData({ propagate: new URL(request.url).searchParams.get("propagar") === "1" });
  console.info(`[cache] apagado a pedido de outro processo (porta ${process.env.PORT ?? "?"})`);
  return Response.json({ ok: true });
}
