import { CalendarClock, CheckCircle2, Link2Off, LogIn } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { JoinButton } from "@/components/registrations/join-button";
import { LiveRefresh } from "@/components/registrations/live-refresh";
import { livePhase } from "@/lib/live-phase";
import { registrationWindow } from "@/lib/mix-schedule";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { getPermissions } from "@/services/auth";
import { confirmLinkUser } from "@/services/confirm-links";
import { getNextMix } from "@/services/mix-events";
import { activeLeagueIdsOf } from "@/services/league";
import { withLinkedViewerReads } from "@/services/read-client";

export const metadata: Metadata = {
  title: "Confirmar presença",
  description: "Toque para entrar na lista do próximo mix do MeuMix.",
  openGraph: {
    title: "🎯 Vai jogar? Confirme sua vaga",
    description: "Toque para entrar na lista do próximo mix do MeuMix.",
    images: [{ url: "/brand/og-share.jpg", width: 1200, height: 630, alt: "MeuMix" }],
  },
};

const TZ = "America/Sao_Paulo";
const when = (d: Date) => {
  const w = d.toLocaleDateString("pt-BR", { weekday: "long", timeZone: TZ });
  const day = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: TZ });
  const hour = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });
  return `${w.charAt(0).toUpperCase()}${w.slice(1)}, ${day} às ${hour}`;
};

/**
 * Link de 1 toque compartilhado no WhatsApp: com as inscrições abertas,
 * inscreve quem abre a página (mesmas regras do Dashboard). Reconhece o
 * jogador pelo login ou pelo link pessoal lembrado neste navegador.
 */
export default async function ConfirmarPage({ searchParams }: PageProps<"/confirmar">) {
  const { link } = await searchParams;
  const { session } = await getPermissions();
  const linked = session ? null : await confirmLinkUser();
  const viewer = session ? { id: session.id, displayName: session.displayName } : linked;

  if (!viewer) {
    const invalid = link === "invalido";
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          icon={invalid ? Link2Off : LogIn}
          title={invalid ? "Link pessoal inválido ou substituído" : "Quem é você?"}
          description={
            invalid
              ? "Esse link foi trocado por um novo. Peça o link atualizado a um administrador ou entre na sua conta."
              : "Entre na sua conta ou abra uma vez o seu link pessoal (peça a um administrador) para confirmar sem login."
          }
          action={
            <Button variant="primary" asChild>
              <Link href="/entrar?next=/confirmar">
                <LogIn /> Entrar
              </Link>
            </Button>
          }
        />
      </Card>
    );
  }

  // O próximo mix entre as ligas da pessoa (o link funciona sem login).
  const leagueIds = (await activeLeagueIdsOf(viewer.id)) ?? undefined;
  // Sem login (link pessoal validado no servidor): o banco não mostra a liga a um visitante
  // (P-07), então a leitura vai pelo servidor, limitada às ligas deste jogador.
  const load = () => getNextMix(viewer.id, new Date(), { leagueIds });
  const result = await (
    linked && !session ? (leagueIds ? withLinkedViewerReads(load) : Promise.resolve(null)) : load()
  ).catch(() => null);
  if (!result || result.status !== "ok") {
    return (
      <Card className="mx-auto max-w-lg">
        <EmptyState
          icon={CalendarClock}
          title={result ? "Nenhum mix agendado" : "Não foi possível carregar o mix"}
          description={
            result ? "Quando o próximo mix for criado, o link volta a funcionar." : "Tente de novo em instantes."
          }
          action={
            <Button variant="secondary" asChild>
              <Link href="/dashboard">Ir para o Dashboard</Link>
            </Button>
          }
        />
      </Card>
    );
  }

  const { schedule, occurrence, registrations } = result.mix;
  const mine = registrations.find((r) => r.userId === viewer.id);
  const classified = registrations.filter((r) => r.status === "classified").length;

  return (
    <div className="mx-auto max-w-lg">
      {/* Sem login o tempo real do banco não chega (P-07): atualiza de tempos em tempos. */}
      <LiveRefresh
        scheduleId={schedule.id}
        pollMs={linked && !session ? 20_000 : undefined}
        phase={livePhase({
          window: registrationWindow(occurrence, new Date()),
          draftStatus: result.mix.draft?.status ?? null,
          tiebreakVoting: result.mix.tiebreaker.rounds.some((r) => r.status === "voting"),
          finalized: !!result.mix.finalizedMatchId,
        })}
        opensAt={occurrence.opensAt.getTime()}
        openingAt={occurrence.opensAt.getTime()}
      />
      <Card>
        <div className="space-y-4 p-5 text-center">
          <div>
            <p className="text-xs font-semibold tracking-wider text-brand uppercase">Mix MeuMix</p>
            <h1 className="mt-1 font-display text-2xl font-bold tracking-tight">{when(occurrence.eventAt)}</h1>
            <p className="mt-1 text-sm text-muted">
              Inscrições abrem {when(occurrence.opensAt).toLowerCase()} ·{" "}
              <span className="text-fg tabular">
                {classified}/{schedule.maxPlayers}
              </span>{" "}
              classificados
            </p>
          </div>
          {mine && (
            <div className="flex items-center justify-center gap-2 rounded-md border border-win/30 bg-win/10 px-3 py-2 text-sm font-medium text-win">
              <CheckCircle2 className="size-4" aria-hidden />
              Presença confirmada: #{mine.position} — {mine.status === "classified" ? "classificado" : "suplente"}
            </div>
          )}
          <JoinButton
            scheduleId={schedule.id}
            date={occurrence.date}
            loggedIn
            registered={!!mine}
            opensAt={occurrence.opensAt.getTime()}
            eventAt={occurrence.eventAt.getTime()}
            penaltyDelay={result.mix.myPenaltyDelay}
            classified={mine?.status === "classified"}
            strikes={result.mix.myStrikes}
            starterDelay={result.mix.myStarterDelay}
            lateLeaveRule={result.mix.strikeRules.lateLeave}
            suspension={result.mix.mySuspension}
            autoJoin
            loginNext="/confirmar"
          />
          {linked ? (
            <p className="text-xs text-subtle">
              Confirmando como <span className="font-medium text-fg">{linked.displayName}</span> pelo link pessoal ·{" "}
              <a href="/confirmar/sair" className="underline hover:text-brand">
                Não é você?
              </a>
            </p>
          ) : (
            <Link href="/dashboard" className="inline-block text-sm text-muted hover:text-brand">
              Ver lista completa e votações no Dashboard →
            </Link>
          )}
        </div>
      </Card>
    </div>
  );
}
