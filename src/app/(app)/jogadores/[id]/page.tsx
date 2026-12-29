import {
  ArrowLeft,
  Crosshair,
  ExternalLink,
  Flame,
  Gamepad2,
  Link2,
  Percent,
  ShieldCheck,
  Swords,
  Trophy,
  UsersRound,
} from "lucide-react";
import { Lantern } from "@/components/ui/lantern";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { DemoBadge } from "@/components/demo-notice";
import { ResultBadge } from "@/components/mixes/badges";
import { Delta } from "@/components/stats/delta";
import { EloChart } from "@/components/stats/elo-chart";
import { FormStrip } from "@/components/stats/form-strip";
import { StatCard } from "@/components/stats/stat-card";
import { ComparePlayers } from "@/components/players/compare-players";
import { CompareButton } from "@/components/players/compare-button";
import { LevelBadge, RankName } from "@/components/players/level-badge";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Table, TD, TH, THead, TR } from "@/components/ui/table";
import { eloChangeSince, toEloSeries } from "@/lib/elo";
import { formatDate, formatDecimal, formatPercent } from "@/lib/format";
import { steamProfileUrl } from "@/lib/integrations/steam";
import { allstarProfileUrl } from "@/lib/allstar";
import { ClipCard } from "@/components/clips/clip-card";
import { MapRecords } from "@/components/players/map-records";
import { LevelProgress } from "@/components/dashboard/elo-progress";
import { mvpScore } from "@/lib/match-rules";
import { cn } from "@/lib/utils";
import { PlayerForm } from "@/components/players/player-form";
import { formSeries, mapRecords } from "@/lib/player-form";
import { toClipViews } from "@/services/clips";
import { mapName } from "@/lib/maps";
import { aggregatePlayer, playerResult, playerSide, seriesScore } from "@/lib/stats";
import { getGcCareer, getGcProfileMaps } from "@/services/gc-maps";
import { PlayerGcProfile } from "@/components/players/player-gc-profile";
import { MIN_PROFILE_MAPS, playerProfileView } from "@/lib/gc-profile";
import { StyleBadge } from "@/components/stats/style-badge";
import type { CompareSide } from "@/components/players/compare-players";
import { mixesInPeriod, parsePlayerPeriod, playerPeriods } from "@/lib/player-period";
import { coringaHistory } from "@/services/coringa";
import { coringaPct } from "@/lib/bolao";
import { PeriodSelect } from "@/components/players/period-select";
import { getDataSource } from "@/services";
import {
  chooseProfileLeague,
  getHighlightsFeed,
  getPlayerHighlights,
  resolvePlayerId,
  resolvePlayerProfile,
  searchPlayers,
} from "@/services/queries";
import { LeagueTabs } from "@/components/players/league-tabs";
import { playerHref, playerSlug } from "@/lib/player-slug";
import { CsrepCard } from "@/components/players/csrep-card";
import { getPermissions, getSession } from "@/services/auth";
import { activeLeagueIdsOf } from "@/services/league";
import { getCsrepView } from "@/services/csrep";
import { BadgeIcon } from "@/components/badges/badge-icon";
import { badgeProgress, byPriority, listBadges, playerBadges } from "@/services/badges";
import { PlayerBadgesCard } from "@/components/badges/player-badges-card";
import { mixHref } from "@/lib/mix-slug";
import { MapIcon } from "@/components/maps/map-icon";
import { SteamIcon } from "@/components/players/steam-icon";
import { TwitchIcon } from "@/components/twitch/twitch-icon";
import { TwitchStreams } from "@/components/twitch/twitch-streams";
import { twitchChannelUrl } from "@/lib/twitch";
import { liveChannels, profileTwitch, toStreamItems } from "@/services/twitch";
import { YoutubeIcon } from "@/components/twitch/youtube-icon";
import { youtubeChannelUrl } from "@/lib/youtube";
import { liveYoutube, profileYoutube, toYoutubeStreamItems } from "@/services/youtube";

export async function generateMetadata({ params }: PageProps<"/jogadores/[id]">): Promise<Metadata> {
  const profile = await resolvePlayerProfile((await params).id);
  return { title: profile?.player.nickname ?? "Jogador não encontrado" };
}

export default async function PlayerProfilePage({ params, searchParams }: PageProps<"/jogadores/[id]">) {
  const [{ id }, { comparar, periodo, liga }] = await Promise.all([params, searchParams]);
  const otherId = typeof comparar === "string" && comparar !== id ? comparar : null;
  // Liga das estatísticas e do ELO (aba do perfil); antes de qualquer consulta.
  const playerId = await resolvePlayerId(id);
  const leagueTabs = await chooseProfileLeague(playerId, liga);
  // Jogador só de ligas em que quem vê não está: como se não existisse (super admin vê todos).
  if (
    playerId &&
    !leagueTabs.tabs.length &&
    getDataSource().kind === "supabase" &&
    !(await getSession())?.isSuperAdmin
  ) {
    const theirs = await activeLeagueIdsOf(playerId);
    if (theirs?.length) notFound();
  }
  const isGeral = leagueTabs.active === "geral";
  const [profile, other, allPlayers] = await Promise.all([
    resolvePlayerProfile(id),
    otherId ? resolvePlayerProfile(otherId) : null,
    searchPlayers(""),
  ]);
  if (!profile) notFound();
  // Endereço com o nick: /jogadores/<id> vira /jogadores/barker.
  const canonical = playerHref(profile.player);
  const slugTaken =
    allPlayers.filter((p) => playerSlug(p.player.nickname) === playerSlug(profile.player.nickname)).length > 1;
  if (!slugTaken && decodeURIComponent(`/jogadores/${id}`) !== canonical) {
    const query = new URLSearchParams();
    if (otherId) query.set("comparar", otherId);
    if (typeof liga === "string") query.set("liga", liga);
    redirect(query.size ? `${canonical}?${query}` : canonical);
  }

  const ds = getDataSource();
  const kind = ds.kind;
  const { player, elo, position, totalPlayers, stats, eloHistory, recentMixes } = profile;
  const highlights = await getPlayerHighlights(profile);
  const series = toEloSeries(eloHistory, new Map(recentMixes.map((r) => [r.mix.id, r.mix.name])));
  const recentChange = eloChangeSince(eloHistory, new Date(ds.now().getTime() - 30 * 86_400_000));
  const steamUrl = steamProfileUrl(player.steamId);
  const allstarUrl = allstarProfileUrl(player.steamId);
  const playedMixes = recentMixes.map((r) => r.mix);
  // Resumo do período (filtro: geral, 30/90 dias ou ano).
  const period = parsePlayerPeriod(periodo, playedMixes);
  const periodStats =
    period.value === "geral" ? stats : aggregatePlayer(player.id, mixesInPeriod(playedMixes, period.value, ds.now()));
  // Vezes que foi o Coringa no período (inclusive nos mixes antes do Coringa do bolão) e o melhor %.
  const coringas =
    kind === "supabase" ? await coringaHistory().catch(() => ({}) as Awaited<ReturnType<typeof coringaHistory>>) : {};
  const myCoringas = mixesInPeriod(playedMixes, period.value, ds.now())
    .map((m) => coringas[m.id])
    .filter((c) => c != null && c.ids.includes(player.id));
  const bestCoringa = myCoringas.length ? Math.max(...myCoringas.map((c) => c!.pct)) : null;
  // Perfil de jogo (radar da GC): mixes do período, do mais novo para o mais antigo.
  const newestIds = (mixes: typeof playedMixes) =>
    [...mixes]
      .sort((x, y) => (x.scheduledAt < y.scheduledAt ? 1 : x.scheduledAt > y.scheduledAt ? -1 : 0))
      .map((m) => m.id);
  const otherMixesAll = other ? other.recentMixes.map((r) => r.mix) : [];
  const periodIds = newestIds(mixesInPeriod(playedMixes, period.value, ds.now()));
  const otherPeriodIds = other ? newestIds(mixesInPeriod(otherMixesAll, period.value, ds.now())) : [];
  const gcProfileMaps =
    kind === "supabase"
      ? await getGcProfileMaps(other ? [player.id, other.player.id] : [player.id], [
          ...new Set([...playedMixes.map((m) => m.id), ...otherMixesAll.map((m) => m.id)]),
        ]).catch(() => null)
      : null;
  const gcProfile = gcProfileMaps ? playerProfileView(gcProfileMaps.get(player.id) ?? [], periodIds) : null;
  const gcProfileAll = gcProfileMaps
    ? playerProfileView(gcProfileMaps.get(player.id) ?? [], newestIds(playedMixes))
    : null;
  const gcStyle = gcProfileAll?.profile && gcProfileAll.maps >= MIN_PROFILE_MAPS ? gcProfileAll.profile : null;
  const gcOther =
    other && gcProfileMaps
      ? {
          name: other.player.nickname,
          view: playerProfileView(gcProfileMaps.get(other.player.id) ?? [], otherPeriodIds),
        }
      : null;
  const formPoints = formSeries(playedMixes, player.id);
  const mapRecs = mapRecords(playedMixes, player.id);
  const [
    { session, canManageMixes },
    csrep,
    allBadges,
    feed,
    twitchLogin,
    live,
    catalog,
    progress,
    youtube,
    youtubeLive,
  ] = await Promise.all([
    getPermissions(),
    kind === "supabase" ? getCsrepView(player.id, player.steamId) : null,
    playerBadges([player.id], { history: true }),
    getHighlightsFeed(),
    kind === "supabase" ? profileTwitch([player.id]).then((m) => m.get(player.id) ?? null) : null,
    kind === "supabase" ? liveChannels([player.id]) : [],
    listBadges(),
    badgeProgress([player.id]),
    kind === "supabase" ? profileYoutube([player.id]).then((m) => m.get(player.id) ?? null) : null,
    kind === "supabase" ? liveYoutube([player.id]) : [],
  ]);
  // No topo, só as ativas, das mais relevantes para as outras.
  const badges = byPriority(allBadges.filter((b) => !b.deactivatedAt));
  const twitchLive = toStreamItems(live, new Map([[player.id, player]]));
  const youtubeLiveItems = toYoutubeStreamItems(youtubeLive, new Map([[player.id, player]]));
  const liveItems = [...twitchLive, ...youtubeLiveItems];
  const clips = toClipViews(
    feed.highlights.filter((h) => h.playerId === player.id),
    { players: feed.players, mixes: feed.mixes, viewerId: session?.id ?? null, canManage: canManageMixes },
  );

  // Comparação: ELO, dados da GC, PTS média, frente a frente e mapas em comum.
  const compareExtra = other
    ? await (async () => {
        const gc = kind === "supabase" ? await getGcCareer().catch(() => []) : [];
        const sideOf = (pid: string, elo: number, mixes: typeof playedMixes): CompareSide => {
          const line = gc.find((l) => l.userId === pid);
          const pts = mixes.map((m) => {
            const a = aggregatePlayer(pid, [m]);
            return mvpScore({
              kills: a.kills,
              deaths: a.deaths,
              assists: a.assists,
              firstKills: a.firstKills,
              adr: a.adr,
            });
          });
          return {
            elo,
            rating: line?.rating ?? null,
            hsRate: line?.hsRate ?? null,
            ptsAvg: pts.length ? pts.reduce((x, y) => x + y, 0) / pts.length : null,
          };
        };
        const otherMixes = other.recentMixes.map((r) => r.mix);
        // Mixes em que os dois jogaram: no mesmo time ou um contra o outro.
        const together = { played: 0, won: 0, lost: 0 };
        const against = { played: 0, mine: 0, theirs: 0 };
        for (const m of playedMixes) {
          const a = playerSide(m, player.id);
          const b = playerSide(m, other.player.id);
          if (!a || !b) continue;
          const res = playerResult(m, player.id);
          if (a === b) {
            together.played++;
            if (res === "win") together.won++;
            if (res === "loss") together.lost++;
          } else {
            against.played++;
            if (res === "win") against.mine++;
            if (res === "loss") against.theirs++;
          }
        }
        const mine = mapRecords(playedMixes, player.id);
        const theirs = mapRecords(otherMixes, other.player.id);
        const maps = mine
          .flatMap((r) => {
            const t = theirs.find((x) => x.mapId === r.mapId);
            return t
              ? [
                  {
                    mapId: r.mapId,
                    a: { played: r.played, winRate: r.winRate },
                    b: { played: t.played, winRate: t.winRate },
                  },
                ]
              : [];
          })
          .sort((x, y) => y.a.played + y.b.played - (x.a.played + x.b.played));
        return {
          a: sideOf(player.id, elo, playedMixes),
          b: sideOf(other.player.id, other.elo, otherMixes),
          together,
          against,
          maps,
          // Radar de todos os mixes de cada um (o mesmo do cabeçalho do perfil).
          profiles: gcProfileMaps
            ? (() => {
                const vb = playerProfileView(gcProfileMaps.get(other.player.id) ?? [], newestIds(otherMixes));
                return {
                  a: gcProfileAll?.profile ?? null,
                  aMaps: gcProfileAll?.maps ?? 0,
                  b: vb.profile,
                  bMaps: vb.maps,
                };
              })()
            : null,
        };
      })()
    : null;

  // ±ELO de cada mix e a posição pela PTS entre os jogadores do mix.
  const eloOfMix = new Map(eloHistory.filter((h) => h.mixId).map((h) => [h.mixId, h.eloAfter - h.eloBefore]));
  const positionOf = (mix: (typeof playedMixes)[number]): [number, number] | null => {
    const ids = [...new Set(mix.teams.flatMap((t) => t.playerIds))];
    const pts = ids.map((pid) => {
      const a = aggregatePlayer(pid, [mix]);
      return {
        pid,
        v: mvpScore({ kills: a.kills, deaths: a.deaths, assists: a.assists, firstKills: a.firstKills, adr: a.adr }),
      };
    });
    const mine = pts.find((x) => x.pid === player.id);
    if (!mine || pts.length < 2 || pts.every((x) => x.v === 0)) return null;
    return [1 + pts.filter((x) => x.v > mine.v).length, pts.length];
  };

  return (
    <>
      <Button variant="ghost" size="sm" className="mb-3 -ml-2" asChild>
        <Link href="/jogadores">
          <ArrowLeft /> Jogadores
        </Link>
      </Button>

      {/* Cabeçalho do perfil */}
      <Card className="mb-4">
        <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center sm:p-5">
          <Avatar name={player.nickname} src={player.avatarUrl} size="xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-bold tracking-tight">{player.nickname}</h1>
              {gcStyle && (
                <a href="#perfil" className="rounded-full hover:brightness-125">
                  <StyleBadge profile={gcStyle} title="Estilo pelo radar da Gamers Club (todos os mixes)." />
                </a>
              )}
              <DemoBadge kind={kind} />
            </div>
            {badges.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Insígnias">
                {badges.map((b) => (
                  <li
                    key={b.id}
                    title={
                      [b.reason ?? b.description, b.unlock && `Desbloqueio: ${b.unlock}`, b.note]
                        .filter(Boolean)
                        .join(" · ") || b.name
                    }
                    className="flex items-center gap-1.5 rounded-full border py-0.5 pr-2.5 pl-0.5 text-xs font-semibold"
                    style={{ borderColor: `${b.color}55`, color: b.color }}
                  >
                    <BadgeIcon icon={b.icon} color={b.color} size="xs" className="rounded-full" />
                    {b.name}
                  </li>
                ))}
              </ul>
            )}
            <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
              <div className="flex gap-1.5">
                <dt className="text-muted">Membro desde</dt>
                <dd>{formatDate(player.createdAt)}</dd>
              </div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-2">
              {steamUrl ? (
                <Button variant="outline" size="sm" asChild>
                  <a href={steamUrl} target="_blank" rel="noopener noreferrer">
                    <SteamIcon className="text-[#66C0F4]" /> Perfil Steam
                  </a>
                </Button>
              ) : (
                <Badge variant="neutral" title="Vincule a Steam em Minha conta → Perfil">
                  <Link2 aria-hidden /> Steam não vinculada
                </Badge>
              )}
              {csrep?.url && (
                <Button variant="outline" size="sm" asChild>
                  <a href={csrep.url} target="_blank" rel="noopener noreferrer">
                    <BrandLogo src="/brands/csrep.png" /> CSRep
                  </a>
                </Button>
              )}
              {allstarUrl && (
                <Button variant="outline" size="sm" asChild>
                  <a href={allstarUrl} target="_blank" rel="noopener noreferrer">
                    <BrandLogo src="/brands/allstar.png" /> Clipes no Allstar
                  </a>
                </Button>
              )}
              {allPlayers.length > 1 && (
                <CompareButton
                  playerName={player.nickname}
                  playerId={player.id}
                  current={other ? { id: other.player.id, nickname: other.player.nickname } : null}
                  options={allPlayers.map((p, i) => ({
                    id: p.player.id,
                    nickname: p.player.nickname,
                    avatarUrl: p.player.avatarUrl,
                    elo: p.elo,
                    position: i + 1,
                  }))}
                />
              )}
              {twitchLogin && (
                <Button variant="outline" size="sm" asChild>
                  <a href={twitchChannelUrl(twitchLogin)} target="_blank" rel="noopener noreferrer">
                    <TwitchIcon className="text-[#9146FF]" /> Twitch
                    {twitchLive.length > 0 && (
                      <span className="rounded-sm bg-loss px-1 text-[10px] font-bold text-white uppercase">
                        Ao vivo
                      </span>
                    )}
                  </a>
                </Button>
              )}
              {youtube && (
                <Button variant="outline" size="sm" asChild>
                  <a
                    href={youtubeChannelUrl(youtube.channelId, youtube.handle)}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <YoutubeIcon className="text-[#FF0033]" /> YouTube
                    {youtubeLiveItems.length > 0 && (
                      <span className="rounded-sm bg-loss px-1 text-[10px] font-bold text-white uppercase">
                        Ao vivo
                      </span>
                    )}
                  </a>
                </Button>
              )}
            </div>
          </div>
          {!isGeral && (
            <div className="flex gap-6 sm:text-right">
              <div>
                <div className="text-[11px] font-semibold tracking-wider text-muted uppercase">ELO</div>
                <div className="flex items-center gap-2">
                  <LevelBadge elo={elo} size="md" link />
                  <span className="font-display text-4xl font-bold text-brand tabular">{elo}</span>
                </div>
                <RankName elo={elo} className="block text-sm font-semibold" />
                <Delta value={recentChange} className="mt-0.5" />
                <div className="text-[10px] text-subtle">em 30 dias</div>
                <div className="mt-1 w-36 sm:ml-auto">
                  <LevelProgress elo={elo} />
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold tracking-wider text-muted uppercase">Ranking</div>
                <div className="font-display text-4xl font-bold tabular">{position ? `#${position}` : "—"}</div>
                <div className="text-xs text-muted">de {totalPlayers}</div>
              </div>
            </div>
          )}
        </div>
      </Card>

      {leagueTabs.tabs.length > 0 && (
        <LeagueTabs tabs={leagueTabs.tabs} active={leagueTabs.active} basePath={playerHref(player)} compare={otherId} />
      )}

      {/* Atalhos para as seções (a página é longa). */}
      <nav
        aria-label="Seções do perfil"
        className="sticky top-16 z-20 -mx-4 mb-4 flex gap-1 overflow-x-auto border-y border-border bg-bg/90 px-4 py-2 text-sm backdrop-blur sm:mx-0 sm:rounded-lg sm:border"
      >
        {[
          ["resumo", "Resumo"],
          ...(gcProfile ? [["perfil", "Perfil"]] : []),
          ["mapas", "Mapas"],
          ["comparar", "Comparar"],
          ["insignias", "Insígnias"],
          ["forma", "Forma"],
          ...(clips.length > 0 || allstarUrl ? [["clipes", "Clipes"]] : []),
          ...(csrep ? [["csrep", "CSRep"]] : []),
          ["historico", "Histórico"],
        ].map(([id, label]) => (
          <a
            key={id}
            href={`#${id}`}
            className={cn(
              "shrink-0 rounded-md px-2.5 py-1 transition-colors",
              id === "comparar"
                ? "inline-flex items-center gap-1.5 bg-brand/10 font-semibold text-brand hover:bg-brand/20"
                : "text-muted hover:bg-surface-2 hover:text-fg",
            )}
          >
            {id === "comparar" && <UsersRound className="size-4" aria-hidden />}
            {label}
          </a>
        ))}
      </nav>

      <Card aria-label="Resumo do período" id="resumo" className="scroll-mt-32">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-4 py-3">
          <div>
            <h2 className="font-display text-sm font-semibold tracking-wide uppercase">Resumo do período</h2>
            <p className="mt-0.5 text-xs text-muted">
              {period.value === "geral"
                ? "Todos os mixes"
                : /^\d{4}$/.test(period.value)
                  ? `Estatísticas de ${period.label}`
                  : period.label}
            </p>
          </div>
          <PeriodSelect options={playerPeriods(playedMixes)} value={period.value} />
        </div>
        {periodStats.mixes ? (
          <>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 text-sm sm:grid-cols-4">
              <Summary icon={Gamepad2} label="Mixes" value={`${periodStats.mixes} mixes`} />
              <Summary
                icon={Trophy}
                label="Vitórias e derrotas"
                value={
                  <>
                    <span className="text-win">{periodStats.wins}V</span>
                    {periodStats.draws > 0 && (
                      <>
                        <span className="text-subtle"> · </span>
                        <span className="text-draw">{periodStats.draws}E</span>
                      </>
                    )}
                    <span className="text-subtle"> · </span>
                    <span className="text-loss">{periodStats.losses}D</span>
                  </>
                }
                className="text-win"
              />
              {/* Win rate: 50% ou mais em verde, abaixo de 50% em vermelho. */}
              <Summary
                icon={Percent}
                label="Win rate"
                value={
                  <>
                    WR:{" "}
                    <span className={periodStats.winRate >= 50 ? "text-win" : "text-loss"}>
                      {formatPercent(periodStats.winRate)}
                    </span>
                  </>
                }
                className={periodStats.winRate >= 50 ? "text-win" : "text-loss"}
              />
              {/* KDR: 1,00 ou mais em verde, abaixo em vermelho. */}
              <Summary
                icon={Swords}
                label="KDR"
                value={
                  <>
                    KDR:{" "}
                    <span className={periodStats.kd >= 1 ? "text-win" : "text-loss"}>
                      {formatDecimal(periodStats.kd)}
                    </span>
                  </>
                }
                className={periodStats.kd >= 1 ? "text-win" : "text-loss"}
              />
            </dl>
            <div className="grid grid-cols-2 gap-3 border-t border-border p-4 sm:grid-cols-3 lg:grid-cols-5 xl:grid-cols-9">
              <StatCard label="Kills" value={periodStats.kills} />
              <StatCard label="Mortes" value={periodStats.deaths} />
              <StatCard label="First kills" value={periodStats.firstKills} />
              <StatCard label="Assistências" value={periodStats.assists} />
              <StatCard label="ADR médio" value={formatDecimal(periodStats.adr, 1)} />
              <StatCard label="KAST" value={formatPercent(periodStats.kast)} />
              <StatCard label="MVPs" value={periodStats.mvps} />
              <StatCard label="Lanternas" value={periodStats.lanterns} />
              <StatCard
                label="Coringas"
                value={myCoringas.length}
                hint={bestCoringa != null ? `melhor: ${coringaPct(bestCoringa)}` : undefined}
              />
            </div>
          </>
        ) : (
          <p className="px-4 py-6 text-center text-sm text-muted">Nenhum mix neste período.</p>
        )}
      </Card>

      {gcProfile && (
        <PlayerGcProfile
          name={player.nickname}
          view={gcProfile}
          other={gcOther}
          periodLabel={period.value === "geral" ? "Todos os mixes" : period.label}
          periodOptions={playerPeriods(playedMixes)}
          periodValue={period.value}
        />
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Evolução do ELO" action={<DemoBadge kind={kind} />} />
          <CardContent className="pb-2">
            {isGeral ? (
              <p className="py-8 text-center text-sm text-muted">
                Cada liga tem o seu ELO. Escolha uma liga acima para ver a evolução.
              </p>
            ) : (
              <EloChart data={series} />
            )}
          </CardContent>
          <div className="border-t border-border p-4">
            <div className="mb-2 flex flex-wrap items-baseline gap-x-2 text-[11px] font-semibold tracking-wider text-muted uppercase">
              Últimos resultados
              <span className="font-normal tracking-normal text-subtle normal-case">mais recente à direita →</span>
            </div>
            <FormStrip
              results={recentMixes
                .slice(0, 15)
                .reverse()
                .map((r) => r.result)}
              titles={recentMixes
                .slice(0, 15)
                .reverse()
                .map((r) => `${r.mix.name} · ${r.kills}/${r.assists}/${r.deaths}`)}
            />
          </div>
        </Card>

        <Card>
          <CardHeader
            title="Destaques individuais"
            description={`Últimos ${Math.min(10, recentMixes.length)} ${Math.min(10, recentMixes.length) === 1 ? "mix" : "mixes"}`}
          />
          <dl className="grid grid-cols-2 gap-px bg-border">
            <Highlight icon={Trophy} label="MVPs (total)" value={stats.mvps} />
            <Highlight
              icon={Flame}
              label="Melhor K/A/D"
              value={
                highlights.bestRecent
                  ? `${highlights.bestRecent.kills}/${highlights.bestRecent.assists}/${highlights.bestRecent.deaths}`
                  : "—"
              }
              detail={
                highlights.bestRecent && (
                  <Link href={mixHref(highlights.bestRecent.mix)} className="hover:text-brand">
                    {highlights.bestRecent.mix.name}
                  </Link>
                )
              }
            />
            <Highlight icon={ShieldCheck} label="Clutches" value={highlights.clutchesWon} />
            <Highlight icon={Crosshair} label="First kills" value={highlights.firstKills} />
          </dl>
          {highlights.lastMvp && (
            <Link
              href={mixHref(highlights.lastMvp.mix)}
              className="block border-t border-border px-4 py-3 text-sm transition-colors hover:bg-surface-2"
            >
              <span className="text-muted">Último MVP:</span>{" "}
              <span className="font-medium text-brand">{highlights.lastMvp.mix.name}</span>{" "}
              <span className="text-subtle">· {formatDate(highlights.lastMvp.mix.scheduledAt)}</span>
            </Link>
          )}
        </Card>
      </div>

      {/* Partidas e mapas logo abaixo de ELO e destaques; insígnias depois. */}
      <div id="mapas" className="scroll-mt-32">
        <MapRecords records={mapRecs} />
      </div>

      <div id="comparar" className="scroll-mt-32">
        <ComparePlayers
          player={player}
          stats={stats}
          other={other && { player: other.player, stats: other.stats }}
          extra={compareExtra}
          options={allPlayers
            .filter((p) => p.player.id !== player.id)
            .map((p) => ({ id: p.player.id, label: `${p.player.nickname} (ELO ${p.elo})` }))}
        />
      </div>

      {liveItems.length > 0 && <TwitchStreams className="mt-4" title="Ao vivo agora" items={liveItems} />}

      <div id="insignias" className="scroll-mt-32">
        <PlayerBadgesCard badges={allBadges} catalog={catalog ?? []} progress={progress} />
      </div>

      <div id="forma" className="scroll-mt-32">
        <PlayerForm points={formPoints} />
      </div>

      {(clips.length > 0 || allstarUrl) && (
        <Card className="mt-4 scroll-mt-32" id="clipes">
          <CardHeader
            title="Clipes"
            description={
              clips.length
                ? `${clips.length} clipe${clips.length > 1 ? "s" : ""} enviado${clips.length > 1 ? "s" : ""} ao MeuMix`
                : "Nenhum clipe enviado ao MeuMix ainda."
            }
            action={
              allstarUrl && (
                <Button variant="ghost" size="sm" asChild>
                  <a href={allstarUrl} target="_blank" rel="noopener noreferrer">
                    Todos no Allstar <ExternalLink />
                  </a>
                </Button>
              )
            }
          />
          {clips.length > 0 && (
            <CardContent>
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {clips.slice(0, 6).map((c) => (
                  <li key={c.id}>
                    <ClipCard clip={c} />
                  </li>
                ))}
              </ul>
            </CardContent>
          )}
        </Card>
      )}

      {csrep && (
        <div id="csrep" className="scroll-mt-32">
          <CsrepCard
            userId={player.id}
            view={csrep}
            canEdit={!!session && (session.id === player.id || canManageMixes)}
            asAdminOf={session && session.id !== player.id && canManageMixes ? player.nickname : null}
          />
        </div>
      )}

      <Card className="mt-4 scroll-mt-32" id="historico">
        <CardHeader
          title="Histórico de mixes"
          description={`${recentMixes.length} partidas · placar de cada mapa, ±ELO e a sua posição pela PTS no mix`}
        />
        {recentMixes.length ? (
          <Table>
            <THead>
              <TR>
                <TH>Data</TH>
                <TH>Mix</TH>
                <TH>Mapas</TH>
                <TH className="text-center">Placar</TH>
                <TH>Resultado</TH>
                <TH className="text-right">K</TH>
                <TH className="text-right">A</TH>
                <TH className="text-right">D</TH>
                <TH className="text-right">ADR</TH>
                <TH className="text-right" title="ELO ganho ou perdido no mix">
                  ELO
                </TH>
                <TH className="text-right" title="Posição pela PTS entre os jogadores do mix">
                  Posição
                </TH>
              </TR>
            </THead>
            <tbody>
              {recentMixes.map((r) => {
                const score = seriesScore(r.mix);
                const own = score && (r.side === "A" ? score : [score[1], score[0]]);
                const delta = eloOfMix.get(r.mix.id);
                const pos = positionOf(r.mix);
                return (
                  <TR key={r.mix.id} className="hover:bg-surface-2/50">
                    <TD className="text-muted">{formatDate(r.mix.scheduledAt)}</TD>
                    <TD>
                      <Link href={mixHref(r.mix)} className="font-medium hover:text-brand">
                        {r.mix.name}
                      </Link>
                      {r.isMvp && <span className="ml-2 text-[10px] font-bold text-brand uppercase">MVP</span>}
                      {r.isLanterna && (
                        <span
                          className="ml-2 inline-flex items-center gap-0.5 text-[10px] font-bold text-loss uppercase"
                          title="Pior desempenho do mix"
                        >
                          <Lantern className="size-3.5" glow={false} /> Lanterna
                        </span>
                      )}
                    </TD>
                    <TD className="text-muted">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        {r.mix.maps.map((m) => {
                          const ms = r.side === "A" ? [m.scoreA, m.scoreB] : [m.scoreB, m.scoreA];
                          const known = ms[0] != null && ms[1] != null;
                          return (
                            <span key={m.order} className="inline-flex items-center gap-1">
                              <MapIcon id={m.mapId} size={16} />
                              {mapName(m.mapId)}
                              {known && (
                                <b
                                  className={cn(
                                    "font-display tabular",
                                    ms[0]! > ms[1]! ? "text-win/80" : ms[0]! < ms[1]! ? "text-loss/80" : "",
                                  )}
                                >
                                  {ms[0]}–{ms[1]}
                                </b>
                              )}
                            </span>
                          );
                        })}
                      </span>
                    </TD>
                    <TD className="text-center font-semibold">{own ? `${own[0]}–${own[1]}` : "—"}</TD>
                    <TD>
                      <ResultBadge result={r.result} />
                    </TD>
                    <TD className="text-right font-semibold">{r.kills}</TD>
                    <TD className="text-right text-muted">{r.assists}</TD>
                    <TD className="text-right text-muted">{r.deaths}</TD>
                    <TD className="text-right">{formatDecimal(r.adr, 1)}</TD>
                    <TD
                      className={cn(
                        "text-right font-semibold tabular",
                        delta == null ? "text-subtle" : delta >= 0 ? "text-win" : "text-loss",
                      )}
                    >
                      {delta == null ? "—" : `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${Math.abs(delta)}`}
                    </TD>
                    <TD className="text-right text-muted tabular">{pos ? `${pos[0]}º de ${pos[1]}` : "—"}</TD>
                  </TR>
                );
              })}
            </tbody>
          </Table>
        ) : (
          <EmptyState
            icon={Crosshair}
            title="Nenhum mix disputado"
            description="As partidas deste jogador aparecerão aqui."
          />
        )}
      </Card>
    </>
  );
}

function Highlight({
  icon: Icon,
  label,
  value,
  detail,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: React.ReactNode;
  detail?: React.ReactNode;
}) {
  return (
    <div className="bg-surface p-4">
      <dt className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
        <Icon className="size-3.5" /> {label}
      </dt>
      <dd className="mt-1 font-display text-xl font-bold tabular">{value}</dd>
      {detail && <dd className="mt-0.5 truncate text-xs text-muted">{detail}</dd>}
    </div>
  );
}

/** Logo de um serviço externo (PNG sem fundo) no tamanho dos ícones dos botões. */
function BrandLogo({ src }: { src: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="" aria-hidden className="size-4 shrink-0 object-contain" />;
}

function Summary({
  icon: Icon,
  label,
  value,
  className,
}: {
  icon: typeof Trophy;
  label: string;
  value: React.ReactNode;
  className?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      <Icon className={`size-4 shrink-0 ${className ?? "text-muted"}`} aria-hidden />
      <dt className="sr-only">{label}</dt>
      <dd className="font-medium">{value}</dd>
    </div>
  );
}
