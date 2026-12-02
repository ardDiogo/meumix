import "server-only";

/**
 * O Supabase devolve no máximo 1000 linhas por consulta (sem erro: o resto some).
 * Estas funções buscam em partes para nunca passar desse limite.
 */
export const PAGE = 1000;

type Result<T> = PromiseLike<{ data: T[] | null; error: unknown }>;

/** Filtro `in` em lotes (`size` ids por consulta, em paralelo). Com erro em algum lote, lança. */
export async function inChunks<T>(ids: string[], size: number, run: (chunk: string[]) => Result<T>): Promise<T[]> {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) chunks.push(ids.slice(i, i + size));
  const results = await Promise.all(chunks.map(run));
  const failed = results.find((r) => r.error);
  if (failed) throw new Error(`falha no banco: ${JSON.stringify(failed.error)}`);
  return results.flatMap((r) => r.data ?? []);
}

/**
 * Todas as páginas de uma consulta (`run(from, to)` deve aplicar `.range(from, to)` e uma
 * ordem estável). Lança se alguma página der erro.
 */
export async function allPages<T>(run: (from: number, to: number) => Result<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await run(from, from + PAGE - 1);
    if (error) throw new Error(`falha no banco: ${JSON.stringify(error)}`);
    out.push(...(data ?? []));
    if ((data ?? []).length < PAGE) return out;
  }
}
