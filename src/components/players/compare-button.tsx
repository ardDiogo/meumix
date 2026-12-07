"use client";

import { Loader2, Search, UsersRound, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/utils";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogTrigger } from "../ui/dialog";

export interface CompareOption {
  id: string;
  nickname: string;
  avatarUrl?: string | null;
  elo: number;
  /** Posição no ranking da liga atual (a lista já vem ordenada pelo ELO). */
  position: number;
}

const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** Quantos jogadores a busca sugere antes de digitar (os mais perto no ranking). */
const NEAR = 6;

/**
 * Atalho "Comparar" no topo do perfil: abre uma busca de jogadores e, ao escolher,
 * leva até a seção da comparação (#comparar). Com alguém escolhido, vira
 * "Comparando com X" (clicar troca o jogador; o X tira a comparação).
 */
export function CompareButton({
  playerName,
  playerId,
  options,
  current,
}: {
  playerName: string;
  playerId: string;
  options: CompareOption[];
  current: { id: string; nickname: string } | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pending, start] = useTransition();
  const scrollTo = useRef<string | null>(null);

  // Depois de trocar o jogador, desce até a comparação (quando ela já mostra o escolhido).
  useEffect(() => {
    if (!current || scrollTo.current !== current.id) return;
    scrollTo.current = null;
    document.getElementById("comparar")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [current]);

  const list = useMemo(() => {
    const q = normalize(query.trim());
    const others = options.filter((o) => o.id !== playerId);
    if (q) return others.filter((o) => normalize(o.nickname).includes(q)).slice(0, 30);
    const me = options.findIndex((o) => o.id === playerId);
    if (me < 0) return others.slice(0, NEAR);
    // Os vizinhos no ranking, do mais perto para o mais longe.
    return others
      .map((o) => ({ o, d: Math.abs(options.indexOf(o) - me) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, NEAR)
      .map((x) => x.o)
      .sort((a, b) => a.position - b.position);
  }, [options, playerId, query]);

  const pick = (id: string) => {
    setOpen(false);
    setQuery("");
    scrollTo.current = id;
    start(() => router.replace(`${pathname}?comparar=${id}`, { scroll: false }));
  };

  return (
    <span className="inline-flex items-center">
      <Dialog
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          if (!o) setQuery("");
        }}
      >
        <DialogTrigger asChild>
          {current ? (
            <Button
              variant="outline"
              size="sm"
              className="rounded-r-none border-r-0 border-brand bg-brand/10 text-brand"
            >
              {pending ? <Loader2 className="animate-spin" /> : <UsersRound />} Comparando com {current.nickname}
            </Button>
          ) : (
            <Button variant="primary" size="sm">
              {pending ? <Loader2 className="animate-spin" /> : <UsersRound />} Comparar
            </Button>
          )}
        </DialogTrigger>
        <DialogContent
          title={`Comparar ${playerName} com…`}
          description="Médias por mix, frente a frente, mapas em comum e perfil de jogo."
          // No celular, não abre o teclado sozinho (ele cobriria as sugestões).
          onOpenAutoFocus={(e) => window.matchMedia("(pointer: coarse)").matches && e.preventDefault()}
        >
          <label className="flex h-9 items-center gap-2 rounded-md border border-border-strong bg-surface-2 px-3 text-sm focus-within:border-brand">
            <Search className="size-4 shrink-0 text-muted" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar jogador…"
              aria-label="Buscar jogador"
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
            />
          </label>
          <p className="mt-3 mb-1 text-[11px] font-semibold tracking-wider text-muted uppercase">
            {query.trim() ? "Resultados" : "Mais perto no ranking"}
          </p>
          {list.length ? (
            <ul className="max-h-72 space-y-0.5 overflow-y-auto text-sm">
              {list.map((o) => (
                <li key={o.id}>
                  <button
                    type="button"
                    onClick={() => pick(o.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-surface-2",
                      current?.id === o.id && "bg-brand/10",
                    )}
                  >
                    <Avatar name={o.nickname} src={o.avatarUrl} size="sm" />
                    <span className="min-w-0 flex-1 truncate font-medium">{o.nickname}</span>
                    <span className="shrink-0 text-xs text-muted tabular">
                      #{o.position} · ELO {o.elo}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-center text-sm text-muted">Nenhum jogador encontrado.</p>
          )}
        </DialogContent>
      </Dialog>
      {current && (
        <Button
          variant="outline"
          size="sm"
          aria-label="Tirar a comparação"
          title="Tirar a comparação"
          className="rounded-l-none border-brand bg-brand/10 px-2 text-brand"
          disabled={pending}
          onClick={() => start(() => router.replace(pathname, { scroll: false }))}
        >
          <X />
        </Button>
      )}
    </span>
  );
}
