"use client";

import {
  Bell,
  BellOff,
  BellRing,
  ChevronDown,
  Copy,
  Eye,
  HelpCircle,
  KeyRound,
  Link2,
  Loader2,
  MoreHorizontal,
  Pencil,
  Search,
  ShieldMinus,
  ShieldPlus,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { setUserRole } from "@/app/(app)/admin/actions";
import {
  deleteUser,
  findUserIdByEmail,
  getConfirmLink,
  resetUserPassword,
  suggestPassword,
  updateUserData,
  updateUserElo,
  revealUserPii,
} from "@/app/(app)/admin/user-actions";
import { formatDate } from "@/lib/format";
import { ELO_CAP, initialEloFromGc, levelForElo } from "@/lib/levels";
import { cn } from "@/lib/utils";
import type { ManagedUser } from "@/services/admin-users";
import { ConfirmLinkBox } from "../players/confirm-link-box";
import { RankBadge } from "../players/rank-display";
import { useLevels, useRanks } from "../players/levels-context";
import { rankForElo } from "@/lib/ranks";
import { Avatar } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogContent } from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Input, Label, Select } from "../ui/input";
import { Table, TD, TH, THead, TR } from "../ui/table";

type Action = "edit" | "elo" | "password" | "link" | "role" | "delete";

/**
 * Gerenciamento de usuários (admin): editar dados e Steam, ELO, senha,
 * papel (só o super admin) e exclusão. O servidor confere a hierarquia de novo.
 */
const DAY = 86_400_000;
const ago = (iso: string | null | undefined, now: number) => {
  if (!iso) return null;
  const d = Math.floor((now - new Date(iso).getTime()) / DAY);
  return d <= 0 ? "hoje" : d === 1 ? "ontem" : d < 60 ? `há ${d} dias` : `há ${Math.round(d / 30)} meses`;
};

export function UsersTable({
  users,
  canManageAdmins,
  currentUserId,
  leagueName,
  lastMix = {},
  inLeague,
  now,
}: {
  users: ManagedUser[];
  canManageAdmins: boolean;
  currentUserId: string;
  /** Liga do topo (o ELO mostrado é o dela). */
  leagueName?: string | null;
  /** Data do último mix de cada jogador na liga. */
  lastMix?: Record<string, string>;
  /** Quem é membro da liga do topo (sem ligas: null). */
  inLeague?: string[] | null;
  now: number;
}) {
  const [open, setOpen] = useState<{ action: Action; user: ManagedUser } | null>(null);
  const close = () => setOpen(null);
  const [query, setQuery] = useState("");
  // Abre na liga escolhida no topo (dá para trocar para "Todos").
  const [filter, setFilter] = useState(inLeague ? "liga" : "");
  const members = inLeague ? new Set(inLeague) : null;
  const norm = (t: string) =>
    t
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "")
      .toLowerCase();
  const FILTERS: Record<string, { label: string; match: (u: ManagedUser) => boolean }> = {
    admins: { label: "Admins", match: (u) => u.isSuperAdmin || u.role === "admin" },
    jogadores: { label: "Jogadores", match: (u) => !u.isSuperAdmin && u.role !== "admin" },
    ...(members
      ? {
          liga: { label: `Na liga${leagueName ? ` (${leagueName})` : ""}`, match: (u) => members.has(u.id) },
          fora: { label: "Fora da liga", match: (u) => !members.has(u.id) },
        }
      : {}),
    semsteam: { label: "Sem Steam", match: (u) => !u.steamUrl },
    semavisos: { label: "Sem avisos no celular", match: (u) => !!u.push && !u.push.devices },
    nunca: { label: "Nunca jogou (na liga)", match: (u) => !lastMix[u.id] },
  };
  // Admin que não vê os e-mails (P-14): e-mail completo digitado na busca é procurado no servidor.
  const masked = users.some((u) => u.piiMasked);
  const emailQuery = masked && /^[^\s@•]+@[^\s@•]+\.[^\s@•]+$/.test(query.trim()) ? query.trim() : "";
  const [emailMatch, setEmailMatch] = useState<{ q: string; id: string | null } | null>(null);
  useEffect(() => {
    if (!emailQuery) return;
    let live = true;
    const t = setTimeout(() => {
      void findUserIdByEmail(emailQuery).then((id) => live && setEmailMatch({ q: emailQuery, id }));
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [emailQuery]);
  const matchedId = emailQuery && emailMatch?.q === emailQuery ? emailMatch.id : null;
  const shown = users.filter(
    (u) =>
      (!query || u.id === matchedId || norm(`${u.displayName} ${u.fullName ?? ""} ${u.email}`).includes(norm(query))) &&
      (!filter || FILTERS[filter]?.match(u)),
  );

  return (
    <>
      {users.some((u) => u.push) && (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border px-4 py-2 text-xs text-muted">
          <span className="flex items-center gap-1">
            <BellRing className="size-3.5 text-win" />
            {users.filter((u) => u.push?.devices && u.push.voting).length} recebem avisos de votação
          </span>
          <span className="flex items-center gap-1">
            <Bell className="size-3.5 text-amber-400" />
            {users.filter((u) => u.push?.devices && !u.push.voting).length} com o aviso de votação desligado
          </span>
          <span className="flex items-center gap-1">
            <BellOff className="size-3.5 text-subtle" />
            {users.filter((u) => u.push && !u.push.devices).length} sem avisos no celular
          </span>
          <span className="text-subtle">Passe o mouse no sino para ver os aparelhos e o último aviso.</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-3">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-subtle" />
          <Input
            aria-label="Buscar jogador"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar por nick, nome ou e-mail…"
            className="h-9 pl-9"
          />
        </div>
        <Select
          aria-label="Filtrar"
          className="h-9 w-auto text-sm"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">Todos ({users.length})</option>
          {Object.entries(FILTERS).map(([k, f]) => (
            <option key={k} value={k}>
              {f.label} ({users.filter(f.match).length})
            </option>
          ))}
        </Select>
        {(query || filter) && (
          <span className="text-xs text-muted">
            {shown.length} de {users.length}
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <Table>
          <THead>
            <TR>
              <TH className="min-w-56">Usuário</TH>
              <TH title="ELO na liga escolhida no topo">ELO{leagueName ? ` (${leagueName})` : ""}</TH>
              <TH title="Último mix jogado na liga">Último mix</TH>
              <TH>Steam</TH>
              <TH>Cadastro</TH>
              <TH>Papel</TH>
              <TH className="text-right">Ações</TH>
            </TR>
          </THead>
          <tbody>
            {!shown.length && (
              <TR>
                <TD colSpan={7} className="py-6 text-center text-muted">
                  Ninguém com esse filtro.
                </TD>
              </TR>
            )}
            {shown.map((u) => {
              const self = u.id === currentUserId;
              // Admins gerenciam jogadores; só o master mexe em administradores; o master só em si mesmo.
              const manageable = self || (!u.isSuperAdmin && (u.role !== "admin" || canManageAdmins));
              const act = (action: Action) => () => setOpen({ action, user: u });
              return (
                <TR key={u.id}>
                  <TD>
                    <div className="flex items-center gap-2.5">
                      <Avatar name={u.displayName} src={u.avatarUrl} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 font-medium">
                          {u.displayName}
                          <PushIcon push={u.push} />
                        </div>
                        <div className="truncate text-xs text-muted">
                          {u.piiMasked ? (
                            <>
                              {u.hasFullName && (
                                <>
                                  <Revealable userId={u.id} field="fullName" masked={u.fullName ?? ""} /> ·{" "}
                                </>
                              )}
                              <Revealable userId={u.id} field="email" masked={u.email} />
                            </>
                          ) : (
                            <>
                              {u.fullName ? `${u.fullName} · ` : ""}
                              {u.email}
                            </>
                          )}
                          {!u.emailConfirmed && <span className="ml-1 text-loss">(não confirmado)</span>}
                        </div>
                      </div>
                    </div>
                  </TD>
                  <TD>
                    <div className="flex items-center gap-1.5">
                      <RankBadge elo={u.elo} />
                      <span className="font-semibold tabular">{u.elo}</span>
                    </div>
                  </TD>
                  <TD className="text-sm whitespace-nowrap">
                    {lastMix[u.id] ? (
                      <span
                        className={cn(
                          now - new Date(lastMix[u.id]!).getTime() > 60 * DAY ? "text-subtle" : "text-muted",
                        )}
                        title={formatDate(lastMix[u.id]!)}
                      >
                        {ago(lastMix[u.id], now)}
                      </span>
                    ) : (
                      <span className="text-xs text-subtle">nunca</span>
                    )}
                  </TD>
                  <TD>
                    {u.steamUrl ? (
                      <a
                        href={u.steamUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs text-muted hover:text-brand"
                      >
                        Perfil ↗
                      </a>
                    ) : (
                      // Sem Steam: o admin precisa agir (foto e importação da GC dependem dela).
                      <button
                        type="button"
                        onClick={manageable ? act("edit") : undefined}
                        className="text-xs font-semibold whitespace-nowrap text-yellow-400 hover:underline"
                        title="Sem Steam vinculada: clique para vincular"
                      >
                        sem Steam
                      </button>
                    )}
                  </TD>
                  <TD className="text-muted">{formatDate(u.createdAt)}</TD>
                  <TD>
                    {u.isSuperAdmin ? (
                      <Badge variant="brand">Super admin</Badge>
                    ) : u.role === "admin" ? (
                      <Badge variant="brand">Administrador</Badge>
                    ) : (
                      <span className="text-sm text-muted">Jogador</span>
                    )}
                  </TD>
                  <TD>
                    {manageable && (
                      <div className="flex justify-end gap-1.5">
                        <IconButton label="Editar dados, Steam, Twitch e YouTube" onClick={act("edit")}>
                          <Pencil />
                        </IconButton>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label={`Mais ações para ${u.displayName}`}
                              title="Mais ações"
                              className="inline-flex size-8 items-center justify-center rounded-md border border-border text-muted transition-colors hover:border-border-strong hover:text-fg [&_svg]:size-4"
                            >
                              <MoreHorizontal />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={act("elo")}>
                              <TrendingUp /> Ajustar nível e ELO
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={act("password")}>
                              <KeyRound /> Redefinir senha
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={act("link")}>
                              <Link2 /> Link pessoal de confirmação
                            </DropdownMenuItem>
                            {canManageAdmins && !u.isSuperAdmin && (
                              <DropdownMenuItem onSelect={act("role")}>
                                {u.role === "admin" ? <ShieldMinus /> : <ShieldPlus />}
                                {u.role === "admin" ? "Remover administrador" : "Tornar administrador"}
                              </DropdownMenuItem>
                            )}
                            {!self && !u.isSuperAdmin && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onSelect={act("delete")}
                                  className="text-loss data-[highlighted]:bg-loss/15 [&_svg]:text-loss"
                                >
                                  <Trash2 /> Excluir conta
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    )}
                  </TD>
                </TR>
              );
            })}
          </tbody>
        </Table>
      </div>

      <Dialog open={!!open} onOpenChange={(o) => !o && close()}>
        {open?.action === "edit" && <EditDialog user={open.user} onDone={close} />}
        {open?.action === "elo" && <EloDialog user={open.user} onDone={close} />}
        {open?.action === "password" && <PasswordDialog user={open.user} onDone={close} />}
        {open?.action === "link" && (
          <DialogContent
            title="Link pessoal de confirmação"
            description={`Envie no privado de ${open.user.displayName}. Ao abrir uma vez, o celular fica lembrado e o link do grupo confirma presença sem login.`}
          >
            <ConfirmLinkBox name={open.user.displayName} load={(rotate) => getConfirmLink(open.user.id, rotate)} />
          </DialogContent>
        )}
        {open?.action === "role" && <RoleDialog user={open.user} onDone={close} />}
        {open?.action === "delete" && <DeleteDialog user={open.user} onDone={close} />}
      </Dialog>
    </>
  );
}

function IconButton({
  label,
  onClick,
  className,
  children,
}: {
  label: string;
  onClick: () => void;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-md border border-border text-muted transition-colors hover:border-border-strong hover:text-fg [&_svg]:size-4",
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Rodapé padrão: Cancelar + ação. */
function Footer({
  pending,
  label,
  onConfirm,
  disabled,
  danger,
}: {
  pending: boolean;
  label: string;
  onConfirm: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <div className="mt-5 flex justify-end gap-2">
      <DialogClose asChild>
        <Button variant="secondary" disabled={pending}>
          Cancelar
        </Button>
      </DialogClose>
      <Button variant={danger ? "danger" : "primary"} disabled={pending || disabled} onClick={onConfirm}>
        {pending && <Loader2 className="animate-spin" />} {label}
      </Button>
    </div>
  );
}

function useAction(onDone: () => void) {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean; message: string }>) =>
    start(async () => {
      let r: { ok: boolean; message: string };
      try {
        r = await fn();
      } catch {
        r = { ok: false, message: "Erro inesperado. Tente de novo." };
      }
      if (r.ok) {
        toast.success(r.message);
        onDone();
      } else toast.error(r.message);
    });
  return [pending, run] as const;
}

/**
 * E-mail ou nome completo mascarado (admin que não é o super; P-14), com o botão
 * para revelar. Cada revelação fica registrada no log de auditoria.
 */
function Revealable({ userId, field, masked }: { userId: string; field: "email" | "fullName"; masked: string }) {
  const [value, setValue] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (value !== null) return <span className="text-fg">{value || "—"}</span>;
  return (
    <span className="inline-flex items-center gap-1">
      {masked}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await revealUserPii(userId, field);
            if (r.ok) setValue(r.value ?? "");
            else toast.error(r.message);
          })
        }
        className="inline-flex items-center gap-0.5 rounded px-1 text-[11px] font-medium text-brand hover:bg-brand/10 disabled:opacity-50"
        title={`Revelar ${field === "email" ? "o e-mail" : "o nome completo"} (fica registrado no log)`}
      >
        {pending ? <Loader2 className="size-3 animate-spin" /> : <Eye className="size-3" />} Revelar
      </button>
    </span>
  );
}

function EditDialog({ user, onDone }: { user: ManagedUser; onDone: () => void }) {
  const [pending, run] = useAction(onDone);
  // P-14: com os dados mascarados, os campos começam vazios (vazio mantém o atual).
  const [form, setForm] = useState({
    nick: user.displayName,
    fullName: user.piiMasked ? "" : (user.fullName ?? ""),
    email: user.piiMasked ? "" : user.email,
    steam: user.steamUrl ?? "",
    twitch: user.twitchLogin ? `https://www.twitch.tv/${user.twitchLogin}` : "",
    youtube: user.youtubeUrl ?? "",
  });
  const field = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });
  return (
    <DialogContent title="Editar usuário" description="Atualize as informações do usuário.">
      <div className="space-y-3">
        <div>
          <Label htmlFor="edit-nick">Nick</Label>
          <Input id="edit-nick" maxLength={32} {...field("nick")} />
        </div>
        <div>
          <Label htmlFor="edit-name">Nome</Label>
          <Input
            id="edit-name"
            maxLength={80}
            placeholder={user.piiMasked ? (user.fullName ?? "Sem nome cadastrado") : undefined}
            {...field("fullName")}
          />
        </div>
        <div>
          <Label htmlFor="edit-email">E-mail</Label>
          <Input
            id="edit-email"
            type="email"
            disabled={user.isSuperAdmin}
            placeholder={user.piiMasked ? user.email : undefined}
            {...field("email")}
          />
          {user.piiMasked && (
            <p className="mt-1.5 text-xs text-subtle">
              Nome e e-mail aparecem mascarados. Deixe vazio para manter; digite para trocar.
            </p>
          )}
        </div>
        <div>
          <Label htmlFor="edit-steam">Link do perfil Steam</Label>
          <div className="flex items-center gap-2">
            <Avatar name={user.displayName} src={user.avatarUrl} size="sm" />
            <Input id="edit-steam" placeholder="https://steamcommunity.com/id/nick" {...field("steam")} />
          </div>
          <p className="mt-1.5 text-xs text-subtle">A foto é importada da Steam ao salvar. Deixe vazio para remover.</p>
        </div>
        <div>
          <Label htmlFor="edit-twitch">Canal da Twitch</Label>
          <Input id="edit-twitch" placeholder="https://www.twitch.tv/canal" {...field("twitch")} />
          <p className="mt-1.5 text-xs text-subtle">
            Para mostrar a live e as gravações dos mixes. Deixe vazio se não transmite.
          </p>
        </div>
        <div>
          <Label htmlFor="edit-youtube">Canal do YouTube</Label>
          <Input id="edit-youtube" placeholder="https://www.youtube.com/@canal" {...field("youtube")} />
          <p className="mt-1.5 text-xs text-subtle">
            @nome, link do canal ou de um vídeo dele. Deixe vazio se não transmite no YouTube.
          </p>
        </div>
      </div>
      <Footer pending={pending} label="Salvar alterações" onConfirm={() => run(() => updateUserData(user.id, form))} />
    </DialogContent>
  );
}

function EloDialog({ user, onDone }: { user: ManagedUser; onDone: () => void }) {
  const levels = useLevels();
  const [pending, run] = useAction(onDone);
  const [elo, setElo] = useState(user.elo);
  const [gc, setGc] = useState<number | null>(null);
  const [help, setHelp] = useState(false);
  const ranks = useRanks();
  // Com patentes ligadas, o resumo mostra a patente no lugar do nível.
  const tag = (e: number) => (ranks ? rankForElo(e, ranks).name : `Nível ${levelForElo(e, levels).level}`);
  const next = levelForElo(elo, levels);
  const valid = Number.isInteger(elo) && elo >= 0 && elo <= ELO_CAP;

  return (
    <DialogContent title="Editar nível e ELO" description={`Ajuste o nível e o ELO de ${user.displayName}.`}>
      <div className="space-y-4">
        <div>
          <Label htmlFor="elo-level">Nível</Label>
          <Select
            id="elo-level"
            value={next.level}
            onChange={(e) => {
              const l = levels.find((x) => x.level === Number(e.target.value));
              if (l) setElo(l.min);
            }}
          >
            {levels.map((l) => (
              <option key={l.level} value={l.level}>
                Nível {l.level} ({l.min} – {l.max} ELO)
              </option>
            ))}
          </Select>
        </div>
        <div>
          <div className="mb-1.5 flex items-center justify-between text-sm">
            <Label htmlFor="elo-value" className="mb-0">
              ELO
            </Label>
            <span className="text-xs text-muted tabular">
              Faixa: {next.min} – {next.max}
            </span>
          </div>
          <input
            type="range"
            aria-label="ELO dentro da faixa do nível"
            min={next.min}
            max={next.max}
            value={Math.min(Math.max(elo, next.min), next.max)}
            onChange={(e) => setElo(Number(e.target.value))}
            className="w-full accent-brand"
          />
          <div className="mt-2 flex items-center gap-2">
            <Input
              id="elo-value"
              type="number"
              inputMode="numeric"
              min={0}
              max={ELO_CAP}
              value={Number.isNaN(elo) ? "" : elo}
              onChange={(e) => setElo(e.target.value === "" ? NaN : Math.round(Number(e.target.value)))}
              className="w-28 tabular"
            />
            <span className="text-sm text-muted">ELO</span>
          </div>
        </div>

        <div className="border-t border-border pt-3">
          <button
            type="button"
            onClick={() => setHelp((h) => !h)}
            className="flex w-full items-center justify-between text-sm font-medium"
            aria-expanded={help}
          >
            <span className="flex items-center gap-2">
              <HelpCircle className="size-4 text-muted" /> Ajuda: converter do nível GC
            </span>
            <span className="flex items-center gap-1 text-xs text-muted">
              {help ? "Ocultar" : "Mostrar"} <ChevronDown className={cn("size-3.5", help && "rotate-180")} />
            </span>
          </button>
          {help && (
            <div className="mt-3 flex items-center gap-2">
              <Select
                aria-label="Nível na Gamers Club"
                value={gc ?? ""}
                onChange={(e) => {
                  const g = Number(e.target.value);
                  setGc(g);
                  setElo(initialEloFromGc(g));
                }}
                className="w-40"
              >
                <option value="" disabled>
                  Nível GC…
                </option>
                {Array.from({ length: 21 }, (_, g) => (
                  <option key={g} value={g}>
                    GC {g}
                  </option>
                ))}
              </Select>
              <span className="text-xs text-muted">
                {gc != null ? `GC ${gc} → ${initialEloFromGc(gc)} ELO` : "Escolha o nível da GC do jogador."}
              </span>
            </div>
          )}
        </div>

        <div className="rounded-md bg-surface-2 px-3 py-2 text-sm">
          <div>
            Valores atuais:{" "}
            <span className="font-semibold">
              {tag(user.elo)} | {user.elo} ELO
            </span>
          </div>
          <div>
            Novos valores:{" "}
            <span className="font-semibold text-brand">
              {valid ? `${tag(elo)} | ${elo} ELO` : `ELO de 0 a ${ELO_CAP}`}
            </span>
          </div>
          {user.mixesPlayed > 0 && (
            <p className="mt-1 text-xs text-subtle">
              Este jogador já tem partidas; o ajuste fica registrado no histórico de ELO.
            </p>
          )}
        </div>
      </div>
      <Footer
        pending={pending}
        label="Salvar alterações"
        disabled={!valid || (elo === user.elo && gc == null)}
        onConfirm={() => run(() => updateUserElo(user.id, elo, gc))}
      />
    </DialogContent>
  );
}

function PasswordDialog({ user, onDone }: { user: ManagedUser; onDone: () => void }) {
  const [pending, run] = useAction(onDone);
  const [password, setPassword] = useState("");
  const [generating, startGen] = useTransition();
  return (
    <DialogContent title="Resetar senha do usuário">
      <p className="text-sm text-muted">
        A senha de <span className="font-semibold text-fg">{user.displayName}</span> será trocada pela senha abaixo.
        Envie a nova senha ao jogador em particular; ele pode trocá-la em “Alterar senha”, no menu do usuário.
      </p>
      <div className="mt-4">
        <Label htmlFor="reset-password">Nova senha (mín. 8 caracteres)</Label>
        <div className="flex gap-2">
          <Input
            id="reset-password"
            value={password}
            autoComplete="off"
            onChange={(e) => setPassword(e.target.value)}
            className="font-mono"
          />
          <Button
            variant="secondary"
            disabled={generating}
            onClick={() => startGen(async () => setPassword(await suggestPassword()))}
          >
            Gerar
          </Button>
          <Button
            variant="secondary"
            aria-label="Copiar senha"
            disabled={!password}
            onClick={() => {
              void navigator.clipboard?.writeText(password).then(() => toast.success("Senha copiada."));
            }}
          >
            <Copy />
          </Button>
        </div>
      </div>
      <Footer
        pending={pending}
        label="Sim, resetar senha"
        disabled={password.length < 8}
        onConfirm={() => run(() => resetUserPassword(user.id, password))}
      />
    </DialogContent>
  );
}

function RoleDialog({ user, onDone }: { user: ManagedUser; onDone: () => void }) {
  const [pending, run] = useAction(onDone);
  const promote = user.role !== "admin";
  return (
    <DialogContent title={promote ? "Tornar administrador" : "Remover administrador"}>
      <p className="text-sm text-muted">
        {promote ? (
          <>
            <span className="font-semibold text-fg">{user.displayName}</span> poderá criar e finalizar mixes, gerenciar
            mapas e jogadores.
          </>
        ) : (
          <>
            <span className="font-semibold text-fg">{user.displayName}</span> volta a ser jogador e perde o acesso ao
            painel administrativo.
          </>
        )}
      </p>
      {promote && !user.emailConfirmed && (
        <p className="mt-2 text-sm text-loss">O usuário precisa confirmar o e-mail primeiro.</p>
      )}
      <Footer
        pending={pending}
        label={promote ? "Tornar admin" : "Remover admin"}
        disabled={promote && !user.emailConfirmed}
        onConfirm={() => run(() => setUserRole(user.id, promote ? "admin" : "user"))}
      />
    </DialogContent>
  );
}

function DeleteDialog({ user, onDone }: { user: ManagedUser; onDone: () => void }) {
  const [pending, run] = useAction(onDone);
  const [confirmText, setConfirmText] = useState("");
  return (
    <DialogContent title="Excluir usuário">
      <p className="text-sm text-muted">
        A conta de <span className="font-semibold text-fg">{user.displayName}</span> ({user.email}) será excluída
        permanentemente, junto com inscrições, votos, clipes, insígnias e punições. Nas partidas já jogadas, o nick vira
        “Jogador removido” (os resultados dos outros não mudam).
      </p>
      <div className="mt-4">
        <Label htmlFor="delete-confirm">
          Digite <span className="font-semibold text-fg">{user.displayName}</span> para confirmar
        </Label>
        <Input
          id="delete-confirm"
          value={confirmText}
          autoComplete="off"
          onChange={(e) => setConfirmText(e.target.value)}
        />
      </div>
      <Footer
        pending={pending}
        danger
        label="Excluir usuário"
        disabled={confirmText.trim() !== user.displayName}
        onConfirm={() => run(() => deleteUser(user.id))}
      />
    </DialogContent>
  );
}

/**
 * Avisos no celular do jogador: verde = recebe (aviso de votação ligado); amarelo = ativou,
 * mas desligou o aviso de votação; apagado = não ativou (não recebe nada).
 */
function PushIcon({ push }: { push: ManagedUser["push"] }) {
  if (!push) return null;
  const last = push.lastSentAt
    ? new Date(push.lastSentAt).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Sao_Paulo",
      })
    : null;
  if (!push.devices) {
    return (
      <span title="Não ativou os avisos no celular: não recebe nada" aria-label="Sem avisos no celular">
        <BellOff className="size-3.5 text-subtle" />
      </span>
    );
  }
  const title = [
    `${push.devices} ${push.devices === 1 ? "aparelho" : "aparelhos"} com avisos (${push.kinds.join(", ")})`,
    push.voting ? "aviso de votação ligado" : "aviso de votação DESLIGADO",
    last ? `último aviso entregue: ${last}` : "nenhum aviso entregue ainda",
  ].join(" · ");
  return push.voting ? (
    <span title={title} aria-label={`Recebe avisos: ${title}`} className="flex items-center gap-0.5 text-win">
      <BellRing className="size-3.5" />
      {push.devices > 1 && <span className="text-[10px] font-semibold">{push.devices}</span>}
    </span>
  ) : (
    <span
      title={title}
      aria-label={`Avisos sem votação: ${title}`}
      className="flex items-center gap-0.5 text-amber-400"
    >
      <Bell className="size-3.5" />
      {push.devices > 1 && <span className="text-[10px] font-semibold">{push.devices}</span>}
    </span>
  );
}
