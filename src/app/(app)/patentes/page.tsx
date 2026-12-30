import { Medal } from "lucide-react";
import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { RankImage } from "@/components/players/level-badge";
import { RankGrid, type RankGridItem } from "@/components/ranks/rank-grid";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { playerHref } from "@/lib/player-slug";
import { nextRank, rankForElo } from "@/lib/ranks";
import { getDataSource } from "@/services";
import { getSession } from "@/services/auth";
import { getCurrentLeague } from "@/services/league";
import { getRanks } from "@/services/ranks";

export const metadata: Metadata = { title: "Patentes" };

/** As 18 patentes, as faixas de ELO e quantos jogadores da liga estão em cada uma. */
export default async function PatentesPage() {
  const ds = getDataSource();
  const [ranks, elos, session, league, players] = await Promise.all([
    getRanks().catch(() => null),
    ds.getElos().catch(() => new Map<string, number>()),
    getSession().catch(() => null),
    getCurrentLeague().catch(() => null),
    ds.listPlayers().catch(() => []),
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
  // Quem está em cada patente (só jogadores com conta), do maior para o menor ELO.
  const byRank = new Map<number, RankGridItem["players"]>();
  for (const p of players) {
    const elo = elos.get(p.id);
    if (elo == null) continue;
    const r = rankForElo(elo, ranks).rank;
    const list = byRank.get(r) ?? [];
    list.push({
      id: p.id,
      nickname: p.nickname,
      avatarUrl: p.avatarUrl ?? null,
      elo,
      href: playerHref(p),
      me: p.id === session?.id,
    });
    byRank.set(r, list);
  }
  for (const list of byRank.values()) list.sort((a, b) => b.elo - a.elo || a.nickname.localeCompare(b.nickname));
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
      <RankGrid
        items={ranks.map((r) => ({
          rank: r.rank,
          name: r.name,
          range: `${r.min}${r.rank === ranks.length ? "+" : `–${r.max}`}`,
          image: <RankImage rank={r} size="lg" className="h-auto max-w-full" />,
          count: count.get(r.rank) ?? 0,
          isMine: mine?.rank === r.rank,
          players: byRank.get(r.rank) ?? [],
        }))}
      />
    </>
  );
}
