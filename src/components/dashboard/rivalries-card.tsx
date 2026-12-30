import Link from "next/link";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardHeader } from "@/components/ui/card";
import { playerHref } from "@/lib/player-slug";
import { RIVAL_MIN_GAMES, type Rival, type RivalKind } from "@/lib/rivalries";
import { cn } from "@/lib/utils";
import type { Player } from "@/types/domain";

const KIND: Record<RivalKind, { label: string; tone: string; line: (r: Rival) => string; empty: string }> = {
  carrasco: {
    label: "Carrasco",
    tone: "bg-loss/15 text-loss",
    line: (r) => `Contra ele você venceu ${r.wins} de ${r.games}`,
    empty: "Ainda ninguém (3+ mixes contra, com mais derrotas)",
  },
  fregues: {
    label: "Freguês",
    tone: "bg-win/15 text-win",
    line: (r) => `Contra ele você venceu ${r.wins} de ${r.games}`,
    empty: "Ainda ninguém (3+ mixes contra, com mais vitórias)",
  },
  parceiro: {
    label: "Parceiro",
    tone: "bg-team-a/15 text-team-a",
    line: (r) => `Juntos: ${r.wins} ${r.wins === 1 ? "vitória" : "vitórias"} em ${r.games} mixes`,
    empty: "Ainda ninguém (3+ mixes juntos, com mais vitórias)",
  },
  pefrio: {
    label: "Pé-frio",
    tone: "bg-team-b/15 text-team-b",
    line: (r) => `Juntos: ${r.wins} ${r.wins === 1 ? "vitória" : "vitórias"} em ${r.games} mixes`,
    empty: "Ainda ninguém (3+ mixes juntos, com mais derrotas)",
  },
};

const KINDS: RivalKind[] = ["carrasco", "fregues", "parceiro", "pefrio"];

/** Carrasco, freguês, parceiro e pé-frio do jogador (no dashboard). */
export function RivalriesCard({ rivals, players }: { rivals: Rival[]; players: Map<string, Player> }) {
  const rows = rivals.flatMap((r) => {
    const p = players.get(r.playerId);
    return p ? [{ r, p }] : [];
  });
  return (
    <Card>
      <CardHeader title="Suas rivalidades" description={`Mínimo de ${RIVAL_MIN_GAMES} mixes contra ou junto`} />
      {rows.length ? (
        <ul className="divide-y divide-border border-t border-border">
          {KINDS.map((kind) => rows.find(({ r }) => r.kind === kind) ?? kind).map((row) => {
            if (typeof row === "string") {
              const k = KIND[row];
              return (
                <li key={row} className="flex items-center gap-3 px-4 py-3">
                  <span
                    aria-hidden
                    className="flex size-10 shrink-0 items-center justify-center rounded-md border border-dashed border-border text-subtle"
                  >
                    ?
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span
                      className={cn(
                        "w-fit rounded px-1.5 py-0.5 text-[9px] font-bold tracking-widest uppercase",
                        k.tone,
                      )}
                    >
                      {k.label}
                    </span>
                    <span className="text-[11px] text-subtle">{k.empty}</span>
                  </span>
                </li>
              );
            }
            const { r, p } = row;
            const k = KIND[r.kind];
            return (
              <li key={r.kind}>
                <Link
                  prefetch={false}
                  href={playerHref(p)}
                  className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-2"
                >
                  <Avatar name={p.nickname} src={p.avatarUrl} size="md" />
                  <span className="flex min-w-0 flex-1 flex-col gap-1">
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          "shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold tracking-widest uppercase",
                          k.tone,
                        )}
                      >
                        {k.label}
                      </span>
                      <span className="truncate text-sm font-semibold group-hover:text-brand">{p.nickname}</span>
                    </span>
                    <span className="text-[11px] text-subtle">{k.line(r)}</span>
                    <span className="flex gap-0.5" aria-label="Últimos resultados">
                      {r.recent.map((res, i) => (
                        <span
                          key={i}
                          className={cn(
                            "size-3.5 rounded-[3px] text-center text-[8px] leading-[14px] font-bold text-black",
                            res === "win" ? "bg-win" : res === "loss" ? "bg-loss" : "bg-subtle",
                          )}
                        >
                          {res === "win" ? "V" : res === "loss" ? "D" : "E"}
                        </span>
                      ))}
                    </span>
                  </span>
                  <span className="shrink-0 font-display text-xl font-bold tabular" aria-label="Vitórias e derrotas">
                    <span className="text-win">{r.wins}</span>
                    <span className="px-0.5 text-subtle">–</span>
                    <span className="text-loss">{r.losses}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="border-t border-border px-4 py-5 text-sm text-muted">
          Jogue mais alguns mixes: as rivalidades aparecem a partir de {RIVAL_MIN_GAMES} jogos contra ou junto com
          alguém.
        </p>
      )}
    </Card>
  );
}
