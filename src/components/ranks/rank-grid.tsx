"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { Fragment, useState, type ReactNode } from "react";
import { Avatar } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

export interface RankGridItem {
  rank: number;
  name: string;
  range: string;
  image: ReactNode;
  count: number;
  isMine: boolean;
  /** Jogadores da patente, do maior para o menor ELO. */
  players: { id: string; nickname: string; avatarUrl: string | null; elo: number; href: string; me: boolean }[];
}

/**
 * Grade das patentes: tocar numa abre, logo abaixo da fileira dela, quem está nela.
 * O painel ocupa a linha inteira e a grade "densa" puxa os cards seguintes para
 * completar a fileira, então funciona com 2, 3 ou 6 colunas sem medir nada.
 */
export function RankGrid({ items }: { items: RankGridItem[] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className="grid grid-flow-row-dense grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
      {items.map((r) => {
        const on = open === r.rank;
        return (
          <Fragment key={r.rank}>
            <button
              type="button"
              id={`patente-${r.rank}`}
              aria-expanded={on}
              aria-controls={on ? `patente-${r.rank}-jogadores` : undefined}
              onClick={() => setOpen(on ? null : r.rank)}
              className={cn(
                "flex scroll-mt-24 flex-col items-center gap-2 rounded-lg border bg-surface p-3 text-center transition-colors target:border-brand target:ring-1 target:ring-brand hover:bg-surface-2",
                on ? "border-brand ring-2 ring-brand/20" : r.isMine ? "border-brand" : "border-border",
              )}
            >
              {r.image}
              <span className="font-semibold">{r.name}</span>
              <span className="text-xs text-muted tabular">ELO {r.range}</span>
              <span className={cn("text-[11px] font-medium", r.count ? "text-fg" : "text-subtle")}>
                {r.isMine ? "Você está aqui · " : ""}
                {r.count} jogador{r.count === 1 ? "" : "es"}
              </span>
            </button>
            {on && (
              <div
                id={`patente-${r.rank}-jogadores`}
                className="col-span-full flex flex-col gap-2.5 rounded-lg border border-border bg-surface p-3"
              >
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{r.name}</span>
                  <span className="text-xs text-muted">
                    · {r.players.length} jogador{r.players.length === 1 ? "" : "es"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setOpen(null)}
                    aria-label="Fechar"
                    className="ml-auto flex size-8 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                {r.players.length ? (
                  <ul className="flex flex-wrap gap-2">
                    {r.players.map((p) => (
                      <li key={p.id}>
                        <Link
                          prefetch={false}
                          href={p.href}
                          className={cn(
                            "flex items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm transition-colors",
                            p.me
                              ? "border-brand/50 bg-brand/10 text-brand"
                              : "border-border bg-surface-2 hover:border-brand/50 hover:text-brand",
                          )}
                        >
                          <Avatar name={p.nickname} src={p.avatarUrl} size="xs" />
                          <span className="font-semibold">{p.nickname}</span>
                          <span className="text-xs text-muted tabular">{p.elo}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="py-1 text-sm text-muted">Ninguém nesta patente ainda.</p>
                )}
              </div>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
