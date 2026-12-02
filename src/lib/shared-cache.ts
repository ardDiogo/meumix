import "server-only";
import { revalidatePath as nextRevalidatePath, revalidateTag, unstable_cache } from "next/cache";

/**
 * Cache entre requisições (docs/desempenho): dados que mudam pouco (histórico de mixes,
 * ELO da liga, perfis, ligas, níveis) são lidos do banco uma vez e reaproveitados por
 * todas as pessoas até alguém gravar algo (as ações chamam `revalidatePath` daqui, que
 * apaga o cache na hora) ou até o tempo máximo de cada leitura (rede de segurança para
 * gravações feitas fora do site, ex.: SQL no painel do Supabase).
 *
 * O mix ao vivo (inscrições, votos, PICK, bolão) NÃO passa por aqui.
 *
 * Só guarda valores em JSON puro (linhas do banco): quem usa monta os objetos depois.
 * Desligar sem novo deploy: MEUMIX_SHARED_CACHE=0 (as leituras voltam ao caminho antigo).
 */
export const DATA_TAGS = {
  history: "dados:historico",
  members: "dados:membros",
  profiles: "dados:perfis",
  leagues: "dados:ligas",
  levels: "dados:niveis",
} as const;
export type DataTag = (typeof DATA_TAGS)[keyof typeof DATA_TAGS];

/** Leitura que não pode usar o cache agora (ex.: sem a chave do servidor, como na compilação). */
export class CacheUnavailable extends Error {}

/** Ligado só dentro do Next (fora dele, ex.: testes com tsx, não há onde guardar). */
export function sharedCacheEnabled() {
  return !!process.env.NEXT_RUNTIME && process.env.MEUMIX_SHARED_CACHE !== "0";
}

/**
 * Envolve uma leitura. Devolve `null` quando o cache está desligado ou a leitura falhou:
 * quem chama usa o caminho de antes (com o cliente do usuário). Erros não ficam guardados.
 */
export function sharedCache<A extends string[], R>(
  name: string,
  read: (...args: A) => Promise<R>,
  { ttl, tags }: { ttl: number; tags: DataTag[] },
): (...args: A) => Promise<R | null> {
  const cached = unstable_cache(read, [`v1:${name}`], { revalidate: ttl, tags });
  return async (...args) => {
    if (!sharedCacheEnabled()) return null;
    try {
      return await cached(...args);
    } catch (error) {
      if (error instanceof CacheUnavailable) return null;
      console.warn(`[cache] ${name}: leitura direta (${error instanceof Error ? error.message : String(error)})`);
      return null;
    }
  };
}

/** Apaga na hora tudo o que está no cache (a próxima leitura vai ao banco). */
export function invalidateData() {
  for (const tag of Object.values(DATA_TAGS)) {
    try {
      revalidateTag(tag, { expire: 0 });
    } catch {
      // Fora de uma ação ou rota do Next (ex.: testes): não há cache para apagar.
    }
  }
}

/**
 * O `revalidatePath` do Next, que também apaga o cache de dados. As ações que gravam
 * histórico, ELO, perfis, ligas ou níveis importam este no lugar do original.
 */
export function revalidatePath(...args: Parameters<typeof nextRevalidatePath>) {
  invalidateData();
  return nextRevalidatePath(...args);
}
