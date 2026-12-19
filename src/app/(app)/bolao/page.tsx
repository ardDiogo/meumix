import { CheckCircle2, Clock, Lock, Target } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import { BET_KIND_LABEL, BOLAO_BASE_MAX, BOLAO_MAX, BOLAO_POINTS, bolaoClosesAt, coringaPct } from "@/lib/bolao";
import { mixHref } from "@/lib/mix-slug";
import { cn } from "@/lib/utils";
import { getDataSource } from "@/services";
import { getSession } from "@/services/auth";
import { getBolaoRanking, lastBolaoResult, loadBolao } from "@/services/bolao";
import { playerBadges } from "@/services/badges";
import { getNextMix } from "@/services/mix-events";
import { BadgeIcon } from "@/components/badges/badge-icon";
import { BetIcon, type BetIconKind } from "@/components/bolao/bet-icons";
import { BolaoWinners } from "@/components/bolao/bolao-panel";
import { NotifyButton } from "@/components/registrations/mix-day";

export const metadata: Metadata = { title: "Bolão" };

const pct = (n: number) => `${Math.round(n * 100)}%`;
const hourMin = (d: Date) =>
  d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const brDate = (iso: string) => iso.slice(0, 10).split("-").reverse().slice(0, 2).join("/");

/** "em 3 h", "em 2 dias" */
function until(to: Date, now: Date) {
  const min = Math.max(0, Math.round((to.getTime() - now.getTime()) / 60_000));
  return min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} dias`;
}

export default async function BolaoPage({ searchParams }: PageProps<"/bolao">) {
  const { ordem } = await searchParams;
  const byRate = ordem === "aproveitamento";
  const ds = getDataSource();
  const session = await getSession().catch(() => null);
  const [ranking, next, finished] = await Promise.all([
    getBolaoRanking(),
    getNextMix(session?.id ?? null).catch(() => null),
    ds.listMixes({ status: "finished" }).catch(() => []),
  ]);
  const now = ds.now();

  // Aproveitamento: pontos sobre o máximo possível nos mixes em que palpitou (10 nos antigos, 12 com o Coringa).
  const base = (ranking?.rows ?? []).map((r) => ({ ...r, rate: r.maxPoints ? r.points / r.maxPoints : 0 }));
  // Posição compartilhada só no empate completo (pontos e todos os critérios de desempate).
  const tieKey = (r: (typeof base)[number]) => `${r.points}|${r.scores}|${r.mvps}|${r.bets}`;
  const positioned = base.map((r) => {
    const shared = base.filter((x) => tieKey(x) === tieKey(r)).length > 1;
    return {
      ...r,
      position: base.findIndex((x) => tieKey(x) === tieKey(r)) + 1,
      // Empate completo: mesma posição ("=1").
      shared,
      // Mesmos pontos, separados pelo desempate.
      tiebreak: !shared && base.filter((x) => x.points === r.points).length > 1,
    };
  });
  const rows = byRate ? [...positioned].sort((a, b) => b.rate - a.rate || a.position - b.position) : positioned;
  // Quem subiu ou caiu desde antes do último mix conferido (mesma regra de posição e empate).
  const prev = ranking?.previous ?? [];
  const prevKey = (r: (typeof prev)[number]) => `${r.points}|${r.scores}|${r.mvps}|${r.bets}`;
  const prevPos = new Map(prev.map((r) => [r.userId, prev.findIndex((x) => prevKey(x) === prevKey(r)) + 1]));
  const showMoves = !byRate && (ranking?.mixes ?? 0) >= 2;
  // Quem ainda não fez pontos vai numa linha só, recolhida (na ordem por pontos).
  const shown = byRate ? rows : rows.filter((r) => r.points > 0);
  const zeros = byRate ? [] : rows.filter((r) => r.points === 0);
  const perBet = (r: (typeof rows)[number]) => (r.bets ? r.points / r.bets : 0);

  // Insígnias, bolão do próximo mix e último mix conferido: buscados juntos (antes, um depois do outro).
  const nm = next?.status === "ok" ? next.mix : null;
  const teamsSet = nm?.draft?.status === "completed";
  const recent = [...finished].sort((a, b) => b.scheduledAt.localeCompare(a.scheduledAt));
  const [badges, nextBolao, last] = await Promise.all([
    rows.length ? playerBadges(rows.map((r) => r.userId)).catch(() => []) : [],
    nm && teamsSet && nm.draft
      ? loadBolao({
          scheduleId: nm.schedule.id,
          date: nm.occurrence.date,
          closesAt: bolaoClosesAt(nm.occurrence.eventAt, nm.draft.completedAt),
          captains: [nm.draft.captainA, nm.draft.captainB],
          teams: [nm.draft.teamA, nm.draft.teamB],
          finalizedMatchId: nm.finalizedMatchId,
          viewerId: session?.id ?? null,
          now,
        }).catch(() => null)
      : null,
    lastBolaoResult(recent.map((m) => m.id)).catch(() => null),
  ]);
  const bolaoBadges = (userId: string) => badges.filter((b) => b.userId === userId && b.rule?.startsWith("bolao_"));

  const lastMix = last ? recent.find((m) => m.id === last.matchId) : null;
  const nameOf = (id: string | null) => (id ? (last?.names[id] ?? "Jogador") : "—");
  // Coringa do mix: o do bolão; nos mixes de antes dele, o do mix (só para mostrar).
  const coringaCard = last?.outcome.coringaIds
    ? { ids: last.outcome.coringaIds, pct: last.outcome.coringaPct }
    : (last?.pastCoringa ?? null);
  const hitters = (k: "winner" | "score" | "mvp" | "lanterna" | "coringa") =>
    last?.entries.filter((e) => e.score?.[k]).map((e) => e.name) ?? [];

  const sortHref = (rate: boolean) => (rate ? "/bolao?ordem=aproveitamento" : "/bolao");

  return (
    <>
      <PageHeader
        title="Bolão"
        description="Palpite em todo mix, jogando ou não: vale só a glória (e a zoeira). O bolão abre quando os times são definidos e fecha 15 minutos depois do horário do mix (ou do fechamento dos times, se atrasar)."
      />

      {/* Bolão do próximo mix */}
      {nm && (
        <Card className={cn("mb-4", nextBolao?.status === "open" && "border-brand/50")}>
          <CardContent className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {nextBolao?.status === "open" ? (
                <Target className="size-5 shrink-0 text-brand" aria-hidden />
              ) : nextBolao?.status === "closed" ? (
                <Lock className="size-5 shrink-0 text-muted" aria-hidden />
              ) : (
                <Clock className="size-5 shrink-0 text-muted" aria-hidden />
              )}
              <div className="min-w-0">
                <div className="font-semibold">
                  Próximo bolão · Mix de {brDate(nm.occurrence.date)}
                  {nextBolao?.status === "open" && <span className="text-brand"> · aberto</span>}
                  {nextBolao?.status === "closed" && <span className="text-muted"> · fechado</span>}
                </div>
                <div className="text-sm text-muted">
                  {!teamsSet
                    ? `Abre quando os times forem definidos e fecha às ${hourMin(bolaoClosesAt(nm.occurrence.eventAt, null))} (ou 15 min depois do fechamento dos times, se atrasar).`
                    : nextBolao?.status === "open"
                      ? `Fecha em ${until(new Date(nextBolao.closesAt), now)} (às ${hourMin(new Date(nextBolao.closesAt))}) · ${nextBolao.total} palpite${nextBolao.total === 1 ? "" : "s"}`
                      : "Aguardando o resultado do mix."}
                </div>
              </div>
            </div>
            {!teamsSet && session && <NotifyButton />}
            {nextBolao?.status === "open" &&
              (nextBolao.mine ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-win">
                  <CheckCircle2 className="size-4" aria-hidden /> Você já palpitou
                  <Link href="/dashboard#bolao" className="ml-2 text-xs font-normal text-muted underline">
                    mudar
                  </Link>
                </span>
              ) : (
                <Button variant="primary" asChild>
                  <Link href="/dashboard#bolao">
                    <Target /> Palpitar agora
                  </Link>
                </Button>
              ))}
          </CardContent>
        </Card>
      )}

      <Card className="mb-4">
        <CardContent className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
          <span>
            Vencedor ou empate <strong className="text-brand">+{BOLAO_POINTS.winner}</strong>
          </span>
          <span>
            Vitória seca ou com deslize <strong className="text-brand">+{BOLAO_POINTS.score}</strong>
            <span className="text-muted"> (com o vencedor certo; empate certo já leva)</span>
          </span>
          <span>
            MVP <strong className="text-brand">+{BOLAO_POINTS.mvp}</strong>
          </span>
          <span>
            Lanterna <strong className="text-brand">+{BOLAO_POINTS.lanterna}</strong>
          </span>
          <span>
            Coringa <strong className="text-brand">+{BOLAO_POINTS.coringa}</strong>
            <span className="text-muted"> (quem mais jogar acima da própria média)</span>
          </span>
          <span className="text-muted">
            Máximo de {BOLAO_MAX} pontos por mix (os mixes antes do Coringa valiam até {BOLAO_BASE_MAX}).
          </span>
        </CardContent>
      </Card>

      {/* Último mix conferido */}
      {last && (
        <Card className="mb-4">
          <CardHeader
            title={`Último conferido · ${lastMix?.name ?? "Mix"}`}
            description="Resultado oficial e quem acertou cada item."
            action={
              lastMix ? (
                <Link href={mixHref(lastMix)} className="text-xs text-muted hover:text-brand">
                  Ver o mix →
                </Link>
              ) : undefined
            }
          />
          <div className="border-b border-border bg-team-b/5 px-4 py-2">
            <BolaoWinners entries={last.entries} />
          </div>
          <CardContent
            className={cn("grid gap-3 pt-3 sm:grid-cols-2", coringaCard ? "lg:grid-cols-5" : "lg:grid-cols-4")}
          >
            {(
              [
                [
                  "Vencedor",
                  last.outcome.kind === "draw"
                    ? "Empate"
                    : last.outcome.winnerCaptain
                      ? `Time de ${nameOf(last.outcome.winnerCaptain)}`
                      : "—",
                  "winner",
                ],
                [
                  "Como foi",
                  last.outcome.kind
                    ? `${BET_KIND_LABEL[last.outcome.kind]} (${last.outcome.mapsWon}×${last.outcome.mapsLost})`
                    : "—",
                  "score",
                ],
                ["MVP", nameOf(last.outcome.mvpId), "mvp"],
                ["Lanterna", nameOf(last.outcome.lanternaId), "lanterna"],
                ...(coringaCard
                  ? ([
                      [
                        "Coringa",
                        `${coringaCard.ids.map((id) => nameOf(id)).join(" e ")} (${coringaPct(coringaCard.pct)})`,
                        "coringa",
                      ],
                    ] as const)
                  : []),
              ] as const
            ).map(([label, value, key]) => {
              const who = hitters(key);
              // Ícone do card: o do palpite (no "Vencedor", só quando deu empate).
              const icon: BetIconKind | null =
                key === "winner"
                  ? last.outcome.kind === "draw"
                    ? "draw"
                    : null
                  : key === "score"
                    ? last.outcome.kind === "draw"
                      ? null
                      : last.outcome.kind
                    : key;
              return (
                <div key={key} className="rounded-lg border border-border bg-surface-2/50 px-3 py-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
                    {icon && (
                      <BetIcon
                        kind={icon}
                        className={
                          icon === "sweep" || icon === "close" || icon === "draw" || icon === "coringa"
                            ? "size-5"
                            : "size-4"
                        }
                      />
                    )}
                    {label}
                  </div>
                  <div className="truncate font-semibold" title={value}>
                    {value}
                  </div>
                  <div className="mt-0.5 truncate text-xs text-muted" title={who.join(", ")}>
                    {key === "coringa" && !last.outcome.coringaIds ? (
                      <span title="O Coringa entrou no bolão em 15/12">não valia no bolão</span>
                    ) : who.length ? (
                      <span className="text-win">
                        ✓ {who.length} {who.length === 1 ? "acertou" : "acertaram"}
                      </span>
                    ) : (
                      <span className="text-loss">ninguém acertou</span>
                    )}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <Card>
        {rows.length ? (
          <Table>
            <THead>
              <TR>
                <TH className="w-14 text-center">#</TH>
                <TH className="min-w-36">Palpiteiro</TH>
                <TH className="text-right">
                  <Link href={sortHref(false)} className={cn("hover:text-fg", !byRate && "text-brand")}>
                    Pontos{!byRate && " ↓"}
                  </Link>
                </TH>
                <TH
                  className="text-right"
                  title={`Pontos por palpite (máximo de ${BOLAO_BASE_MAX} nos mixes antigos, ${BOLAO_MAX} com o Coringa). Em cinza: menos de 3 palpites.`}
                >
                  <Link href={sortHref(true)} className={cn("hover:text-fg", byRate && "text-brand")}>
                    Pts/palpite{byRate && " ↓"}
                  </Link>
                </TH>
                <TH className="hidden text-right sm:table-cell" title="Mixes em que palpitou (finalizados)">
                  Palpites
                </TH>
                <TH className="hidden text-right sm:table-cell" title="Acertos do resultado (vencedor ou empate)">
                  Vencedor
                </TH>
                <TH
                  className="hidden text-right sm:table-cell"
                  title="Acertou também como foi: vitória seca, com deslize ou empate"
                >
                  <span className="inline-flex items-center gap-1">
                    <BetIcon kind="sweep" className="size-[18px]" />
                    <BetIcon kind="close" className="-ml-1 size-[18px]" />
                    Seca/deslize
                  </span>
                </TH>
                <TH className="hidden text-right sm:table-cell">
                  <span className="inline-flex items-center gap-1.5">
                    <BetIcon kind="mvp" className="size-3.5" /> MVP
                  </span>
                </TH>
                <TH className="hidden text-right sm:table-cell">
                  <span className="inline-flex items-center gap-1.5">
                    <BetIcon kind="lanterna" className="size-4" /> Lanterna
                  </span>
                </TH>
                <TH
                  className="hidden text-right sm:table-cell"
                  title="Acertos do Coringa (vale nos mixes a partir de 15/12)"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <BetIcon kind="coringa" className="size-[18px]" /> Coringa
                  </span>
                </TH>
              </TR>
            </THead>
            <tbody>
              {shown.map((r) => {
                const me = session?.id === r.userId;
                const before = prevPos.get(r.userId);
                const move = before ? before - r.position : null;
                return (
                  <TR key={r.userId} className={cn("hover:bg-surface-2/50", me && "bg-brand/8 hover:bg-brand/12")}>
                    <TD className="text-center">
                      <span
                        title={
                          r.shared
                            ? "Empatado em tudo (pontos e critérios de desempate): mesma posição"
                            : r.tiebreak
                              ? "Mesmos pontos: desempate por seca/deslize, depois MVP, depois menos palpites"
                              : undefined
                        }
                        className={cn(
                          "inline-flex size-7 items-center justify-center rounded-sm font-display text-sm font-bold tabular",
                          r.position === 1 && "bg-brand text-brand-fg",
                          r.position === 2 && "bg-brand/25 text-brand",
                          r.position === 3 && "bg-brand/12 text-brand",
                          r.position > 3 && "text-muted",
                          (r.shared || r.tiebreak) && "cursor-help",
                        )}
                      >
                        {r.position}
                      </span>
                    </TD>
                    <TD>
                      <div className="flex items-center gap-2.5">
                        <Avatar name={r.name} src={r.avatarUrl} size="sm" />
                        <span className="max-w-28 truncate font-medium sm:max-w-none">{r.name}</span>
                        {showMoves &&
                          (before == null ? (
                            <span
                              className="shrink-0 text-[11px] font-bold text-win"
                              title="Primeiros pontos no último mix"
                            >
                              ▲
                            </span>
                          ) : move ? (
                            <span
                              className={cn(
                                "shrink-0 text-[11px] font-bold tabular",
                                move > 0 ? "text-win" : "text-loss",
                              )}
                              title={`Era o ${before}º antes do último mix`}
                            >
                              {move > 0 ? "▲" : "▼"}
                              {Math.abs(move)}
                            </span>
                          ) : null)}
                        {me && (
                          <span className="shrink-0 rounded bg-brand/15 px-1 text-[10px] font-bold text-brand uppercase">
                            você
                          </span>
                        )}
                        {bolaoBadges(r.userId).map((b) => (
                          <BadgeIcon
                            key={b.id}
                            icon={b.icon}
                            color={b.color}
                            size="xs"
                            className="cursor-help"
                            title={`${b.name}${b.reason ? ` — ${b.reason}` : ""}`}
                          />
                        ))}
                      </div>
                    </TD>
                    <TD className="text-right font-display text-base font-bold">{r.points}</TD>
                    <TD
                      className="text-right font-semibold tabular"
                      title={`${r.points} pts em ${r.bets} palpite${r.bets === 1 ? "" : "s"} · ${pct(r.rate)} do máximo`}
                    >
                      <span
                        className={
                          r.bets < 3
                            ? "text-subtle"
                            : perBet(r) >= 5
                              ? "text-win"
                              : perBet(r) >= 2.5
                                ? "text-yellow-400"
                                : "text-loss"
                        }
                      >
                        {perBet(r).toFixed(1).replace(".", ",")}
                      </span>
                    </TD>
                    <TD className="hidden text-right text-muted sm:table-cell">{r.bets}</TD>
                    <TD className="hidden text-right sm:table-cell" title={`${pct(r.winners / r.bets)} dos palpites`}>
                      {r.winners}
                    </TD>
                    <TD className="hidden text-right sm:table-cell">{r.scores}</TD>
                    <TD className="hidden text-right sm:table-cell">{r.mvps}</TD>
                    <TD className="hidden text-right sm:table-cell">{r.lanternas}</TD>
                    <TD className="hidden text-right sm:table-cell">{r.coringas}</TD>
                  </TR>
                );
              })}
              {zeros.length > 0 && (
                <TR className="hover:bg-transparent">
                  <TD colSpan={10} className="text-sm text-muted">
                    <details>
                      <summary className="cursor-pointer select-none">
                        <span className="font-semibold text-fg">{zeros.length} ainda sem pontos</span>
                        <span className="hidden sm:inline"> · {zeros.map((r) => r.name).join(", ")}</span>
                      </summary>
                      <span className="sm:hidden">{zeros.map((r) => r.name).join(", ")}</span>
                    </details>
                  </TD>
                </TR>
              )}
            </tbody>
          </Table>
        ) : (
          <EmptyState
            icon={Target}
            title={ranking ? "Nenhum bolão conferido ainda" : "Bolão indisponível"}
            description={
              ranking
                ? "Quando os times do próximo mix forem definidos, o bolão abre no Dashboard."
                : "Rode a migração 0031_bolao_push.sql no Supabase."
            }
            className="py-10"
          />
        )}
      </Card>
      {ranking && ranking.mixes > 0 && (
        <div className="mt-2 text-xs text-subtle">
          {ranking.mixes} mix{ranking.mixes > 1 ? "es" : ""} conferido{ranking.mixes > 1 ? "s" : ""} · pts/palpite em
          cinza: menos de 3 palpites ·{" "}
          <details className="inline">
            <summary className="inline cursor-pointer underline">ⓘ Como funciona o desempate</summary>
            <p className="mt-1">
              Mesmos pontos: desempate por seca/deslize, depois MVP, depois menos palpites; empatados em tudo dividem a
              posição. ▲▼ comparam com a posição antes do último mix conferido. Insígnias do bolão: Rei do Pitaco,
              Alambrado do Mix, Mãe Diná, Zicado e Chutômetro Quebrado. Os pontos seguem o resultado oficial: se um mix
              for corrigido, o bolão é recalculado.
            </p>
          </details>
        </div>
      )}
    </>
  );
}
