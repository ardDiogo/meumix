"use client";

import { Clock, Crown, Loader2, Play, RotateCcw, Search, Trash2, UserPlus, UserX } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { setCaptains, startDraft } from "@/app/(app)/draft/actions";
import { updateScheduleTimes } from "@/app/(app)/admin/actions";
import {
  addPlayerToMix,
  removeRegistration,
  resetRegistrations,
  type ActionResult,
} from "@/app/(app)/inscricoes/actions";
import { cn } from "@/lib/utils";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogTrigger } from "../ui/dialog";
import { Input } from "../ui/input";

function useAction() {
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<ActionResult>) =>
    start(async () => {
      const r = await fn();
      if (r.ok) toast.success(r.message);
      else toast.error(r.message);
    });
  return [pending, run] as const;
}

export function ResetButton({ scheduleId, date }: { scheduleId: string; date: string }) {
  const [pending, run] = useAction();
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-loss hover:text-loss"
      disabled={pending}
      onClick={() => {
        if (confirm("Remover TODAS as inscrições deste mix?")) run(() => resetRegistrations(scheduleId, date));
      }}
    >
      {pending ? <Loader2 className="animate-spin" /> : <RotateCcw />} Reiniciar
    </Button>
  );
}

export function RemoveButton({
  registrationId,
  name,
  noShow = true,
}: {
  registrationId: string;
  name: string;
  /** Regra "não compareceu" ligada: oferece remover com 2 faltas. */
  noShow?: boolean;
}) {
  const [pending, run] = useAction();
  const [open, setOpen] = useState(false);
  const remove = (noShow: boolean) =>
    run(async () => {
      const r = await removeRegistration(registrationId, noShow);
      setOpen(false);
      return r;
    });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted hover:text-loss"
          disabled={pending}
          aria-label={`Remover ${name}`}
        >
          {pending ? <Loader2 className="animate-spin" /> : <Trash2 />}
        </Button>
      </DialogTrigger>
      <DialogContent
        title={`Remover ${name} da lista?`}
        description={
          noShow
            ? "Se ele não compareceu, marque como falta: são 2 faltas, e ele fica só como reserva nos próximos 2 mixes da liga."
            : "Ele sai da lista e o primeiro reserva sobe."
        }
      >
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" disabled={pending} onClick={() => remove(false)}>
            <Trash2 /> {noShow ? "Só remover" : "Remover"}
          </Button>
          {noShow && (
            <Button variant="danger" disabled={pending} onClick={() => remove(true)}>
              {pending ? <Loader2 className="animate-spin" /> : <UserX />} Não compareceu (2 faltas)
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function StartDraftButton({ scheduleId, date }: { scheduleId: string; date: string }) {
  const [pending, run] = useAction();
  return (
    <Button
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() => {
        if (confirm("Iniciar a seleção de equipes agora? Os votos de capitão serão encerrados."))
          run(() => startDraft(scheduleId, date));
      }}
    >
      {pending ? <Loader2 className="animate-spin" /> : <Play />} Iniciar seleção
    </Button>
  );
}

/** Super admin: inclui um jogador cadastrado escolhendo na lista. */
export function AddPlayerButton({
  scheduleId,
  date,
  players,
}: {
  scheduleId: string;
  date: string;
  players: { id: string; name: string; avatarUrl: string | null }[];
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [query, setQuery] = useState("");
  // Marcados na ordem do clique: entram na lista nessa ordem.
  const [picked, setPicked] = useState<string[]>([]);
  const [done, setDone] = useState<string[]>([]);
  const q = query.trim().toLowerCase();
  const shown = (q ? players.filter((p) => p.name.toLowerCase().includes(q)) : players).filter(
    (p) => !done.includes(p.id),
  );
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "Jogador";
  const toggle = (id: string) => setPicked((l) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]));
  const add = () => {
    if (!picked.length) return;
    const names = picked.map(nameOf);
    if (!confirm(`Incluir na lista do mix, nesta ordem?\n\n${names.map((n, i) => `${i + 1}. ${n}`).join("\n")}`))
      return;
    start(async () => {
      // Um de cada vez, na ordem marcada (cada um entra no fim da lista).
      const ok: string[] = [];
      for (const id of picked) {
        const r = await addPlayerToMix(scheduleId, date, id);
        if (r.ok) {
          ok.push(id);
          if (picked.length === 1) toast.success(r.message);
        } else toast.error(`${nameOf(id)}: ${r.message}`);
      }
      if (picked.length > 1 && ok.length)
        toast.success(`${ok.length} ${ok.length > 1 ? "jogadores incluídos" : "jogador incluído"} na lista.`);
      setDone((d) => [...d, ...ok]);
      setPicked((l) => l.filter((id) => !ok.includes(id)));
      if (ok.length === picked.length) setOpen(false);
    });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) {
          setPicked([]);
          setQuery("");
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <UserPlus /> Incluir jogador
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Incluir jogadores"
        description="Marque um ou mais. Entram no fim da lista, na ordem em que foram marcados."
      >
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Buscar jogador"
            aria-label="Buscar jogador"
            className="pl-8"
          />
        </div>
        <ul className="mt-3 max-h-80 space-y-0.5 overflow-y-auto">
          {shown.map((p) => {
            const slot = picked.indexOf(p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  disabled={pending}
                  aria-pressed={slot >= 0}
                  onClick={() => toggle(p.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm disabled:opacity-60",
                    slot >= 0 ? "border-brand bg-brand/12" : "border-transparent hover:bg-surface-2",
                  )}
                >
                  <Avatar name={p.name} src={p.avatarUrl} size="xs" />
                  <span className="flex-1 truncate font-medium">{p.name}</span>
                  {slot >= 0 ? (
                    <span className="flex size-5 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-brand-fg tabular">
                      {slot + 1}
                    </span>
                  ) : (
                    <UserPlus className="size-4 text-muted" />
                  )}
                </button>
              </li>
            );
          })}
          {!shown.length && <li className="px-2 py-4 text-center text-sm text-muted">Nenhum jogador encontrado.</li>}
        </ul>
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-border pt-3">
          <span className="text-sm text-muted">
            {picked.length ? `${picked.length} marcado${picked.length > 1 ? "s" : ""}` : "Nenhum marcado"}
          </span>
          <div className="flex gap-2">
            {picked.length > 0 && (
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => setPicked([])}>
                Limpar
              </Button>
            )}
            <Button variant="primary" size="sm" disabled={pending || !picked.length} onClick={add}>
              {pending ? <Loader2 className="animate-spin" /> : <UserPlus />}
              {picked.length > 1 ? `Incluir ${picked.length}` : "Incluir"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Super admin: escolhe os 2 capitães na mão (recomeça a seleção do PPT). */
export function SetCaptainsButton({
  scheduleId,
  date,
  players,
  current,
  hasDraft,
}: {
  scheduleId: string;
  date: string;
  players: { id: string; name: string; avatarUrl: string | null }[];
  current: string[];
  hasDraft: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>(current);
  const [pending, start] = useTransition();
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "Jogador";
  const toggle = (id: string) =>
    setPicked((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 2 ? [...prev, id] : [prev[1]!, id],
    );
  const save = () => {
    const [a, b] = picked;
    if (!a || !b) return;
    const warn = hasDraft ? "\n\nA seleção atual (PPT, picks e bolão) será desfeita." : "";
    if (!confirm(`Definir ${nameOf(a)} × ${nameOf(b)} como capitães?${warn}`)) return;
    start(async () => {
      const r = await setCaptains(scheduleId, date, a, b);
      if (r.ok) {
        toast.success(r.message);
        setOpen(false);
      } else toast.error(r.message);
    });
  };
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setPicked(current);
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Crown /> Definir capitães
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Definir capitães"
        description="Escolha 2 classificados. A seleção recomeça do pedra-papel-tesoura com eles."
      >
        <ul className="grid max-h-80 grid-cols-2 gap-1.5 overflow-y-auto">
          {players.map((p) => {
            const slot = picked.indexOf(p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={slot >= 0}
                  onClick={() => toggle(p.id)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-sm transition-colors",
                    slot >= 0 ? "border-brand bg-brand/12 font-semibold" : "border-border hover:bg-surface-2",
                  )}
                >
                  <Avatar name={p.name} src={p.avatarUrl} size="xs" />
                  <span className="flex-1 truncate">{p.name}</span>
                  {slot >= 0 && <Crown className="size-4 text-brand" aria-label={`Capitão ${slot ? "B" : "A"}`} />}
                </button>
              </li>
            );
          })}
        </ul>
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="truncate text-sm text-muted">
            {picked.length === 2 ? `${nameOf(picked[0]!)} × ${nameOf(picked[1]!)}` : `${picked.length}/2 escolhidos`}
          </span>
          <Button size="sm" disabled={picked.length !== 2 || pending} onClick={save}>
            {pending ? <Loader2 className="animate-spin" /> : <Crown />} Confirmar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Admin (da liga ou super admin): ajusta o horário do mix e o da abertura das inscrições.
 * Vale para a agenda toda (este mix e os próximos, se for semanal).
 */
export function AdjustTimeButton({
  scheduleId,
  eventTime,
  registrationOpensAt,
  weekly,
}: {
  scheduleId: string;
  eventTime: string;
  registrationOpensAt: string;
  weekly: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [mix, setMix] = useState(eventTime);
  const [opens, setOpens] = useState(registrationOpensAt);
  const [pending, start] = useTransition();
  const save = () =>
    start(async () => {
      const r = await updateScheduleTimes(scheduleId, mix, opens);
      if (r.ok) {
        toast.success(r.message);
        setOpen(false);
      } else toast.error(r.message);
    });
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) {
          setMix(eventTime);
          setOpens(registrationOpensAt);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm">
          <Clock /> Ajustar horário
        </Button>
      </DialogTrigger>
      <DialogContent
        title="Ajustar horário"
        description={
          weekly ? "Vale para este mix e para os próximos desta agenda (toda semana)." : "Vale para este mix."
        }
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Abertura das inscrições</span>
              <Input type="time" required value={opens} onChange={(e) => setOpens(e.target.value)} />
            </label>
            <label className="space-y-1.5 text-sm">
              <span className="font-medium">Horário do mix</span>
              <Input type="time" required value={mix} onChange={(e) => setMix(e.target.value)} />
            </label>
          </div>
          <p className="text-xs text-muted">
            As inscrições precisam abrir antes do horário do mix. Horário de Brasília.
          </p>
          <div className="flex justify-end gap-2 border-t border-border pt-3">
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setOpen(false)}>
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              disabled={pending || (mix === eventTime && opens === registrationOpensAt)}
            >
              {pending ? <Loader2 className="animate-spin" /> : <Clock />} Salvar
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
