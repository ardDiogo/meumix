import { createSupabaseAdminClient } from "@/lib/supabase/admin";

/**
 * Foto (capa) da liga, guardada no banco em base64 (PNG). O `?v=` na URL muda quando ela
 * é trocada, por isso o cache pode ser longo. Só a imagem: nenhum dado da liga sai daqui.
 */
export async function GET(_req: Request, ctx: RouteContext<"/api/ligas/[id]/foto">) {
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response(null, { status: 404 });
  const admin = createSupabaseAdminClient();
  if (!admin) return new Response(null, { status: 404 });
  const { data } = await admin.from("communities").select("logo").eq("id", id).maybeSingle();
  if (!data?.logo) return new Response(null, { status: 404 });
  return new Response(Buffer.from(data.logo as string, "base64"), {
    headers: {
      "content-type": "image/png",
      "cache-control": "public, max-age=31536000, immutable",
    },
  });
}
