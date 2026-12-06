"use client";

import { CheckCircle2, Copy, History, LoaderCircle, TriangleAlert } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { applyGcProfileBackfill, type BackfillResult } from "@/app/(app)/admin/importar-gc/actions";
import { BACKFILL_MAX, profileBackfillBookmarklet } from "@/lib/gc-profile-backfill";
import { Button } from "../ui/button";

/**
 * "Completar perfis antigos" (só o super admin): o favorito que busca na GC o radar dos
 * mapas importados antes do perfil de jogo. Some quando não falta nenhum.
 */
export function GcProfileBackfillLink({ ids }: { ids: string[] }) {
  const link = useRef<HTMLAnchorElement>(null);
  // O React não aceita "javascript:" no href: o link do favorito vai direto no DOM.
  useEffect(() => {
    link.current?.setAttribute("href", profileBackfillBookmarklet(window.location.origin, ids));
  }, [ids]);
  const now = Math.min(ids.length, BACKFILL_MAX);
  const minutes = Math.max(1, Math.round((now * 1.3) / 60));
  return (
    <div>
      <p className="mb-2 text-sm text-muted">
        <b className="text-fg">{ids.length}</b>{" "}
        {ids.length === 1 ? "partida da GC importada" : "partidas da GC importadas"} antes do perfil de jogo ainda sem o
        radar. O botão busca na GC só o radar e o selo de cada jogador e acrescenta aos mapas guardados: placar, kills,
        ELO e PTS não mudam.
      </p>
      <ol className="mb-3 list-decimal space-y-0.5 pl-5 text-sm text-muted">
        <li>Arraste o botão abaixo para a barra de favoritos.</li>
        <li>Abra qualquer página da Gamers Club, logado, e clique no favorito uma vez.</li>
        <li>
          Deixe a aba aberta (cerca de {minutes} {minutes === 1 ? "minuto" : "minutos"}): no fim, ela volta ao MeuMix
          com o resumo.
        </li>
        {ids.length > BACKFILL_MAX && (
          <li>
            O botão leva {BACKFILL_MAX} por vez: volte aqui, arraste o botão novo (ele já vem com as que faltam) e
            repita.
          </li>
        )}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        {/* Arrastar para os favoritos; clicar aqui não faz nada. */}
        <a
          ref={link}
          onClick={(e) => {
            e.preventDefault();
            toast.info("Arraste este botão para a barra de favoritos e use-o numa página da GC.");
          }}
          className="inline-flex h-9 cursor-grab items-center gap-2 rounded-md bg-brand px-3 text-sm font-semibold text-black"
        >
          <History className="size-4" aria-hidden /> 🟧 Completar perfis ({now})
        </a>
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            navigator.clipboard
              .writeText(profileBackfillBookmarklet(window.location.origin, ids))
              .then(() => toast.success("Código copiado: crie um favorito e cole no endereço (URL)."))
              .catch(() => toast.error("Não foi possível copiar."))
          }
        >
          <Copy /> Copiar código
        </Button>
      </div>
      <p className="mt-2 text-xs text-subtle">
        Quando terminar, esta seção some sozinha e você pode apagar o favorito do navegador.
      </p>
    </div>
  );
}

/** Página de volta do favorito: lê o resultado do endereço (#...) e grava. */
export function GcProfileBackfillReceiver() {
  const [state, setState] = useState<"loading" | "empty" | BackfillResult>("loading");
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const hash = window.location.hash.slice(1);
    // Tira o resultado do endereço (não volta ao recarregar nem fica no histórico).
    history.replaceState(null, "", window.location.pathname);
    const run = async (): Promise<"empty" | BackfillResult> => {
      if (!hash) return "empty";
      let payload: string;
      try {
        payload = decodeURIComponent(hash);
      } catch {
        return { ok: false, message: "Os dados chegaram incompletos. Clique no botão de novo na GC." };
      }
      return applyGcProfileBackfill(payload).catch(() => ({
        ok: false,
        message: "Não foi possível gravar. Tente de novo.",
      }));
    };
    void run().then(setState);
  }, []);

  if (state === "loading")
    return (
      <p className="flex items-center gap-2 text-sm text-muted">
        <LoaderCircle className="size-4 animate-spin" aria-hidden /> Gravando os perfis...
      </p>
    );
  return (
    <div className="space-y-3">
      {state === "empty" ? (
        <p className="text-sm text-muted">
          Nada para gravar. Use o favorito “Completar perfis” numa página da GC: no fim, ele volta para cá.
        </p>
      ) : (
        <p className="flex items-start gap-2 text-sm">
          {state.ok ? (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-win" aria-hidden />
          ) : (
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-loss" aria-hidden />
          )}
          <span>{state.message}</span>
        </p>
      )}
      <Link href="/admin/importar-gc" className="text-sm font-semibold text-brand hover:underline">
        Voltar para Importar da GC
      </Link>
    </div>
  );
}
