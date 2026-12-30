import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { TROPHY_METAL, trophyCounts, trophySeason } from "@/lib/trophies";
import { getDataSource } from "@/services";
import { getPlayerTrophies } from "@/services/trophies";
import { TrophyCase } from "./trophy-case";
import { toCaseItem } from "./trophy-items";

/** Troféus do jogador no perfil: contadores e a estante de cada temporada (12 meses). Sem troféu, não aparece. */
export async function PlayerTrophies({ userId }: { userId: string }) {
  const trophies = await getPlayerTrophies(userId).catch(() => []);
  if (!trophies.length) return null;
  const players = await getDataSource()
    .listPlayers()
    .catch(() => []);
  const nick = new Map(players.map((p) => [p.id, p.nickname]));
  const counts = trophyCounts(trophies);
  const years = [
    ...new Set(trophies.map((t) => trophySeason(t.date)?.year).filter((y): y is number => y != null)),
  ].sort((a, b) => b - a);
  return (
    <Card className="mt-4 scroll-mt-32" id="trofeus">
      <CardHeader
        title="Troféus"
        description="Conquistados nos campeonatos. Clique em um troféu para inspecionar."
        action={
          <div className="flex flex-wrap gap-1.5">
            {([1, 2, 3] as const).map((p) => (
              <span
                key={p}
                className="rounded-full border border-border bg-surface-2 px-2.5 py-0.5 text-xs font-semibold tabular"
                style={{ color: counts[p] ? TROPHY_METAL[p].color : undefined }}
              >
                {counts[p]}× {TROPHY_METAL[p].label}
              </span>
            ))}
          </div>
        }
      />
      <CardContent className="space-y-5">
        {years.map((year) => {
          const ofYear = trophies.filter((t) => trophySeason(t.date)?.year === year);
          const items = ofYear.map((t) => toCaseItem(t, nick));
          // Um troféu por mês na estante; se houver dois no mesmo mês, fica o melhor colocado.
          const slots = Array.from({ length: 12 }, (_, m) => {
            const best = ofYear.filter((t) => trophySeason(t.date)?.month === m).sort((a, b) => a.place - b.place)[0];
            return best ? `${best.championshipId}-${best.place}` : null;
          });
          return (
            <div key={year} className="space-y-2">
              <div className="text-sm font-semibold text-muted">Temporada {year}</div>
              <TrophyCase items={items.filter((i) => slots.includes(i.id))} season={{ slots }} />
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
