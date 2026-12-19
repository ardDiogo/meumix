"use client";

import { Check, Loader2, Lock, Pencil, Target, X } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { savePrediction } from "@/app/(app)/bolao/actions";
import {
  BET_KIND_HINT,
  BET_KIND_LABEL,
  BOLAO_MAX,
  BOLAO_POINTS,
  CORINGA_MIN_MIXES,
  coringaPct,
  type BetKind,
  type Prediction,
} from "@/lib/bolao";
import { cn } from "@/lib/utils";
import type { BolaoEntry, BolaoView } from "@/services/bolao";
import { TeamDot } from "../mixes/badges";
import { BetIcon, BetIconBox, type BetIconKind } from "./bet-icons";
import { Avatar } from "../ui/avatar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card } from "../ui/card";

const TZ = "America/Sao_Paulo";
const hourMin = (iso: string) =>
  new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ });

type People = Record<string, { name: string; avatarUrl: string | null }>;

/** Bolão do mix: todo cadastrado palpita (jogando ou não) até 15 min depois do fechamento dos times. */
export function BolaoPanel({
  scheduleId,
  date,
  bolao,
  people,
  loggedIn,
}: {
  scheduleId: string;
  date: string;
  bolao: BolaoView;
  people: People;
  loggedIn: boolean;
}) {
  const name = (id: string | null) => (id ? (people[id]?.name ?? "Jogador") : "—");
  const teamName = (i: 0 | 1) => `Time ${name(bolao.captains[i])}`;

  return (
    <Card id="bolao" className="scroll-mt-20">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="flex items-center gap-2">
          <Target className="size-4 text-brand" aria-hidden />
          <h3 className="font-display text-sm font-semibold tracking-wide uppercase">Bolão do mix</h3>
          {bolao.status === "open" && <Badge variant="win">Aberto até {hourMin(bolao.closesAt)}</Badge>}
          {bolao.status === "closed" && (
            <Badge variant="neutral">
              <Lock /> Fechado
            </Badge>
          )}
          {bolao.status === "final" && <Badge variant="brand">Resultado</Badge>}
        </div>
        <Link href="/bolao" className="text-xs font-medium text-muted hover:text-brand">
          Ranking do bolão →
        </Link>
      </div>

      {bolao.status === "open" ? (
        <OpenForm scheduleId={scheduleId} date={date} bolao={bolao} people={people} loggedIn={loggedIn} />
      ) : (
        <Results
          bolao={bolao}
          name={name}
          names={Object.fromEntries(Object.entries(people).map(([id, p]) => [id, p.name]))}
          teamName={teamName}
        />
      )}
    </Card>
  );
}

function Split({ bolao, teamName }: { bolao: BolaoView; teamName: (i: 0 | 1) => string }) {
  const [a, b] = bolao.split;
  const d = bolao.draws ?? 0;
  const total = a + b + d;
  if (!total) return <p className="text-xs text-subtle">Ninguém palpitou ainda. Seja o primeiro!</p>;
  const pa = Math.round((a / total) * 100);
  const pd = Math.round((d / total) * 100);
  const pb = 100 - pa - pd;
  return (
    <div className="space-y-1">
      <div className="flex justify-between gap-2 text-[11px] font-semibold">
        <span className="text-team-a">
          {teamName(0)} · {pa}%
        </span>
        <span className="text-muted">
          {d ? `Empate ${pd}% · ` : ""}
          {total} palpite{total > 1 ? "s" : ""}
        </span>
        <span className="text-team-b">
          {pb}% · {teamName(1)}
        </span>
      </div>
      <div className="flex h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div className="bg-team-a" style={{ width: `${pa}%` }} />
        <div className="bg-muted" style={{ width: `${pd}%` }} />
        <div className="bg-team-b" style={{ width: `${pb}%` }} />
      </div>
    </div>
  );
}

function PlayerPicker({
  value,
  onChange,
  other,
  label,
  icon,
  points,
  teams,
  people,
  disabled,
  hint,
  isNew = false,
  eligible,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  other: string | null;
  label: string;
  icon: BetIconKind;
  points: number;
  teams: [string[], string[]];
  people: People;
  disabled: boolean;
  /** Explicação curta embaixo do título. */
  hint?: string;
  /** Selo "Novo" ao lado do título. */
  isNew?: boolean;
  /** Só estes podem ser escolhidos (os outros ficam apagados, com "poucos mixes"). */
  eligible?: Set<string>;
}) {
  const name = (id: string) => people[id]?.name ?? "Jogador";
  return (
    <div>
      <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
        <BetIcon kind={icon} className="size-5" /> {label}{" "}
        <span className="font-normal tracking-normal normal-case">(+{points})</span>
        {isNew && (
          <span className="rounded border border-draw/40 bg-draw/10 px-1 text-[9px] font-bold tracking-wide text-draw">
            NOVO
          </span>
        )}
      </div>
      {hint && <p className="-mt-0.5 mb-1.5 text-xs text-muted">{hint}</p>}
      {/* Celular: uma coluna por time; telas largas: uma linha por time. */}
      <div
        className={cn(
          "grid grid-cols-2 gap-1.5 sm:grid-cols-5",
          teams[0].length === 5 &&
            teams[1].length === 5 &&
            "grid-flow-col grid-rows-5 sm:grid-flow-row sm:grid-rows-none",
        )}
      >
        {[...teams[0], ...teams[1]].map((id) => {
          const out = eligible != null && !eligible.has(id);
          return (
            <button
              key={id}
              type="button"
              disabled={disabled || id === other || out}
              title={out ? `Precisa de ${CORINGA_MIN_MIXES} mixes para ter média para comparar` : undefined}
              onClick={() => onChange(value === id ? null : id)}
              aria-pressed={value === id}
              className={cn(
                "flex min-w-0 items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs transition-colors disabled:opacity-40",
                value === id ? "border-brand bg-brand/12 text-fg" : "border-border hover:border-border-strong",
              )}
            >
              <TeamDot side={teams[0].includes(id) ? "A" : "B"} />
              <Avatar name={name(id)} src={people[id]?.avatarUrl} size="xs" />
              <span className="truncate">{name(id)}</span>
              {out && (
                <span className="ml-auto hidden shrink-0 rounded border border-dashed border-border-strong px-1 text-[9px] text-muted sm:inline">
                  poucos mixes
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Palpites de todos enquanto o bolão está aberto (para a resenha antes do mix). */
function OpenBets({ bolao, people }: { bolao: BolaoView; people: People }) {
  const entries = bolao.entries ?? [];
  if (!entries.length) return <Voters voters={bolao.voters} />;
  const names = Object.fromEntries(Object.entries(people).map(([id, p]) => [id, p.name]));
  return (
    <div>
      <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
        Palpites ({entries.length})
      </div>
      <ul className="divide-y divide-border rounded-md border border-border">
        {entries.map((e) => (
          <li key={e.userId} className="flex items-center gap-3 px-3 py-2">
            <Avatar name={e.name} src={e.avatarUrl} size="sm" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{e.name}</div>
              <PredictionLine p={e.prediction} score={null} names={names} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Quem já palpitou: só foto e nick (reserva, se os palpites não vierem). */
function Voters({ voters }: { voters: BolaoView["voters"] }) {
  if (!voters.length) return null;
  return (
    <div>
      <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
        Já palpitaram ({voters.length})
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {voters.map((v) => (
          <li
            key={v.userId}
            className="flex items-center gap-1.5 rounded-full border border-border bg-surface-2/50 py-0.5 pr-2.5 pl-0.5 text-xs"
          >
            <Avatar name={v.name} src={v.avatarUrl} size="xs" className="rounded-full" />
            {v.name}
          </li>
        ))}
      </ul>
    </div>
  );
}

function OpenForm({
  scheduleId,
  date,
  bolao,
  people,
  loggedIn,
}: {
  scheduleId: string;
  date: string;
  bolao: BolaoView;
  people: People;
  loggedIn: boolean;
}) {
  const mine = bolao.mine;
  // Quem vence: o capitão de um time ou "draw" (empate).
  const initialWinner = mine ? (mine.kind === "draw" ? "draw" : mine.winnerCaptain) : null;
  const [winner, setWinner] = useState<string | null>(initialWinner);
  const [kind, setKind] = useState<Exclude<BetKind, "draw">>(mine && mine.kind !== "draw" ? mine.kind : "sweep");
  const [mvp, setMvp] = useState<string | null>(mine?.mvpId ?? null);
  const [lanterna, setLanterna] = useState<string | null>(mine?.lanternaId ?? null);
  const [coringa, setCoringa] = useState<string | null>(mine?.coringaId ?? null);
  const [pending, start] = useTransition();
  // Depois de palpitar, as opções ficam recolhidas; "Atualizar palpite" abre de novo.
  const [editing, setEditing] = useState(!mine);
  const showForm = editing || !mine || !loggedIn;
  const name = (id: string) => people[id]?.name ?? "Jogador";
  const teamName = (i: 0 | 1) => `Time ${name(bolao.captains[i])}`;
  const cancel = () => {
    setWinner(initialWinner);
    setKind(mine && mine.kind !== "draw" ? mine.kind : "sweep");
    setMvp(mine?.mvpId ?? null);
    setLanterna(mine?.lanternaId ?? null);
    setCoringa(mine?.coringaId ?? null);
    setEditing(false);
  };

  const save = () => {
    if (!winner) return toast.error("Escolha quem vence (ou empate).");
    start(async () => {
      const r = await savePrediction(scheduleId, date, {
        winnerCaptain: winner === "draw" ? null : winner,
        kind: winner === "draw" ? "draw" : kind,
        mvpId: mvp,
        lanternaId: lanterna,
        coringaId: bolao.coringa.active ? coringa : null,
      });
      if (r.ok) {
        toast.success(r.message);
        setEditing(false);
      } else toast.error(r.message);
    });
  };

  return (
    <div className="space-y-4 p-4 sm:p-5">
      <Split bolao={bolao} teamName={teamName} />
      <OpenBets bolao={bolao} people={people} />

      {showForm && (
        <>
          <div>
            <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
              Quem vence? <span className="font-normal tracking-normal normal-case">(+{BOLAO_POINTS.winner})</span>
            </div>
            <div className="grid grid-cols-[1fr_auto_1fr] gap-2">
              {([0, "draw", 1] as const).map((i) => {
                const value = i === "draw" ? "draw" : bolao.captains[i];
                const on = winner === value;
                return (
                  <button
                    key={String(i)}
                    type="button"
                    disabled={!loggedIn}
                    onClick={() => setWinner(value)}
                    aria-pressed={on}
                    className={cn(
                      "flex items-center justify-center gap-2 rounded-md border px-3 py-2.5 text-sm font-semibold transition-colors disabled:opacity-50",
                      on
                        ? i === 0
                          ? "border-team-a bg-team-a/15 text-team-a"
                          : i === 1
                            ? "border-team-b bg-team-b/15 text-team-b"
                            : "border-fg/60 bg-surface-3 text-fg"
                        : "border-border hover:border-border-strong",
                    )}
                  >
                    {i === "draw" ? (
                      <>
                        {/* No celular, sem ícone (o espaço é dos nomes dos times). */}
                        <BetIcon kind="draw" className="hidden size-5 sm:block" /> Empate
                      </>
                    ) : (
                      <>
                        <TeamDot side={i === 0 ? "A" : "B"} /> {teamName(i)}
                      </>
                    )}
                  </button>
                );
              })}
            </div>
            {winner === "draw" && (
              <p className="mt-1.5 text-xs text-muted">
                {BET_KIND_HINT.draw}. Acertar o empate vale {BOLAO_POINTS.winner + BOLAO_POINTS.score} pontos.
              </p>
            )}
          </div>

          {winner && winner !== "draw" && (
            <div>
              <div className="mb-1.5 text-[11px] font-semibold tracking-wider text-muted uppercase">
                Como?{" "}
                <span className="font-normal tracking-normal normal-case">
                  (+{BOLAO_POINTS.score} se acertar com o vencedor)
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(["sweep", "close"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    disabled={!loggedIn}
                    onClick={() => setKind(k)}
                    aria-pressed={kind === k}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md border px-2.5 py-2 text-left transition-colors disabled:opacity-50",
                      kind === k ? "border-brand bg-brand/12" : "border-border hover:border-border-strong",
                    )}
                  >
                    <BetIconBox kind={k} />
                    <span className="min-w-0">
                      <span className={cn("block text-sm font-semibold", kind === k && "text-brand")}>
                        {BET_KIND_LABEL[k]}
                      </span>
                      <span className="block text-[11px] text-muted">{BET_KIND_HINT[k]}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <PlayerPicker
            value={mvp}
            onChange={setMvp}
            other={lanterna}
            label="MVP"
            icon="mvp"
            points={BOLAO_POINTS.mvp}
            teams={bolao.teams}
            people={people}
            disabled={!loggedIn}
          />
          <PlayerPicker
            value={lanterna}
            onChange={setLanterna}
            other={mvp}
            label="Lanterna"
            icon="lanterna"
            points={BOLAO_POINTS.lanterna}
            teams={bolao.teams}
            people={people}
            disabled={!loggedIn}
          />
          {bolao.coringa.active && (
            // Pode ser o mesmo do MVP ou da lanterna (other = null).
            <PlayerPicker
              value={coringa}
              onChange={setCoringa}
              other={null}
              label="Coringa"
              icon="coringa"
              points={BOLAO_POINTS.coringa}
              teams={bolao.teams}
              people={people}
              disabled={!loggedIn}
              isNew
              hint="Quem vai jogar mais acima da própria média. Vale qualquer um, até o MVP ou a Lanterna que você escolheu."
              eligible={new Set(bolao.coringa.eligible)}
            />
          )}
        </>
      )}

      {loggedIn ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
          {mine ? (
            // Resumo do seu palpite (os de todos aparecem acima, para a resenha).
            <p className="text-xs text-muted">
              Você já palpitou:{" "}
              <span className="font-semibold text-fg">
                {betLabel(mine, name)}
                {mine.mvpId && ` · MVP ${name(mine.mvpId)}`}
                {mine.lanternaId && ` · Lanterna ${name(mine.lanternaId)}`}
                {mine.coringaId && ` · Coringa ${name(mine.coringaId)}`}
              </span>
              . Pode mudar até {hourMin(bolao.closesAt)}.
            </p>
          ) : (
            <p className="text-xs text-muted">
              Os palpites de todos aparecem aqui. Dá para mudar o seu até {hourMin(bolao.closesAt)}.
            </p>
          )}
          {mine && !editing ? (
            <Button variant="primary" size="sm" onClick={() => setEditing(true)}>
              <Pencil /> Atualizar palpite
            </Button>
          ) : (
            <div className="flex gap-2">
              {mine && (
                <Button variant="ghost" size="sm" disabled={pending} onClick={cancel}>
                  Cancelar
                </Button>
              )}
              <Button variant="primary" size="sm" disabled={pending || !winner} onClick={save}>
                {pending ? <Loader2 className="animate-spin" /> : <Check />} Salvar palpite
              </Button>
            </div>
          )}
        </div>
      ) : (
        <p className="border-t border-border pt-3 text-sm text-muted">
          <Link href="/entrar?next=/dashboard" className="text-brand hover:underline">
            Entre na sua conta
          </Link>{" "}
          para palpitar. Vale para todo cadastrado, jogando ou não.
        </p>
      )}
    </div>
  );
}

/** "Time X · vitória seca" / "Empate" (resumo do palpite). */
function betLabel(p: Prediction, name: (id: string) => string) {
  if (p.kind === "draw") return "Empate";
  return `Time ${p.winnerCaptain ? name(p.winnerCaptain) : "?"} · ${p.kind === "sweep" ? "vitória seca" : "com deslize"}`;
}

function Hit({ ok, icon, children }: { ok: boolean | null; icon?: BetIconKind; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5",
        // Errou: vermelho legível (sem riscar), para dar para ler o palpite.
        ok == null
          ? "bg-surface-2 text-muted"
          : ok
            ? "border border-win/30 bg-win/12 text-win"
            : "border border-loss/25 bg-loss/10 text-loss/90",
      )}
    >
      {ok != null &&
        (ok ? <Check className="size-3" aria-label="acertou" /> : <X className="size-3" aria-label="errou" />)}
      {icon && (
        <BetIcon
          kind={icon}
          className={
            icon === "sweep" || icon === "close" || icon === "draw" || icon === "coringa" ? "size-[18px]" : "size-4"
          }
        />
      )}
      {children}
    </span>
  );
}

/** Palpite em uma linha, com ✓/✗ quando o mix já foi conferido. */
export function PredictionLine({
  p,
  score,
  names,
}: {
  p: Prediction;
  score: BolaoEntry["score"];
  names: Record<string, string>;
}) {
  const name = (id: string) => names[id] ?? "Jogador";
  // Conferido: no celular, só a contagem ("✓ 3 de 4"); os selos aparecem a partir do tablet.
  const items = score
    ? [
        score.winner,
        ...(p.kind !== "draw" ? [score.score] : []),
        ...(p.mvpId ? [score.mvp] : []),
        ...(p.lanternaId ? [score.lanterna] : []),
        ...(p.coringaId ? [score.coringa] : []),
      ]
    : [];
  const hits = items.filter(Boolean).length;
  return (
    <>
      {score && (
        <div className={cn("text-[11px] sm:hidden", hits ? "text-win" : "text-muted")}>
          ✓ {hits} de {items.length}
        </div>
      )}
      <div className={cn("flex-wrap gap-1 text-[11px]", score ? "hidden sm:flex" : "flex")}>
        <Hit ok={score ? score.winner : null} icon={p.kind === "draw" ? "draw" : undefined}>
          {p.kind === "draw" ? "Empate" : `Time ${name(p.winnerCaptain!)}`}
        </Hit>
        {p.kind !== "draw" && (
          <Hit ok={score ? score.score : null} icon={p.kind}>
            {p.kind === "sweep" ? "Seca" : "Com deslize"}
          </Hit>
        )}
        {p.mvpId && (
          <Hit ok={score ? score.mvp : null} icon="mvp">
            MVP {name(p.mvpId)}
          </Hit>
        )}
        {p.lanternaId && (
          <Hit ok={score ? score.lanterna : null} icon="lanterna">
            Lanterna {name(p.lanternaId)}
          </Hit>
        )}
        {p.coringaId && (
          <Hit ok={score ? score.coringa : null} icon="coringa">
            Coringa {name(p.coringaId)}
          </Hit>
        )}
      </div>
    </>
  );
}

/** Pontos do palpite: "8 de 10" (ou "de 12" nos mixes com Coringa). */
export function PredictionPoints({ points, max = BOLAO_MAX }: { points: number; max?: number }) {
  return (
    <span className="shrink-0 text-right leading-tight">
      <span className={cn("font-display text-lg font-bold tabular", points ? "text-brand" : "text-subtle")}>
        {points}
      </span>
      <span className="block text-[10px] text-muted">de {max}</span>
    </span>
  );
}

/** Quem fez mais pontos no bolão do mix (com pelo menos 1 ponto). */
export function BolaoWinners({ entries }: { entries: { name: string; score: { points: number } | null }[] }) {
  const top = Math.max(0, ...entries.map((e) => e.score?.points ?? 0));
  if (!top) return null;
  const who = entries.filter((e) => (e.score?.points ?? 0) === top).map((e) => e.name);
  const list = who.length > 1 ? `${who.slice(0, -1).join(", ")} e ${who.at(-1)}` : who[0];
  return (
    <p className="text-sm">
      <span aria-hidden>🏆 </span>
      <span className="font-semibold text-team-b">
        {who.length > 1 ? "Vencedores do bolão:" : "Vencedor do bolão:"}
      </span>{" "}
      {list} · <span className="font-semibold text-team-b">{top} pts</span>
    </p>
  );
}

function Results({
  bolao,
  name,
  names,
  teamName,
}: {
  bolao: BolaoView;
  name: (id: string | null) => string;
  names: Record<string, string>;
  teamName: (i: 0 | 1) => string;
}) {
  const entries = bolao.entries ?? [];
  const o = bolao.outcome;
  return (
    <div className="space-y-3 p-4 sm:p-5">
      {o ? (
        <p className="text-sm text-muted">
          Deu{" "}
          <span className="font-semibold text-fg">{o.winnerCaptain ? `Time ${name(o.winnerCaptain)}` : "empate"}</span>{" "}
          {o.mapsWon}×{o.mapsLost}
          {o.kind && <BetIcon kind={o.kind} className="mx-0.5 inline-block size-5 align-[-5px]" />}
          {o.kind && o.kind !== "draw" ? ` (${o.kind === "sweep" ? "vitória seca" : "com deslize"})` : ""} ·{" "}
          <BetIcon kind="mvp" className="mx-0.5 inline-block size-4 align-[-3px]" /> MVP{" "}
          <span className="text-fg">{name(o.mvpId)}</span> ·{" "}
          <BetIcon kind="lanterna" className="mx-0.5 inline-block size-4 align-[-3px]" /> Lanterna{" "}
          <span className="text-fg">{name(o.lanternaId)}</span>
          {o.coringaIds && (
            <>
              {" "}
              · <BetIcon kind="coringa" className="mx-0.5 inline-block size-5 align-[-5px]" /> Coringa{" "}
              <span className="text-fg">{o.coringaIds.map((id) => name(id)).join(" e ")}</span> (
              {coringaPct(o.coringaPct)})
            </>
          )}
        </p>
      ) : (
        <Split bolao={bolao} teamName={teamName} />
      )}
      {o && <BolaoWinners entries={entries} />}
      {entries.length ? (
        <ul className="divide-y divide-border">
          {entries.map((e) => (
            <li key={e.userId} className="flex items-center gap-3 py-2">
              <Avatar name={e.name} src={e.avatarUrl} size="sm" />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{e.name}</div>
                <PredictionLine p={e.prediction} score={e.score} names={names} />
              </div>
              {e.score && <PredictionPoints points={e.score.points} max={e.score.max} />}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-subtle">Ninguém palpitou neste mix.</p>
      )}
    </div>
  );
}
