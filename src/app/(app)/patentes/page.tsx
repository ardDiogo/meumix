import { Medal } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { RankImage } from "@/components/players/level-badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { nextRank, rankForElo } from "@/lib/ranks";
import { cn } from "@/lib/utils";
import { getDataSource } from "@/services";
import { getSession } from "@/services/auth";
import { getCurrentLeague } from "@/services/league";
import { getRanks } from "@/services/ranks";

export const metadata: Metadata = { title: "Patentes" };

/** As 18 patentes, as faixas de ELO e quantos jogadores da liga estão em cada uma. */
export default async function PatentesPage() {
  const ds = getDataSource();
  const [ranks, elos, session, league] = await Promise.all([
    getRanks().catch(() => null),
    ds.getElos().catch(() => new Map<string, number>()),
    getSession().catch(() => null),
    getCurrentLeague().catch(() => null),
  ]);
  if (!ranks) {
    return (
      <>
        <PageHeader title="Patentes" />
        <Card>
          <EmptyState icon={Medal} title="Patentes desligadas" description="O admin ainda não ligou as patentes." />
        </Card>
      </>
    );
  }
  const myElo = session ? elos.get(session.id) : undefined;
  const mine = myElo != null ? rankForElo(myElo, ranks) : null;
  const next = mine ? nextRank(mine, ranks) : null;
  const count = new Map<number, number>();
  for (const e of elos.values()) {
    const r = rankForElo(e, ranks).rank;
    count.set(r, (count.get(r) ?? 0) + 1);
  }
  const leagueName = league && !league.none ? league.name : null;

  return (
    <>
      <PageHeader
        eyebrow={leagueName ?? undefined}
        title="Patentes"
        description="A patente vem do seu ELO na liga: ganhou ELO, sobe; perdeu, pode cair. Cada liga tem a sua."
      />
      {mine && myElo != null && (
        <Card className="mb-4 flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
          <RankImage rank={mine} size="lg" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold tracking-wider text-muted uppercase">Sua patente</div>
            <div className="font-display text-xl font-bold">{mine.name}</div>
            <div className="text-sm text-muted tabular">
              {myElo} de ELO ·{" "}
              {next ? (
                <>
                  faltam <b className="text-brand">{next.min - myElo}</b> para {next.name}
                </>
              ) : (
                "patente máxima"
              )}
            </div>
          </div>
        </Card>
      )}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {ranks.map((r) => {
          const n = count.get(r.rank) ?? 0;
          const isMine = mine?.rank === r.rank;
          return (
            <Card
              key={r.rank}
              id={`patente-${r.rank}`}
              className={cn(
                "flex scroll-mt-24 flex-col items-center gap-2 p-3 text-center target:border-brand target:ring-1 target:ring-brand",
                isMine && "border-brand",
              )}
            >
              <RankImage rank={r} size="lg" className="h-auto max-w-full" />
              <div className="font-semibold">{r.name}</div>
              <div className="text-xs text-muted tabular">
                ELO {r.min}
                {r.rank === ranks.length ? "+" : `–${r.max}`}
              </div>
              <div className={cn("text-[11px] font-medium", n ? "text-fg" : "text-subtle")}>
                {isMine ? "Você está aqui · " : ""}
                {n} jogador{n === 1 ? "" : "es"}
              </div>
            </Card>
          );
        })}
      </div>
    </>
  );
}
