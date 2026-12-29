"use client";

import { Loader2, Save } from "lucide-react";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { saveRanks } from "@/app/(app)/admin/config-actions";
import { buildRanks, rankForElo, validateRankMins } from "@/lib/ranks";
import { RankImage } from "../players/level-badge";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { Table, TD, TH, THead, TR } from "../ui/table";

/**
 * Patentes: liga/desliga e ELO mínimo de cada uma. Só aparência: o ELO, o ranking e o
 * balanceamento dos times não mudam. A contagem é da liga escolhida no topo.
 */
export function RanksEditor({
  enabled,
  mins,
  canEdit,
  elos = [],
}: {
  enabled: boolean;
  mins: number[];
  canEdit: boolean;
  elos?: number[];
}) {
  const [on, setOn] = useState(enabled);
  const [rows, setRows] = useState(mins);
  const [pending, start] = useTransition();
  const changed = on !== enabled || JSON.stringify(rows) !== JSON.stringify(mins);
  const error = validateRankMins(rows);
  const saved = buildRanks(mins);
  const edited = error ? saved : buildRanks(rows);
  const countIn = (rank: number, table: typeof saved) => elos.filter((e) => rankForElo(e, table).rank === rank).length;

  return (
    <div className="space-y-3 px-4 pb-4">
      <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-surface-2 px-3 py-2.5">
        <div className="min-w-0">
          <div className="text-sm font-medium">Mostrar patentes no site</div>
          <div className="text-xs text-muted">
            Desligado: o site mostra o nível (1–10), como antes. Ligado: a patente toma o lugar do nível no ranking,
            perfis, times e painel.
          </div>
        </div>
        <Switch label="Mostrar patentes" checked={on} disabled={!canEdit} onChange={setOn} />
      </div>
      <div className="overflow-x-auto rounded-lg border border-border">
        <Table>
          <THead>
            <TR>
              <TH>Patente</TH>
              <TH>ELO mínimo</TH>
              <TH>ELO máximo</TH>
              {elos.length > 0 && <TH title="Jogadores nesta patente (liga atual)">Jogadores</TH>}
            </TR>
          </THead>
          <tbody>
            {saved.map((r, i) => {
              const now = countIn(r.rank, saved);
              const next = countIn(r.rank, edited);
              return (
                <TR key={r.rank}>
                  <TD>
                    <div className="flex items-center gap-3">
                      <RankImage rank={r} size="sm" />
                      <span className="font-medium whitespace-nowrap">{r.name}</span>
                    </div>
                  </TD>
                  <TD>
                    {i === 0 ? (
                      <span className="text-muted tabular">0</span>
                    ) : (
                      <Input
                        aria-label={`ELO mínimo de ${r.name}`}
                        type="number"
                        inputMode="numeric"
                        value={rows[i]}
                        disabled={!canEdit}
                        onChange={(e) => setRows((list) => list.map((v, j) => (j === i ? Number(e.target.value) : v)))}
                        className="w-24 tabular"
                      />
                    )}
                  </TD>
                  <TD className="text-muted tabular">{edited[i]!.max}</TD>
                  {elos.length > 0 && (
                    <TD className="tabular">
                      {now}
                      {next !== now && <span className={next > now ? "text-win" : "text-loss"}> → {next}</span>}
                    </TD>
                  )}
                </TR>
              );
            })}
          </tbody>
        </Table>
      </div>
      {error && (
        <p role="alert" className="text-sm text-loss">
          {error}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-subtle">
          {canEdit
            ? "Só aparência: o ELO, o ranking e o balanceamento dos times não mudam."
            : "Somente o super admin pode alterar as patentes."}
        </p>
        {canEdit && (
          <div className="flex gap-2">
            {changed && (
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() => {
                  setRows(mins);
                  setOn(enabled);
                }}
              >
                Desfazer
              </Button>
            )}
            <Button
              variant="primary"
              disabled={!changed || !!error || pending}
              onClick={() =>
                start(async () => {
                  const r = await saveRanks(on, rows);
                  if (r.ok) toast.success(r.message);
                  else toast.error(r.message);
                })
              }
            >
              {pending ? <Loader2 className="animate-spin" /> : <Save />} Salvar alterações
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
