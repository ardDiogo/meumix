"use client";

import { CalendarClock, Loader2, Star, X } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { deactivateSchedule, updateScheduleMapCount } from "@/app/(app)/admin/actions";
import { MAP_COUNT_MAX, MAP_COUNT_MIN } from "@/lib/mix-rules";
import { describeRecurrence } from "@/lib/mix-schedule";
import type { Schedule } from "@/services/mix-events";
import { Button } from "../ui/button";
import { EmptyState } from "../ui/empty-state";

const br = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");

export function ScheduleList({
  schedules,
  nextDates = {},
}: {
  schedules: Schedule[];
  /** Próxima data de cada agenda ("AAAA-MM-DD"), calculada no servidor. */
  nextDates?: Record<string, string>;
}) {
  if (!schedules.length) return <EmptyState icon={CalendarClock} title="Nenhum mix ativo" className="py-8" />;
  return (
    <ul className="divide-y divide-border">
      {schedules.map((s) => {
        // Semanal = mix fixo da liga (o padrão, que não deve ser encerrado); data única = avulso.
        const fixed = s.recurrence.kind === "weekly";
        return (
          <li
            key={s.id}
            className={
              fixed
                ? "flex items-center justify-between gap-3 border-l-2 border-brand bg-brand/5 px-4 py-3"
                : "flex items-center justify-between gap-3 px-4 py-3"
            }
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5 font-medium">
                {fixed && <Star className="size-4 shrink-0 fill-brand text-brand" aria-hidden />}
                {describeRecurrence(s.recurrence)}
                {fixed && (
                  <span className="rounded border border-brand/40 px-1.5 py-px text-[10px] font-semibold tracking-wide text-brand uppercase">
                    Mix fixo
                  </span>
                )}
              </div>
              <div className="text-xs text-muted">
                Mix às <span className="text-fg tabular">{s.eventTime}</span> · inscrições às{" "}
                <span className="text-fg tabular">{s.registrationOpensAt}</span> · {s.maxPlayers} vagas ·{" "}
                <MapCountSelect id={s.id} value={s.mapCount} />
              </div>
              {nextDates[s.id] && (
                <div className="mt-0.5 text-xs text-brand">
                  Próximo: <b className="tabular">{br(nextDates[s.id]!)}</b>
                </div>
              )}
            </div>
            <DeactivateButton id={s.id} label={describeRecurrence(s.recurrence).toLowerCase()} fixed={fixed} />
          </li>
        );
      })}
    </ul>
  );
}

/** Quantidade de mapas da agenda, trocável na própria lista. */
function MapCountSelect({ id, value }: { id: string; value: number }) {
  const [pending, start] = useTransition();
  return (
    <label className="inline-flex items-center gap-1">
      <span className="sr-only">Quantidade de mapas</span>
      <select
        value={value}
        disabled={pending}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (
            !confirm(
              `Mudar para ${n} mapas? Vale para este mix e os próximos. Se a votação de hoje já começou, quem votou precisa votar de novo em ${n} mapas.`,
            )
          ) {
            e.target.value = String(value);
            return;
          }
          start(async () => {
            const r = await updateScheduleMapCount(id, n);
            if (r.ok) toast.success(r.message);
            else toast.error(r.message);
          });
        }}
        className="rounded border border-border bg-surface-2 px-1 py-0.5 text-xs text-fg tabular disabled:opacity-60"
      >
        {Array.from({ length: MAP_COUNT_MAX - MAP_COUNT_MIN + 1 }, (_, i) => MAP_COUNT_MIN + i).map((n) => (
          <option key={n} value={n}>
            {n} mapas
          </option>
        ))}
      </select>
      {pending && <Loader2 className="size-3 animate-spin" aria-hidden />}
    </label>
  );
}

function DeactivateButton({ id, label, fixed }: { id: string; label: string; fixed: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() => {
        const warning = fixed
          ? `ATENÇÃO: este é o MIX FIXO da liga (${label}). Encerrar tira ele da agenda de vez: as próximas semanas deixam de aparecer e ninguém mais consegue se inscrever.\n\nSe o mix só não vai acontecer numa data, use "Descartar este mix" no painel do mix.\n\nEncerrar mesmo assim?`
          : `Encerrar o mix (${label})? Ele sai da agenda: as próximas datas deixam de aparecer e não aceitam mais inscrições. Os mixes já jogados, o ranking e o ELO continuam como estão.`;
        if (!confirm(warning)) return;
        start(async () => {
          const r = await deactivateSchedule(id);
          if (r.ok) toast.success(r.message);
          else toast.error(r.message);
        });
      }}
    >
      {pending ? <Loader2 className="animate-spin" /> : <X />} Encerrar
    </Button>
  );
}
