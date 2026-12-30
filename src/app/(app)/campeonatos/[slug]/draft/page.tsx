import Link from "next/link";
import { notFound } from "next/navigation";
import { DraftBoard } from "@/components/championships/draft-board";
import { DraftSimulator } from "@/components/championships/draft-simulator";
import { Card } from "@/components/ui/card";
import { rosterIssues } from "@/lib/championship";
import { potIssues } from "@/lib/championship-draft";
import { getChampionship, getDraft, getRoster } from "@/services/championships";
import { getDataSource } from "@/services";
import { playerStrengths } from "@/services/team-suggestion";

export const metadata = { title: "Draft do campeonato" };

/** Draft: potes, adedonha entre os capitães e escolhas em serpentina, ao vivo. */
export default async function DraftPage({ params }: PageProps<"/campeonatos/[slug]/draft">) {
  const data = await getChampionship((await params).slug);
  if (!data) notFound();
  const { championship: c, canManage, players: all, session } = data;
  if (c.teamMode === "code")
    return (
      <Card className="p-6 text-center text-sm text-muted">
        Neste campeonato os times já são definidos: cada time tem um código e quem entra pelo código já está no time.
        Não há potes nem draft — veja a aba{" "}
        <Link href={`/campeonatos/${c.slug}/equipes`} className="text-brand hover:underline">
          Equipes
        </Link>
        .
      </Card>
    );
  const [{ teams, players }, draft, elos] = await Promise.all([
    getRoster(c.id),
    getDraft(c.id),
    getDataSource()
      .getElos()
      .catch(() => new Map<string, number>()),
  ]);
  if (draft.missing)
    return (
      <Card className="p-4 text-sm text-muted">
        {canManage ? (
          <>
            Para o draft, rode a migração <code className="text-fg">0039_championship_draft.sql</code> no SQL Editor do
            Supabase.
          </>
        ) : (
          "O draft ainda não está disponível."
        )}
      </Card>
    );
  const byId = new Map(all.map((p) => [p.id, p]));
  const strengths =
    draft.status == null
      ? await playerStrengths(players.map((p) => p.userId)).catch(() => ({}) as Record<string, number>)
      : {};
  const captains = new Set(teams.map((t) => t.captainId).filter((x): x is string => !!x));
  const issues = [...rosterIssues(c, teams, players), ...potIssues(players, captains, c.potCount, c.teamCount)];
  const boardPlayers = players.map((p) => ({
    ...p,
    nickname: byId.get(p.userId)?.nickname ?? "Jogador",
    avatarUrl: byId.get(p.userId)?.avatarUrl ?? null,
  }));
  return (
    <div className="space-y-4">
      {/* Simulação local (nada é gravado), só antes do draft de verdade começar. */}
      {draft.status == null && (
        <DraftSimulator
          teams={teams}
          players={boardPlayers}
          potCount={c.potCount}
          elos={Object.fromEntries(
            [...players.map((p) => p.userId), ...teams.map((t) => t.captainId)].flatMap((id) =>
              id && elos.has(id) ? [[id, elos.get(id)!]] : [],
            ),
          )}
          issues={issues}
          strengths={strengths}
        />
      )}
      <DraftBoard
        championshipId={c.id}
        status={draft.status}
        teams={teams}
        players={boardPlayers}
        rounds={draft.rounds}
        picks={draft.picks}
        pickerNames={Object.fromEntries(
          draft.picks.flatMap((p) =>
            p.pickedBy ? [[p.pickedBy, byId.get(p.pickedBy)?.nickname ?? "Organização"]] : [],
          ),
        )}
        potCount={c.potCount}
        viewerId={session?.id ?? null}
        isManager={canManage}
        issues={issues}
      />
    </div>
  );
}
