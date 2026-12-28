/**
 * Saúde vista de dentro da VPS: o login (Auth) e a API do banco respondem pelo endereço
 * público (NEXT_PUBLIC_SUPABASE_URL), como o navegador dos jogadores usa.
 *
 * Usada pelo monitoramento do GitHub para separar queda real de falha só na rede entre o
 * GitHub e a VPS (alertas falsos de 22, 26 e 27/12: o site respondia e, daqui, o banco
 * também). Só devolve códigos HTTP: nenhum dado do banco sai daqui.
 */
export const dynamic = "force-dynamic";

type Result = { auth: number; api: number; at: number };
let last: Result | null = null;

async function status(url: string, headers: Record<string, string>) {
  try {
    const res = await fetch(url, { headers, cache: "no-store", signal: AbortSignal.timeout(8000) });
    return res.status;
  } catch {
    return 0;
  }
}

export async function GET() {
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!base || !key) return Response.json({ ok: false, error: "sem configuração" }, { status: 503 });
  // Mesmo resultado por 15 s: chamadas repetidas não viram carga no banco.
  if (!last || Date.now() - last.at > 15_000) {
    const [auth, api] = await Promise.all([
      status(`${base}/auth/v1/health`, { apikey: key }),
      status(`${base}/rest/v1/feature_settings?select=feature_key&limit=1`, {
        apikey: key,
        Authorization: `Bearer ${key}`,
      }),
    ]);
    last = { auth, api, at: Date.now() };
  }
  const ok = last.auth === 200 && last.api === 200;
  return Response.json(
    { ok, auth: last.auth, api: last.api },
    { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
  );
}
