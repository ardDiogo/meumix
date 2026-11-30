import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";

/**
 * Cliente de LEITURA do próximo mix. Normalmente é o do usuário (o banco só mostra as
 * ligas dele; P-07). Dentro de `withLinkedViewerReads`, usado só pelo /confirmar depois de
 * validar o link pessoal no servidor (jogador sem login), lê pelo servidor: a página já
 * limita a busca às ligas daquele jogador, o mesmo que ele veria logado.
 */
const linkedReads = new AsyncLocalStorage<true>();

export function withLinkedViewerReads<T>(fn: () => Promise<T>): Promise<T> {
  return linkedReads.run(true, fn);
}

export async function readClient() {
  return linkedReads.getStore() ? createSupabaseAdminClient() : createSupabaseServerClient();
}
