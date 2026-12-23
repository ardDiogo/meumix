"use client";

import { Check, ChevronDown, KeyRound, Loader2, Trophy } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toast } from "sonner";
import { setLeague } from "@/app/(app)/liga/actions";
import { leagueColor, leagueDayShort, leagueShortName, type League } from "@/lib/league";
import type { LeagueMenuInfo } from "@/services/league";
import { cn } from "@/lib/utils";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

/**
 * Liga atual (Mix da Lanterna, Mix do Jantinha…). Com mais de uma liga visível, vira
 * um seletor: mixes, ranking, estatísticas e perfis passam a mostrar só a escolhida.
 */
export function LeagueSwitcher({
  leagues,
  current,
  className,
  block = false,
  info = null,
}: {
  leagues: League[];
  current: League | null;
  info?: LeagueMenuInfo | null;
  className?: string;
  /** Versão do menu do celular (largura toda, com rótulo). */
  block?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  if (!current) return null;
  if (current.none) {
    return (
      <Link
        prefetch={false}
        href="/liga/entrar"
        className={cn(
          "flex items-center gap-2 rounded-md border border-dashed border-border-strong text-sm font-medium text-muted transition-colors hover:text-fg",
          block ? "w-full px-3 py-2" : "h-9 px-2.5",
          className,
        )}
      >
        <KeyRound className="size-4 shrink-0 text-brand" /> Entrar numa liga
      </Link>
    );
  }

  // No topo, o nome curto ("Lanterna"); o inteiro no menu do celular e no título.
  const short = leagueShortName(current.name);
  const label = (
    <span className="min-w-0 text-left">
      {block && <span className="block text-[10px] font-semibold tracking-wider text-subtle uppercase">Liga</span>}
      {block ? (
        <>
          <span className="block truncate text-sm font-medium text-fg">{current.name}</span>
          {leagueDayShort(current.weekday) && (
            <span className="block truncate text-[11px] text-muted">{leagueDayShort(current.weekday)}</span>
          )}
        </>
      ) : (
        <span className="block truncate text-sm font-medium text-fg" title={current.name}>
          {short}
        </span>
      )}
    </span>
  );
  const box = cn(
    "flex items-center gap-2 rounded-md border border-border bg-surface-2/60",
    block ? "w-full px-3 py-2" : "h-11 pr-2.5 pl-1.5",
    className,
  );

  if (leagues.length < 2) {
    return (
      <div className={box}>
        <Trophy className="size-4 shrink-0 text-brand" />
        {label}
      </div>
    );
  }

  const choose = (slug: string) => {
    if (slug === current.slug) return;
    start(async () => {
      const r = await setLeague(slug);
      if (!r.ok) toast.error(r.message);
      router.refresh();
    });
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn(box, "group transition-colors hover:bg-surface-2 data-[state=open]:bg-surface-2")}
        aria-label={`Liga: ${current.name}. Trocar de liga`}
      >
        {pending ? (
          <Loader2 className="size-8 shrink-0 animate-spin p-1.5 text-brand" />
        ) : (
          <LeagueBadge league={current} />
        )}
        {label}
        {!block && leagueDayShort(current.weekday, "short") && (
          <span className="border-l border-border-strong pl-2 text-[11px] text-muted">
            {leagueDayShort(current.weekday, "short")}
          </span>
        )}
        <ChevronDown className="ml-auto size-4 shrink-0 text-subtle transition-transform group-data-[state=open]:rotate-180" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className={cn("p-1.5", block ? "w-(--radix-dropdown-menu-trigger-width)" : "w-80")}
      >
        <DropdownMenuLabel className="px-2.5 pt-2 pb-1.5 font-semibold text-subtle">Suas ligas</DropdownMenuLabel>
        <div className="space-y-1">
          {leagues.map((l) => {
            const on = l.id === current.id;
            const members = info?.members[l.id];
            const role = info?.roles[l.id];
            const today = info?.today.includes(l.id);
            const sub = [leagueDayShort(l.weekday), members ? `${members} membros` : null].filter(Boolean).join(" · ");
            return (
              <DropdownMenuItem
                key={l.id}
                onSelect={() => choose(l.slug)}
                className={cn(
                  "gap-3 rounded-lg border border-transparent p-2.5",
                  on && "border-brand/35 bg-brand/8 data-[highlighted]:bg-brand/12",
                )}
              >
                <LeagueBadge league={l} size="lg" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] leading-tight font-semibold">{l.name}</span>
                  {sub && <span className="block truncate text-xs text-muted">{sub}</span>}
                  {(today || role) && (
                    <span className="mt-1 flex flex-wrap gap-1">
                      {today && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-win/15 px-1.5 text-[10.5px] font-semibold text-win">
                          <span className="size-1.5 rounded-full bg-current" /> Hoje tem mix
                        </span>
                      )}
                      {role && (
                        <span
                          className={cn(
                            "rounded-full px-1.5 text-[10.5px] font-semibold",
                            role === "admin" ? "bg-brand/15 text-brand" : "bg-surface-3 text-muted",
                          )}
                        >
                          {role === "admin" ? "Admin" : "Jogador"}
                        </span>
                      )}
                    </span>
                  )}
                </span>
                {on && <Check className="size-[18px]! shrink-0 text-brand!" aria-label="Liga atual" />}
              </DropdownMenuItem>
            );
          })}
        </div>
        <DropdownMenuSeparator className="-mx-1.5 mt-1.5" />
        <DropdownMenuItem asChild className="gap-2 px-2.5 py-2 text-muted">
          <Link prefetch={false} href="/liga/entrar">
            <KeyRound /> {!block && "Tem um convite?"}{" "}
            <span className="font-semibold text-brand">Entrar com código</span>
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Foto da liga (capa) ou, sem foto, a letra num quadrado com a cor dela (L laranja, J roxa…). */
export function LeagueBadge({ league, size = "sm" }: { league: League; size?: "sm" | "lg" | "xl" }) {
  const box =
    size === "xl"
      ? "size-14 rounded-xl text-2xl"
      : size === "lg"
        ? "size-10 rounded-[10px] text-lg"
        : "size-8 rounded-lg text-sm";
  if (league.logoUrl)
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={league.logoUrl} alt="" aria-hidden className={cn("shrink-0 bg-surface-3 object-cover", box)} />
    );
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center bg-gradient-to-br font-extrabold text-white",
        leagueColor(league.slug),
        box,
      )}
    >
      {leagueShortName(league.name).charAt(0).toUpperCase()}
    </span>
  );
}
