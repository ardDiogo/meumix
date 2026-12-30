"use client";

import {
  Camera,
  Check,
  ChevronDown,
  Copy,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  UserMinus,
  X,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import {
  createLeague,
  deleteLeague,
  leagueInvite,
  regenerateLeagueCode,
  renameLeague,
  setLeagueAdmin,
  setLeagueMember,
  setLeagueLogo,
  setLeagueStarter,
  setStarterDelay,
} from "@/app/(app)/liga/actions";
import { squareImage } from "@/lib/image-client";
import { LeagueBadge } from "../layout/community-switcher";
import { leagueDayLabel } from "@/lib/league";
import { cn } from "@/lib/utils";
import type { CommunityLeague, CommunityPlayer } from "@/services/league";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import { Input, Select } from "../ui/input";

/** Atrasos oferecidos para quem não é titular (minutos). */
const DELAYS = [0, 30, 60, 120, 180, 240, 300, 360, 480];
const delayLabel = (m: number) =>
  m === 0 ? "junto (desligado)" : m < 60 || m % 60 ? `${m} min depois` : `${m / 60}h depois`;

const WEEKDAY = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
type Result = { ok: boolean; message: string };

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<Result>, confirmText?: string) => {
    if (confirmText && !confirm(confirmText)) return;
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
      router.refresh();
    });
  };
  return [pending, run] as const;
}

const copy = (text: string, msg: string) =>
  navigator.clipboard
    .writeText(text)
    .then(() => toast.success(msg))
    .catch(() => toast.error("Não foi possível copiar."));

/** Ligas do sistema: números, convite, excluir (vazia) e criar. */
export function CommunityLeagues({
  leagues,
  players,
  viewerId,
}: {
  leagues: CommunityLeague[];
  players: CommunityPlayer[];
  viewerId: string;
}) {
  const [pending, run] = useRun();
  const [name, setName] = useState("");
  const [day, setDay] = useState("");
  return (
    <div className="space-y-4">
      <form
        className="flex flex-wrap items-center gap-2 rounded-lg border border-dashed border-border-strong p-3"
        onSubmit={(e) => {
          e.preventDefault();
          run(() => createLeague(name, day === "" ? null : Number(day)));
          setName("");
          setDay("");
        }}
      >
        <span className="text-sm font-medium">Nova liga</span>
        <Input
          aria-label="Nome da nova liga"
          placeholder="Ex.: Mix de Quarta"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
          className="h-9 w-56"
        />
        <Select aria-label="Dia do mix" className="h-9 w-36" value={day} onChange={(e) => setDay(e.target.value)}>
          <option value="">Sem dia fixo</option>
          {WEEKDAY.map((d, i) => (
            <option key={d} value={i}>
              {d}
            </option>
          ))}
        </Select>
        <Button type="submit" size="sm" variant="primary" disabled={pending || name.trim().length < 3}>
          {pending ? <Loader2 className="animate-spin" /> : <Plus />} Criar liga
        </Button>
      </form>
      <ul className="grid items-start gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {leagues.map((l) => (
          <li key={l.id} className="rounded-lg border border-border bg-surface p-4">
            <div className="flex items-start gap-3">
              <label
                className="group relative shrink-0 cursor-pointer rounded-xl focus-within:ring-2 focus-within:ring-brand"
                title={l.logoUrl ? "Trocar a foto da liga" : "Colocar uma foto na liga"}
              >
                <LeagueBadge league={l} size="xl" />
                <span className="absolute inset-0 grid place-items-center rounded-xl bg-black/55 opacity-0 transition-opacity group-hover:opacity-100">
                  <Camera className="size-5 text-white" />
                </span>
                <span className="absolute -right-1 -bottom-1 grid size-5 place-items-center rounded-full border border-border bg-surface-2">
                  <Camera className="size-3 text-muted" />
                </span>
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  aria-label={`Foto do ${l.name}`}
                  disabled={pending}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    try {
                      const img = await squareImage(file);
                      run(() => setLeagueLogo(l.id, img));
                    } catch {
                      toast.error("Não foi possível ler a imagem.");
                    }
                  }}
                />
              </label>
              <div className="min-w-0 flex-1">
                <LeagueName league={l} />
                <div className="text-xs text-muted">{leagueDayLabel(l.weekday) ?? "Sem dia fixo"}</div>
                {l.logoUrl && (
                  <button
                    type="button"
                    disabled={pending}
                    className="mt-0.5 text-[11px] text-subtle hover:text-loss"
                    onClick={() => run(() => setLeagueLogo(l.id, null), `Tirar a foto do ${l.name}?`)}
                  >
                    Tirar foto
                  </button>
                )}
              </div>
              {l.slug !== "principal" && l.mixes === 0 && l.schedules === 0 && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="px-2 text-loss"
                  disabled={pending}
                  aria-label={`Excluir ${l.name}`}
                  title="Excluir liga (só ligas sem mixes)"
                  onClick={() => run(() => deleteLeague(l.id), `Excluir a liga ${l.name}? Os membros saem dela.`)}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
            <dl className="mt-3 grid grid-cols-4 gap-2 text-center">
              {[
                ["Membros", l.members],
                ["Admins", l.admins],
                ["Titulares", l.starters],
                ["Mixes", l.mixes],
              ].map(([label, value]) => (
                <div key={label} className="rounded-md bg-surface-2/60 py-1.5">
                  <dt className="text-[10px] font-semibold tracking-wider text-muted uppercase">{label}</dt>
                  <dd className="font-display text-lg font-bold tabular">{value}</dd>
                </div>
              ))}
            </dl>
            <label className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span className="flex items-center gap-1.5">
                <Star className="size-3.5 text-draw" aria-hidden /> Quem não é titular se inscreve
              </span>
              <Select
                aria-label={`Atraso de quem não é titular no ${l.name}`}
                className="h-8 w-40 text-xs"
                disabled={pending}
                value={String(l.starterDelayMinutes)}
                onChange={(e) => {
                  const minutes = Number(e.target.value);
                  run(
                    () => setStarterDelay(minutes, l.id),
                    minutes && !l.starters
                      ? `Nenhum titular marcado no ${l.name}: TODOS vão esperar o atraso. Continuar?`
                      : undefined,
                  );
                }}
              >
                {[...new Set([...DELAYS, l.starterDelayMinutes])]
                  .sort((a, b) => a - b)
                  .map((m) => (
                    <option key={m} value={m}>
                      {delayLabel(m)}
                    </option>
                  ))}
              </Select>
            </label>
            <InviteRow leagueId={l.id} />
            <LeaguePlayers league={l} players={players} viewerId={viewerId} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Convite de uma liga: carrega o código ao pedir, copia o link e gera outro. */
function InviteRow({ leagueId }: { leagueId: string }) {
  const [code, setCode] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const load = (fn: () => Promise<Result & { code?: string }>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) {
        setCode(r.code ?? null);
        if (r.message) toast.success(r.message);
      } else toast.error(r.message);
    });
  const link = code ? `${window.location.origin}/liga/entrar?codigo=${code}` : "";
  return (
    <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border pt-3">
      {code ? (
        <>
          <span className="flex items-center gap-1.5 font-display text-sm font-bold tracking-[0.25em] text-brand">
            <KeyRound className="size-3.5 text-subtle" />
            {code}
          </span>
          <div className="ml-auto flex">
            <Button
              variant="ghost"
              size="sm"
              className="px-2"
              title="Copiar link"
              onClick={() => copy(link, "Link copiado.")}
            >
              <Link2 />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="px-2"
              title="Copiar código"
              onClick={() => copy(code, "Código copiado.")}
            >
              <Copy />
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="px-2"
              disabled={pending}
              title="Gerar outro código"
              onClick={() =>
                confirm("Gerar outro código? O atual deixa de valer.") && load(() => regenerateLeagueCode(leagueId))
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : "↻"}
            </Button>
          </div>
        </>
      ) : (
        <Button variant="outline" size="sm" disabled={pending} onClick={() => load(() => leagueInvite(leagueId))}>
          {pending ? <Loader2 className="animate-spin" /> : <KeyRound />} Ver convite
        </Button>
      )}
    </div>
  );
}

/** Nome da liga, com lápis para renomear ali mesmo. */
function LeagueName({ league }: { league: CommunityLeague }) {
  const [pending, run] = useRun();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(league.name);
  const clean = name.replace(/\s+/g, " ").trim();
  const valid = clean.length >= 3 && clean.length <= 40;
  if (!editing) {
    return (
      <div className="flex min-w-0 items-center gap-1">
        <span className="truncate font-semibold">{league.name}</span>
        <button
          type="button"
          className="shrink-0 rounded p-1 text-subtle hover:bg-surface-2 hover:text-fg"
          aria-label={`Renomear ${league.name}`}
          title="Renomear"
          onClick={() => {
            setName(league.name);
            setEditing(true);
          }}
        >
          <Pencil className="size-3.5" />
        </button>
      </div>
    );
  }
  return (
    <form
      className="flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (clean === league.name) return setEditing(false);
        run(() => renameLeague(league.id, clean));
        setEditing(false);
      }}
    >
      <Input
        aria-label={`Novo nome do ${league.name}`}
        value={name}
        maxLength={40}
        autoFocus
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && setEditing(false)}
        className="h-8 min-w-0 flex-1 text-sm"
      />
      <Button
        type="submit"
        size="sm"
        variant="primary"
        className="h-8 px-2"
        disabled={pending || !valid}
        aria-label="Salvar nome"
      >
        {pending ? <Loader2 className="animate-spin" /> : <Check />}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-8 px-2"
        aria-label="Cancelar"
        onClick={() => setEditing(false)}
      >
        <X />
      </Button>
    </form>
  );
}

type MemberFilter = "todos" | "titulares" | "reservas" | "admins";
const MEMBER_FILTERS: [MemberFilter, string][] = [
  ["todos", "Todos"],
  ["titulares", "Titulares"],
  ["reservas", "Reservas"],
  ["admins", "Admins"],
];

/** Jogadores da liga, dentro do card: admins, titulares, remover e incluir. */
function LeaguePlayers({
  league: l,
  players,
  viewerId,
}: {
  league: CommunityLeague;
  players: CommunityPlayer[];
  viewerId: string;
}) {
  const [pending, run] = useRun();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<MemberFilter>("todos");
  const [adding, setAdding] = useState("");
  const norm = (s: string) =>
    s
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase();
  const members = players.filter((p) => p.leagues[l.id]);
  const others = players.filter((p) => !p.leagues[l.id]);
  const inFilter = (p: (typeof members)[number], f: MemberFilter) =>
    f === "todos" ||
    (f === "titulares" && !!p.starters[l.id]) ||
    (f === "reservas" && !p.starters[l.id]) ||
    (f === "admins" && p.leagues[l.id] === "admin");
  const shown = members.filter((p) => inFilter(p, filter) && norm(p.name).includes(norm(query.trim())));
  const btn = "flex size-7 shrink-0 items-center justify-center rounded-md border transition-colors";
  return (
    <div className="mt-3 border-t border-border pt-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between gap-2 rounded-md px-1 py-1 text-sm font-medium hover:bg-surface-2"
      >
        <span>
          Jogadores <span className="text-muted tabular">({members.length})</span>
        </span>
        <ChevronDown className={cn("size-4 text-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          <form
            className="flex items-center gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!adding) return;
              run(() => setLeagueMember(adding, true, l.id));
              setAdding("");
            }}
          >
            <Select
              aria-label={`Incluir jogador no ${l.name}`}
              className="h-8 min-w-0 flex-1 text-xs"
              value={adding}
              onChange={(e) => setAdding(e.target.value)}
            >
              <option value="">Incluir jogador… ({others.length})</option>
              {others.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {Object.keys(p.leagues).length === 0 ? " (sem liga)" : ""}
                </option>
              ))}
            </Select>
            <Button type="submit" size="sm" variant="outline" className="h-8" disabled={pending || !adding}>
              <Plus /> Incluir
            </Button>
          </form>
          <div role="group" aria-label={`Filtrar jogadores do ${l.name}`} className="flex flex-wrap gap-1">
            {MEMBER_FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors",
                  filter === key ? "border-brand/60 bg-brand/15 text-brand" : "border-border text-muted hover:text-fg",
                )}
              >
                {label} <span className="tabular opacity-70">{members.filter((p) => inFilter(p, key)).length}</span>
              </button>
            ))}
          </div>
          {members.length > 6 && (
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-subtle" />
              <Input
                aria-label={`Buscar jogador no ${l.name}`}
                placeholder="Buscar…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>
          )}
          <ul className="divide-y divide-border rounded-md border border-border">
            {shown.map((p) => {
              const role = p.leagues[l.id]!;
              const starter = !!p.starters[l.id];
              return (
                <li key={p.id} className="flex items-center gap-2 px-2 py-1.5">
                  <Avatar name={p.name} src={p.avatarUrl} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{p.name}</span>
                  <button
                    type="button"
                    disabled={pending || (p.id === viewerId && role === "admin")}
                    aria-pressed={role === "admin"}
                    aria-label={`${role === "admin" ? "Tirar admin" : "Tornar admin"}: ${p.name} no ${l.name}`}
                    title={role === "admin" ? "Admin da liga: clique para tirar" : "Tornar admin da liga"}
                    onClick={() => run(() => setLeagueAdmin(p.id, role !== "admin", l.id))}
                    className={cn(
                      btn,
                      role === "admin"
                        ? "border-brand/60 bg-brand/15 text-brand"
                        : "border-border text-subtle hover:text-fg",
                    )}
                  >
                    <ShieldCheck className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    aria-pressed={starter}
                    aria-label={`${starter ? "Tirar titular" : "Marcar titular"}: ${p.name} no ${l.name}`}
                    title={
                      starter
                        ? "Titular: entra na abertura. Clique para tirar"
                        : l.starterDelayMinutes
                          ? `Não titular: se inscreve ${delayLabel(l.starterDelayMinutes)}. Clique para marcar titular`
                          : "Marcar titular"
                    }
                    onClick={() => run(() => setLeagueStarter(p.id, !starter, l.id))}
                    className={cn(
                      btn,
                      starter ? "border-draw/60 bg-draw/15 text-draw" : "border-border text-subtle hover:text-fg",
                    )}
                  >
                    <Star className={cn("size-3.5", starter && "fill-current")} />
                  </button>
                  <button
                    type="button"
                    disabled={pending}
                    aria-label={`Remover ${p.name} do ${l.name}`}
                    title="Remover da liga (o histórico fica guardado)"
                    onClick={() =>
                      run(
                        () => setLeagueMember(p.id, false, l.id),
                        `Remover ${p.name} do ${l.name}? O histórico fica guardado.`,
                      )
                    }
                    className={cn(btn, "border-border text-subtle hover:border-loss/50 hover:text-loss")}
                  >
                    <UserMinus className="size-3.5" />
                  </button>
                </li>
              );
            })}
            {!shown.length && <li className="px-2 py-3 text-center text-xs text-muted">Ninguém encontrado.</li>}
          </ul>
          <p className="text-[11px] text-subtle">
            Escudo = admin da liga · estrela = titular · <UserMinus className="inline size-3" aria-hidden /> = remover
            (o histórico fica guardado; volta pelo convite).
          </p>
        </div>
      )}
    </div>
  );
}
