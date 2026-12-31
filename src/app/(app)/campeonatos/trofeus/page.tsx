import { ArrowLeft, Trophy } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { TrophyCase } from "@/components/trophies/trophy-case";
import { contestedItems, medalItem, toCaseItem } from "@/components/trophies/trophy-items";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { formatDateRange } from "@/components/championships/format";
import { trophySeason } from "@/lib/trophies";
import { getDataSource } from "@/services";
import { getContestedChampionships, getTrophyRoom } from "@/services/trophies";
import { trophyModels } from "@/services/trophy-models";

export const metadata: Metadata = { title: "Sala de troféus" };

const MONTHS = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];

export default async function TrophyRoomPage() {
  const [rooms, contested, players] = await Promise.all([
    getTrophyRoom(),
    getContestedChampionships(),
    getDataSource()
      .listPlayers()
      .catch(() => []),
  ]);
  const nick = new Map(players.map((p) => [p.id, p.nickname]));
  const models = trophyModels();
  const latest = rooms[0] ? trophySeason(rooms[0].trophies[0]!.date) : null;
  const year =
    latest?.year ?? Number(new Date().toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" }).slice(0, 4));
  const ofYear = rooms.filter((r) => trophySeason(r.trophies[0]!.date)?.year === year);
  const months = MONTHS.map((m, i) => ({
    month: m,
    names: ofYear.filter((r) => trophySeason(r.trophies[0]!.date)?.month === i).map((r) => r.championship.name),
  }));

  return (
    <>
      <PageHeader
        eyebrow="Campeonatos"
        title="Sala de troféus"
        description="Ouro para o campeão, prata para o vice, bronze para o terceiro e a medalha de MVP para o melhor jogador. Tudo vai para o perfil de quem conquistou."
        actions={
          <Button variant="outline" asChild>
            <Link href="/campeonatos">
              <ArrowLeft /> Campeonatos
            </Link>
          </Button>
        }
      />

      <Card className="mb-4">
        <CardHeader
          title={`Temporada ${year}`}
          description={`${ofYear.length} de 12 campeonatos · ${ofYear.reduce((s, r) => s + r.trophies.length, 0)} troféus entregues`}
        />
        <CardContent>
          <ol className="grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12">
            {months.map((m) => (
              <li
                key={m.month}
                className={
                  m.names.length
                    ? "rounded-md border border-brand/60 bg-brand/10 px-2.5 py-2"
                    : "rounded-md border border-dashed border-border px-2.5 py-2"
                }
              >
                <div
                  className={
                    m.names.length
                      ? "text-[11px] font-semibold tracking-wider text-brand uppercase"
                      : "text-[11px] font-semibold tracking-wider text-muted uppercase"
                  }
                >
                  {m.month}
                </div>
                <div
                  className={m.names.length ? "truncate text-xs" : "truncate text-xs text-subtle"}
                  title={m.names.join(", ")}
                >
                  {m.names.length ? m.names.join(", ") : "—"}
                </div>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      {contested.length > 0 && (
        <div className="mb-4 space-y-4">
          {contested.map((c) => (
            <Card key={c.id} className="border-brand/40">
              <CardHeader
                title={
                  <span className="inline-flex flex-wrap items-center gap-2">
                    <Link href={`/campeonatos/${c.slug}`} className="hover:text-brand">
                      {c.name}
                    </Link>
                    <Badge variant="brand">Em disputa</Badge>
                  </span>
                }
                description={`${formatDateRange(c.startsOn, c.endsOn)} · Os troféus vão para o pódio quando o campeonato terminar`}
              />
              <CardContent>
                <TrophyCase models={models} items={contestedItems(c)} />
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {rooms.length === 0 && contested.length === 0 ? (
        <Card>
          <EmptyState
            icon={Trophy}
            title="Nenhum troféu ainda"
            description="Quando um campeonato terminar, os troféus de ouro, prata e bronze aparecem aqui."
          />
        </Card>
      ) : (
        <div className="space-y-4">
          {rooms.map(({ championship: c, trophies, mvp }) => (
            <Card key={c.id}>
              <CardHeader
                title={
                  <Link href={`/campeonatos/${c.slug}`} className="hover:text-brand">
                    {c.name}
                  </Link>
                }
                description={`Finalizado · ${formatDateRange(c.startsOn, c.endsOn)} · Clique em um troféu para inspecionar`}
              />
              <CardContent>
                <TrophyCase
                  items={[...trophies.map((t) => toCaseItem(t, nick)), ...(mvp ? [medalItem(mvp, nick)] : [])]}
                />
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
