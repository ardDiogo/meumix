"use client";

import { AlertTriangle, Loader2, UserMinus } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";
import { leaveMix } from "@/app/(app)/inscricoes/actions";
import { isLateLeave, STRIKES_TO_SUSPEND, SUSPENSION_MIXES } from "@/lib/strikes";
import { Button } from "../ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "../ui/dialog";

export interface LeaveRules {
  /** Está entre os classificados (sair a menos de 3h conta falta). */
  classified: boolean;
  /** Faltas ativas na liga do mix. */
  strikes: number;
  eventAt: number;
  /** Regra da saída tardia ligada. */
  lateLeaveRule: boolean;
}

/**
 * Confirmação "Deseja sair do mix?" (docs/regras-do-mix.md, seção 2): quem sai perde a vaga
 * e, se voltar, entra no fim da lista. Usada pelo botão de inscrição e pela janela de votação.
 */
export function LeaveMixDialog({
  scheduleId,
  date,
  rules,
  now,
  open,
  onOpenChange,
  onLeft,
  trigger,
}: {
  scheduleId: string;
  date: string;
  rules: LeaveRules;
  /** Hora atual (relógio do servidor, quando houver) para o aviso de saída tardia. */
  now: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Chamado depois de sair com sucesso. */
  onLeft?: () => void;
  /** Botão que abre a confirmação (opcional: pode ser aberta de fora). */
  trigger?: React.ReactNode;
}) {
  const [leaving, startLeave] = useTransition();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent
        title="Deseja sair do mix?"
        description="Você perde a sua vaga na lista. Se entrar de novo, volta para o fim da fila e pode ficar como reserva."
      >
        {rules.lateLeaveRule && isLateLeave(rules.classified, rules.eventAt, now) && (
          <div className="flex gap-2 rounded-md border border-loss/40 bg-loss/10 px-3 py-2 text-sm text-loss">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              Faltam menos de 3h. Sair agora conta <strong>1 falta</strong> (você tem {rules.strikes}/
              {STRIKES_TO_SUSPEND}). Com {STRIKES_TO_SUSPEND} faltas, você fica{" "}
              <strong>{SUSPENSION_MIXES} mixes só como reserva</strong>.
            </p>
          </div>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <DialogClose asChild>
            <Button variant="secondary">Continuar no mix</Button>
          </DialogClose>
          <Button
            variant="danger"
            disabled={leaving}
            onClick={() =>
              startLeave(async () => {
                const r = await leaveMix(scheduleId, date);
                onOpenChange(false);
                if (r.ok) {
                  toast.success(r.message);
                  onLeft?.();
                } else toast.error(r.message);
              })
            }
          >
            {leaving ? <Loader2 className="animate-spin" /> : <UserMinus />} Sim, sair do mix
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
