"use client";

import { CheckCircle2, Copy, ExternalLink, Footprints, Loader2, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { applyGcDetail } from "@/app/(app)/admin/detalhes-gc/actions";
import { BACKFILL_BATCH, gcBackfillBookmarklet, gcBackfillUrl } from "@/lib/gc-backfill";
import { Button } from "../ui/button";

type Received = { raw: unknown; matches: number; failed: number };

/**
 * 1) arrastar o botão para os favoritos (uma vez); 2) abrir a GC pelo link do lote;
 * 3) clicar no favorito lá; 4) nesta aba, que abre com os dados, gravar. Repete até zerar.
 */
export function GcBackfill({ pending, maps }: { pending: string[]; maps: number }) {
  const router = useRouter();
  const link = useRef<HTMLAnchorElement>(null);
  const [received, setReceived] = useState<Received | null>(null);
  const [bad, setBad] = useState(false);
  const [saving, start] = useTransition();
  const batch = pending.slice(0, BACKFILL_BATCH);

  // O React não aceita "javascript:" no href: o link do favorito vai direto no DOM.
  useEffect(() => {
    link.current?.setAttribute("href", gcBackfillBookmarklet(window.location.origin));
    const hash = window.location.hash.slice(1);
    if (!hash) return;
    history.replaceState(null, "", window.location.pathname);
    let got: Received | null = null;
    try {
      const raw = JSON.parse(decodeURIComponent(hash)) as { maps?: Record<string, unknown>; falhou?: number };
      got = { raw, matches: Object.keys(raw.maps ?? {}).length, failed: Number(raw.falhou) || 0 };
    } catch {}
    // Leitura única do endereço ao abrir a aba.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setReceived(got);
    setBad(!got);
  }, []);

  function save() {
    if (!received) return;
    start(async () => {
      const r = await applyGcDetail(received.raw);
      if (!r.ok) {
        toast.error(r.message, { duration: 30000 });
        return;
      }
      toast.success(`${r.maps} mapa(s) completados em ${r.matches} mix(es). ${r.note}`, { duration: 30000 });
      setReceived(null);
      router.refresh();
    });
  }

  return (
    <div className="space-y-5 text-sm">
      {bad && (
        <p className="flex items-center gap-2 rounded-md border border-loss/40 bg-loss/10 px-3 py-2 text-loss">
          <TriangleAlert className="size-4 shrink-0" /> Os dados recebidos vieram incompletos. Clique no botão na GC de
          novo.
        </p>
      )}

      {received && (
        <div className="space-y-3 rounded-md border border-brand/40 bg-brand/10 px-3 py-3">
          <p>
            Recebidas <b>{received.matches}</b> partida(s) da GC
            {received.failed ? `; ${received.failed} não abriram (ficam para o próximo lote)` : ""}.
          </p>
          <Button onClick={save} disabled={saving}>
            {saving ? <Loader2 className="animate-spin" /> : <CheckCircle2 />} Gravar Lurking e acertos
          </Button>
        </div>
      )}

      {pending.length === 0 ? (
        <p className="flex items-center gap-2 text-win">
          <CheckCircle2 className="size-4" /> Tudo completo: nenhum mapa sem Lurking e acertos. Pode avisar para remover
          esta ferramenta.
        </p>
      ) : (
        <>
          <p>
            Faltam <b>{maps}</b> mapa(s) em <b>{pending.length}</b> partida(s) da GC. Cada lote leva até{" "}
            {BACKFILL_BATCH}.
          </p>
          <ol className="list-decimal space-y-4 pl-5">
            <li className="space-y-2">
              <p>Arraste o botão para a barra de favoritos (só na primeira vez):</p>
              <div className="flex flex-wrap items-center gap-2">
                <a
                  ref={link}
                  onClick={(e) => {
                    e.preventDefault();
                    toast.info("Arraste este botão para a barra de favoritos e use-o na aba da GC.");
                  }}
                  className="inline-flex h-9 cursor-grab items-center gap-2 rounded-md bg-brand px-3 text-sm font-semibold whitespace-nowrap text-black"
                >
                  <Footprints className="size-4" aria-hidden /> 🟧 Detalhes GC → MeuMix
                </a>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(gcBackfillBookmarklet(window.location.origin))
                      .then(() => toast.success("Código copiado: crie um favorito e cole no endereço (URL)."))
                      .catch(() => toast.error("Não foi possível copiar."))
                  }
                >
                  <Copy /> Copiar código
                </Button>
              </div>
            </li>
            <li className="space-y-2">
              <p>Abra a GC com o lote (logado na sua conta):</p>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" asChild>
                  <a href={gcBackfillUrl(batch)} target="_blank" rel="noopener noreferrer">
                    <ExternalLink /> Abrir a GC com {batch.length} partida(s)
                  </a>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    navigator.clipboard
                      .writeText(batch.join(","))
                      .then(() => toast.success("Lista copiada: cole quando o botão perguntar."))
                      .catch(() => toast.error("Não foi possível copiar."))
                  }
                >
                  <Copy /> Copiar lista
                </Button>
              </div>
            </li>
            <li>
              Na aba da GC, clique no favorito. Ele lê as partidas (o título da aba mostra o progresso) e abre o MeuMix
              com os dados. Lá, clique em <b>Gravar</b>. Repita até zerar.
            </li>
          </ol>
        </>
      )}
    </div>
  );
}
