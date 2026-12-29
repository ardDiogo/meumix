import { renderRecapCard } from "@/components/recap/recap-card-image";
import { publicOrigin } from "@/lib/public-origin";
import { getRecapView, recapAccess } from "@/services/recap";

/** Imagem do Recap de quem está logado, na liga atual (para compartilhar). */
export async function GET(request: Request) {
  const denied = () => new Response("Recap não encontrado.", { status: 404, headers: { "cache-control": "no-store" } });
  const access = await recapAccess();
  if (!access.allowed || !access.session) return denied();
  const view = await getRecapView();
  if (!view.me) return denied();
  // As imagens vêm do próprio servidor (sem passar pela CDN); o endereço mostrado é o público.
  return renderRecapCard(view, new URL(request.url).origin, new URL(publicOrigin(request)).host);
}
