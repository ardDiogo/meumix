import { Scale } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { TeamSimulator } from "@/components/players/team-simulator";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { canManageMixes } from "@/lib/auth/permissions";
import { ACTIVE_MAP_POOL } from "@/lib/maps";
import { parseTeams } from "@/lib/team-sim";
import type { MapId } from "@/types/domain";
import { listAllMaps } from "@/services/maps";
import { getSession } from "@/services/auth";
import { getSimData, getSimNextMix } from "@/services/team-sim";

export const metadata: Metadata = { title: "Simular times" };

export default async function SimulateTeamsPage({ searchParams }: PageProps<"/jogadores/simular">) {
  const session = await getSession();
  const nextMixP = getSimNextMix(session?.id ?? null);
  const [{ a, b }, nextMix, { players, mixes }, maps] = await Promise.all([
    searchParams,
    nextMixP,
    getSimData(nextMixP.then((m) => m?.ids ?? [])),
    listAllMaps().catch(() => []),
  ]);
  const active = maps.filter((m) => m.active);
  const pool = active.length
    ? active.map((m) => ({ id: m.id as MapId, name: m.name }))
    : ACTIVE_MAP_POOL.map((m) => ({ id: m.id, name: m.name }));
  const [initialA, initialB] = parseTeams(a, b, new Set(players.map((p) => p.id)));

  return (
    <>
      <Link href="/jogadores" className="text-xs text-muted hover:text-fg">
        ← Jogadores
      </Link>
      <PageHeader
        title="Simular times"
        description="Monte dois times de 5 com jogadores da liga e veja a chance de vitória, o perfil de jogo e quem vai melhor em cada mapa. Só simulação: nada é gravado."
        actions={<Scale className="size-5 text-brand" />}
      />
      {players.length < 2 ? (
        <Card>
          <EmptyState
            icon={Scale}
            title="Ainda não há jogadores no ranking da liga"
            description="O simulador usa quem já jogou algum mix na liga."
          />
        </Card>
      ) : (
        <TeamSimulator
          players={players}
          mixes={mixes}
          pool={pool}
          initialA={initialA}
          initialB={initialB}
          nextMix={nextMix}
          showStrength={canManageMixes(session)}
        />
      )}
    </>
  );
}
