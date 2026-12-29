import Link from "next/link";
import { DemoBanner } from "@/components/demo-notice";
import { Topbar } from "@/components/layout/topbar";
import { getDataSource } from "@/services";
import { getPermissions } from "@/services/auth";
import { getCurrentLeague, leagueMenuInfo, visibleLeagues } from "@/services/league";
import { profileAvatars } from "@/services/avatars";
import { getLevels } from "@/services/levels";
import { getRanks } from "@/services/ranks";
import { LevelsProvider } from "@/components/players/levels-context";
import { BackgroundMusic, MusicSettingsWatcher } from "@/components/layout/background-music";
import { getFeatures } from "@/services/features";
import { getAppSetting } from "@/services/settings";
import { LEGAL } from "@/lib/legal";
import { InstallBanner, InstallLink } from "@/components/pwa/pwa";
import { VoteGate } from "@/components/registrations/vote-gate";
import { pendingVote } from "@/services/vote-gate";
import { PushRepair } from "@/components/push/push-repair";
import { pushConfigured, vapidPublicKey } from "@/services/push";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ds = getDataSource();
  const [league, leagues, { session, canManageMixes }, levels, features, musicUrl, ranks] = await Promise.all([
    ds.kind === "supabase" ? getCurrentLeague() : null,
    ds.kind === "supabase" ? visibleLeagues() : [],
    getPermissions(),
    getLevels(),
    getFeatures(),
    getAppSetting("music_url"),
    getRanks().catch(() => null),
  ]);
  const [avatars, pending, menuInfo] = await Promise.all([
    session ? profileAvatars([session.id]) : null,
    // Classificado sem votar: o site fica bloqueado até votar (docs/regras-do-mix.md, seção 8).
    session && ds.kind === "supabase" ? pendingVote(session.id) : null,
    // Membros, papel e "hoje tem mix" no seletor de liga (só com 2+ ligas).
    leagues.length > 1 ? leagueMenuInfo(leagues.map((l) => l.id)).catch(() => null) : null,
  ]);
  const avatarUrl = session ? (avatars?.get(session.id)?.avatarUrl ?? null) : null;
  const user = session && {
    displayName: session.displayName,
    avatarUrl,
    email: session.email,
    roleLabel: session.isSuperAdmin
      ? "Super admin"
      : session.role === "admin"
        ? "Administrador"
        : session.communityRole === "admin"
          ? "Admin da liga"
          : null,
  };

  return (
    <LevelsProvider levels={levels} ranks={ranks}>
      <div className="flex min-h-dvh flex-col">
        <Topbar leagues={leagues} league={league} leagueInfo={menuInfo} user={user} showAdmin={canManageMixes} />
        <DemoBanner kind={ds.kind} />
        <main id="conteudo" className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 lg:px-6">
          {session && league?.none && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-brand/40 bg-brand/10 px-4 py-3 text-sm">
              <span>
                Você ainda não está em nenhuma liga. Peça o <strong>link de convite</strong> ao admin do seu mix para
                ver os mixes, o ranking e se inscrever.
              </span>
              <Link prefetch={false} href="/liga/entrar" className="font-semibold text-brand hover:text-brand-hover">
                Tenho um código →
              </Link>
            </div>
          )}
          {children}
        </main>
        <VoteGate pending={pending} />
        {session && pushConfigured() && <PushRepair publicKey={vapidPublicKey()!} />}
        <footer className="border-t border-border">
          <nav className="mx-auto flex w-full max-w-7xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-4 text-xs text-subtle lg:px-6">
            <span>MeuMix</span>
            <Link prefetch={false} href="/privacidade" className="hover:text-fg">
              Privacidade
            </Link>
            <Link prefetch={false} href="/termos" className="hover:text-fg">
              Termos
            </Link>
            <Link prefetch={false} href="/cookies" className="hover:text-fg">
              Cookies
            </Link>
            <a href={`mailto:${LEGAL.contactEmail}`} className="hover:text-fg">
              {LEGAL.contactEmail}
            </a>
            <InstallLink className="text-brand hover:text-brand-hover" />
          </nav>
        </footer>
      </div>
      <InstallBanner />
      <MusicSettingsWatcher snapshot={JSON.stringify({ features, musicUrl })} />
      {features.background_music && musicUrl && <BackgroundMusic url={musicUrl} />}
    </LevelsProvider>
  );
}
