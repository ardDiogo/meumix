"use client";

import { Loader2, ShieldAlert, Undo2 } from "lucide-react";
import { useActionState, useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { createManualSuspension, endSuspension, type ManualSuspensionState } from "@/app/(app)/admin/actions";
import { formatDate } from "@/lib/format";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader } from "../ui/card";
import { Input, Label, Select } from "../ui/input";

export interface ManualSuspensionLeague {
  id: string;
  name: string;
  members: { id: string; name: string }[];
}

export interface ManualSuspensionItem {
  id: number;
  userName: string;
  league: string;
  left: number;
  since: string;
}

/** Super admin: suspende à mão (1 ou 2 mixes só como reserva) e remove. */
export function ManualSuspensionPanel({
  leagues,
  active,
  defaultLeagueId,
}: {
  leagues: ManualSuspensionLeague[];
  active: ManualSuspensionItem[];
  defaultLeagueId?: string;
}) {
  const [state, action, pending] = useActionState<ManualSuspensionState, FormData>(createManualSuspension, {
    status: "idle",
  });
  const [leagueId, setLeagueId] = useState(leagues.find((l) => l.id === defaultLeagueId)?.id ?? leagues[0]?.id ?? "");
  const [removing, start] = useTransition();
  useEffect(() => {
    if (state.status === "saved") toast.success(state.message);
  }, [state]);
  const members = leagues.find((l) => l.id === leagueId)?.members ?? [];

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_24rem]">
      <Card className="self-start">
        <CardHeader
          title="Suspensões manuais"
          description="Aplicadas pelo super admin: o jogador se inscreve, mas só entra como reserva. Só o super admin pode remover."
        />
        {active.length ? (
          <ul className="divide-y divide-border">
            {active.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 font-medium">
                    <ShieldAlert className="size-4 text-loss" aria-hidden /> {s.userName}
                  </div>
                  <div className="text-xs text-muted">
                    {s.league} · só reserva por mais {s.left} {s.left === 1 ? "mix" : "mixes"} · desde{" "}
                    {formatDate(s.since)}
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={removing}
                  onClick={() =>
                    confirm(`Remover a suspensão de ${s.userName}?`) &&
                    start(async () => {
                      const r = await endSuspension(s.id);
                      if (r.ok) toast.success(r.message);
                      else toast.error(r.message);
                    })
                  }
                >
                  {removing ? <Loader2 className="animate-spin" /> : <Undo2 />} Remover
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-4 py-4 text-sm text-muted">Nenhuma suspensão manual ativa.</p>
        )}
      </Card>

      <Card className="self-start">
        <CardHeader title="Suspender jogador" description="Somente o super admin pode aplicar." />
        <CardContent>
          <form action={action} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="ms-league">Liga</Label>
              <Select id="ms-league" name="league_id" value={leagueId} onChange={(e) => setLeagueId(e.target.value)}>
                {leagues.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-user">Jogador</Label>
              <Select id="ms-user" name="user_id" key={leagueId} defaultValue="" required>
                <option value="" disabled>
                  Selecione...
                </option>
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-mixes">Suspensão</Label>
              <Select id="ms-mixes" name="mixes" defaultValue="1">
                <option value="1">1 mix só como reserva</option>
                <option value="2">2 mixes só como reserva</option>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ms-reason">Motivo</Label>
              <Input id="ms-reason" name="reason" placeholder="Ex.: comportamento no mix" required minLength={3} />
            </div>
            {state.status === "error" && <p className="text-sm text-loss">{state.message}</p>}
            <Button type="submit" variant="primary" className="w-full" disabled={pending || !leagues.length}>
              {pending && <Loader2 className="animate-spin" />} Suspender
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
