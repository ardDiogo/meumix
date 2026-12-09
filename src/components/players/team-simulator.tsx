"use client";

import {
  ArrowLeftRight,
  CalendarClock,
  Eraser,
  Handshake,
  Plus,
  Scale,
  Search,
  Sparkles,
  Swords,
  UsersRound,
  X,
} from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { MapIcon } from "@/components/maps/map-icon";
import { StyleChip, TeamProfileCompare } from "@/components/registrations/team-profile-compare";
import { WinProbability } from "@/components/registrations/win-probability";
import { formatDecimal } from "@/lib/format";
import type { PickInfo } from "@/lib/pick-types";
import { suggestTeams, winProbability } from "@/lib/team-balance";
import {
  duels,
  EVEN_MAP_DIFF,
  fullTeamRecord,
  headToHead,
  mapRows,
  TEAM_SIZE,
  teamAvg,
  teamPairs,
  vetoHints,
  type SimMix,
  type SimPlayer,
} from "@/lib/team-sim";
import { cn } from "@/lib/utils";
import type { MapId } from "@/types/domain";
import { Avatar } from "../ui/avatar";
import { Button } from "../ui/button";
import { Card, CardHeader } from "../ui/card";
import { Dialog, DialogContent } from "../ui/dialog";
import { LevelBadge } from "./level-badge";

type Side = "a" | "b";
const normalize = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const int = (n: number) => Math.round(n).toLocaleString("pt-BR");
const pct = (n: number) => `${Math.round(n)}%`;

/**
 * Simulador 5 × 5 (Jogadores › Simular times): monta dois times com qualquer jogador
 * do ranking da liga e compara chance de vitória, perfil, mapas, duelos e entrosamento.
 * Os times ficam no endereço (?a=…&b=…), para mandar no grupo. Nada é gravado.
 */
export function TeamSimulator({
  players,
  mixes,
  pool,
  initialA,
  initialB,
  nextMix = null,
}: {
  players: SimPlayer[];
  mixes: SimMix[];
  pool: { id: MapId; name: string }[];
  initialA: string[];
  initialB: string[];
  /** Próximo mix 5 × 5: com a lista fechada, um clique traz os classificados. */
  nextMix?: { label: string; ids: string[]; needed: number } | null;
}) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const [teams, setTeams] = useState<{ a: string[]; b: string[] }>({ a: initialA, b: initialB });
  const [picking, setPicking] = useState<Side | null>(null);
  const [query, setQuery] = useState("");
  /** Times de antes do "Usar os 10 do próximo mix" (para o Desfazer). */
  const [undo, setUndo] = useState<{ a: string[]; b: string[] } | null>(null);

  function update(next: { a: string[]; b: string[] }) {
    setTeams(next);
    // Vírgulas sem escapar: o link fica legível para mandar no grupo (os ids não precisam de escape).
    const s = [next.a.length && `a=${next.a.join(",")}`, next.b.length && `b=${next.b.join(",")}`]
      .filter(Boolean)
      .join("&");
    window.history.replaceState(null, "", `${window.location.pathname}${s ? `?${s}` : ""}`);
  }

  const used = new Set([...teams.a, ...teams.b]);
  const add = (side: Side, id: string) => {
    const next = { ...teams, [side]: [...teams[side], id] };
    update(next);
    if (next[side].length >= TEAM_SIZE) {
      // Time cheio: segue para o outro, se ainda faltar alguém lá.
      const other: Side = side === "a" ? "b" : "a";
      setPicking(next[other].length < TEAM_SIZE ? other : null);
      setQuery("");
    }
  };
  const remove = (id: string) => update({ a: teams.a.filter((x) => x !== id), b: teams.b.filter((x) => x !== id) });
  const move = (id: string) => {
    const from: Side = teams.a.includes(id) ? "a" : "b";
    const to: Side = from === "a" ? "b" : "a";
    if (teams[to].length >= TEAM_SIZE) return toast.info("O outro time já tem 5. Tire alguém de lá antes.");
    update({ [from]: teams[from].filter((x) => x !== id), [to]: [...teams[to], id] } as { a: string[]; b: string[] });
  };
  const balance = () => {
    const all = [...teams.a, ...teams.b];
    if (all.length !== 2 * TEAM_SIZE) return toast.info("Escolha os 10 jogadores para equilibrar.");
    const s = suggestTeams(all.map((id) => byId.get(id)!.balance));
    if (s) update({ a: s.teamA, b: s.teamB });
  };

  const mixReady = !!nextMix && nextMix.ids.length >= nextMix.needed && nextMix.ids.every((id) => byId.has(id));
  const useNextMix = () => {
    if (!nextMix || !mixReady) return;
    const s = suggestTeams(nextMix.ids.slice(0, nextMix.needed).map((id) => byId.get(id)!.balance));
    if (!s) return;
    setUndo(teams);
    update({ a: s.teamA, b: s.teamB });
  };

  const A = teams.a.map((id) => byId.get(id)!).filter(Boolean);
  const B = teams.b.map((id) => byId.get(id)!).filter(Boolean);
  const nameA = A.length ? `Time ${[...A].sort((x, y) => y.elo - x.elo)[0]!.name}` : "Time A";
  const nameB = B.length ? `Time ${[...B].sort((x, y) => y.elo - x.elo)[0]!.name}` : "Time B";
  const info = useMemo(
    () => Object.fromEntries(players.map((p) => [p.id, { profile: p.profile } as PickInfo])),
    [players],
  );
  const ready = A.length > 0 && B.length > 0;

  const options = useMemo(() => {
    const q = normalize(query.trim());
    return players.filter((p) => !used.has(p.id) && (!q || normalize(p.name).includes(q)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players, query, teams]);

  return (
    <div className="space-y-4">
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
          {nextMix &&
            (mixReady ? (
              <Button variant="primary" size="sm" onClick={useNextMix}>
                <CalendarClock /> Usar os 10 do próximo mix
              </Button>
            ) : (
              <Button variant="secondary" size="sm" disabled title="O botão libera quando a lista fechar">
                <CalendarClock /> Próximo mix: {Math.min(nextMix.ids.length, nextMix.needed)} de {nextMix.needed}{" "}
                confirmados
              </Button>
            ))}
          <button
            type="button"
            onClick={() => setPicking(teams.a.length < TEAM_SIZE ? "a" : teams.b.length < TEAM_SIZE ? "b" : null)}
            disabled={teams.a.length >= TEAM_SIZE && teams.b.length >= TEAM_SIZE}
            className="flex h-9 min-w-0 flex-1 basis-56 items-center gap-2 rounded-md border border-border bg-surface-2 px-3 text-left text-sm text-muted hover:border-border-strong disabled:opacity-50"
          >
            <Search className="size-4 shrink-0" aria-hidden /> Buscar jogador para adicionar…
          </button>
          <Button variant="outline" size="sm" onClick={balance} title="Mesma divisão que o site sugere no mix">
            <Scale /> Equilibrar automático
          </Button>
          <Button variant="ghost" size="sm" onClick={() => update({ a: teams.b, b: teams.a })}>
            <ArrowLeftRight /> Trocar lados
          </Button>
          <Button variant="ghost" size="sm" onClick={() => update({ a: [], b: [] })}>
            <Eraser /> Limpar
          </Button>
        </div>
        {undo && nextMix && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-brand/10 px-3 py-2 text-sm">
            <Sparkles className="size-4 shrink-0 text-brand" aria-hidden />
            <span className="min-w-0 flex-1">
              <b>Mix de {nextMix.label}</b>: os {nextMix.needed} classificados já estão nos times, divididos pela mesma
              sugestão do site. O PICK de verdade continua com os capitães.
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                update(undo);
                setUndo(null);
              }}
            >
              Desfazer
            </Button>
          </div>
        )}
        <div className="flex flex-col gap-3 p-3 md:flex-row md:items-center">
          <TeamBox
            side="a"
            title={nameA}
            team={A}
            info={info}
            onAdd={() => setPicking("a")}
            onMove={move}
            onRemove={remove}
          />
          <span className="mx-auto flex size-10 shrink-0 items-center justify-center rounded-full border border-border bg-surface-2 font-display text-sm font-bold text-muted">
            VS
          </span>
          <TeamBox
            side="b"
            title={nameB}
            team={B}
            info={info}
            onAdd={() => setPicking("b")}
            onMove={move}
            onRemove={remove}
          />
        </div>
        <p className="border-t border-border px-3 py-2 text-[11px] text-subtle">
          Toque no nome de um jogador para mudar de time. O endereço desta página guarda a simulação: dá para mandar no
          grupo.
        </p>
      </Card>

      {ready ? (
        <>
          <WinCard A={A} B={B} nameA={nameA} nameB={nameB} />
          <TeamProfileCompare
            teamA={teams.a}
            teamB={teams.b}
            info={info}
            nameA={nameA}
            nameB={nameB}
            name={(id) => byId.get(id)?.name ?? ""}
          />
          <MapsCard A={A} B={B} nameA={nameA} nameB={nameB} pool={pool} />
          <div className="grid gap-4 lg:grid-cols-2">
            <DuelsCard A={A} B={B} nameA={nameA} nameB={nameB} />
            <SynergyCard A={A} B={B} nameA={nameA} nameB={nameB} mixes={mixes} />
          </div>
        </>
      ) : (
        <Card className="p-6 text-center text-sm text-muted">
          <UsersRound className="mx-auto mb-2 size-6 text-subtle" aria-hidden />
          Coloque pelo menos um jogador em cada time para ver a comparação.
        </Card>
      )}

      <Dialog
        open={picking != null}
        onOpenChange={(o) => {
          if (!o) {
            setPicking(null);
            setQuery("");
          }
        }}
      >
        <DialogContent
          title={`Adicionar ao ${picking === "b" ? nameB : nameA} (${teams[picking ?? "a"].length} de ${TEAM_SIZE})`}
          description="Jogadores do ranking da liga, do maior ELO para o menor."
          onOpenAutoFocus={(e) => window.matchMedia("(pointer: coarse)").matches && e.preventDefault()}
        >
          <label className="flex h-9 items-center gap-2 rounded-md border border-border-strong bg-surface-2 px-3 text-sm focus-within:border-brand">
            <Search className="size-4 shrink-0 text-muted" aria-hidden />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar jogador…"
              aria-label="Buscar jogador"
              className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
            />
          </label>
          {options.length ? (
            <ul className="mt-3 max-h-80 space-y-0.5 overflow-y-auto text-sm">
              {options.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => picking && add(picking, p.id)}
                    className="flex w-full items-center gap-3 rounded-md px-2 py-2 text-left transition-colors hover:bg-surface-2"
                  >
                    <Avatar name={p.name} src={p.avatarUrl} size="sm" />
                    <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                    <StyleChip info={info[p.id]} />
                    <LevelBadge elo={p.elo} />
                    <span className="w-10 shrink-0 text-right text-xs text-muted tabular">{p.elo}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="py-4 text-center text-sm text-muted">Nenhum jogador encontrado.</p>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

const SIDE = {
  a: { text: "text-team-a", border: "border-team-a/40" },
  b: { text: "text-team-b", border: "border-team-b/40" },
} as const;

function TeamBox({
  side,
  title,
  team,
  info,
  onAdd,
  onMove,
  onRemove,
}: {
  side: Side;
  title: string;
  team: SimPlayer[];
  info: Record<string, PickInfo>;
  onAdd: () => void;
  onMove: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const avg = teamAvg(team, (p) => p.elo);
  return (
    <section aria-label={title} className={cn("min-w-0 flex-1 space-y-2 rounded-lg border p-3", SIDE[side].border)}>
      <div className="flex items-center justify-between gap-2">
        <span className={cn("truncate font-display text-sm font-bold tracking-wider uppercase", SIDE[side].text)}>
          {title}
        </span>
        <span className="shrink-0 text-xs text-muted">
          {avg != null && (
            <>
              ELO médio <b className="text-fg tabular">{int(avg)}</b> ·{" "}
            </>
          )}
          {team.length}/{TEAM_SIZE}
        </span>
      </div>
      {team.map((p) => (
        <div
          key={p.id}
          className="flex h-12 items-center gap-2.5 rounded-md border border-border bg-surface-2/60 px-2.5"
        >
          <button
            type="button"
            onClick={() => onMove(p.id)}
            title="Mudar de time"
            className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
          >
            <Avatar name={p.name} src={p.avatarUrl} size="sm" />
            <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
          </button>
          <StyleChip info={info[p.id]} />
          <LevelBadge elo={p.elo} />
          <span className="w-10 text-right text-xs text-muted tabular">{p.elo}</span>
          <button
            type="button"
            onClick={() => onRemove(p.id)}
            aria-label={`Tirar ${p.name}`}
            className="rounded p-0.5 text-subtle hover:text-fg"
          >
            <X className="size-4" />
          </button>
        </div>
      ))}
      {team.length < TEAM_SIZE && (
        <button
          type="button"
          onClick={onAdd}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-md border border-dashed border-border-strong text-sm text-muted hover:border-brand hover:text-brand"
        >
          <Plus className="size-4" /> Escolher jogador
        </button>
      )}
    </section>
  );
}

/** Barra espelhada: A à esquerda, B à direita; o melhor fica em destaque. */
function Mirror({
  label,
  a,
  b,
  format,
}: {
  label: string;
  a: number | null;
  b: number | null;
  format: (n: number) => string;
}) {
  if (a == null || b == null) return null;
  const wa = a + b ? (a / (a + b)) * 100 : 50;
  const best = a === b ? null : a > b ? "a" : "b";
  return (
    <div className="grid items-center gap-2 text-xs" style={{ gridTemplateColumns: "3.5rem minmax(0,1fr) 3.5rem" }}>
      <span className={cn("text-right tabular", best === "a" ? "font-bold text-team-a" : "text-muted")}>
        {format(a)}
      </span>
      <div>
        <div className="mb-0.5 text-center text-[11px] text-muted">{label}</div>
        <div className="flex h-1.5 overflow-hidden rounded-full bg-surface-3">
          <div className="bg-team-a" style={{ width: `${wa}%`, opacity: best === "b" ? 0.45 : 1 }} />
          <div className="bg-team-b" style={{ width: `${100 - wa}%`, opacity: best === "a" ? 0.45 : 1 }} />
        </div>
      </div>
      <span className={cn("tabular", best === "b" ? "font-bold text-team-b" : "text-muted")}>{format(b)}</span>
    </div>
  );
}

type Teams = { A: SimPlayer[]; B: SimPlayer[]; nameA: string; nameB: string };

function WinCard({ A, B, nameA, nameB }: Teams) {
  const probA = winProbability(
    A.map((p) => p.balance),
    B.map((p) => p.balance),
  );
  const avg = (t: SimPlayer[], f: (p: SimPlayer) => number | null) => teamAvg(t, f);
  const rows: [string, (p: SimPlayer) => number | null, (n: number) => string][] = [
    ["ELO médio", (p) => p.elo, int],
    ["Vitórias na liga", (p) => p.winRate, pct],
    ["Rating GC", (p) => p.rating, (n) => formatDecimal(n, 2)],
    ["ADR", (p) => p.adr, int],
    ["KAST", (p) => p.kast, pct],
    ["Mixes jogados", (p) => p.mixes, int],
  ];
  const ea = avg(A, (p) => p.elo);
  const eb = avg(B, (p) => p.elo);
  return (
    <Card>
      <CardHeader
        title="Chance de vitória"
        description={`Mesma conta do sorteio do mix (ELO, vitórias, MVP, lanterna, ADR, KAST e CSRep). Só informação.${
          A.length !== B.length ? " Times com tamanhos diferentes: a chance pende para o maior." : ""
        }`}
      />
      <div className="space-y-4 p-4">
        <WinProbability
          probA={probA}
          nameA={nameA}
          nameB={nameB}
          avgA={ea == null ? null : Math.round(ea)}
          avgB={eb == null ? null : Math.round(eb)}
        />
        <div className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
          {rows.map(([label, f, format]) => (
            <Mirror key={label} label={label} a={avg(A, f)} b={avg(B, f)} format={format} />
          ))}
        </div>
      </div>
    </Card>
  );
}

function MapsCard({ A, B, nameA, nameB, pool }: Teams & { pool: { id: MapId; name: string }[] }) {
  const rows = mapRows(
    A,
    B,
    pool.map((m) => m.id),
  ).filter((r) => r.a.played || r.b.played);
  const name = (id: MapId) => pool.find((m) => m.id === id)?.name ?? id;
  const veto = vetoHints(rows);
  if (!rows.length) return null;
  return (
    <Card>
      <CardHeader
        title="Mapas"
        description="Vitórias de cada time no mapa, somando os jogos dos jogadores (quem jogou mais pesa mais). Com poucos jogos, a % fica perto de 50% até ter jogos suficientes."
      />
      <ul className="divide-y divide-border px-4 pb-2">
        {rows.map((r) => {
          const pa = r.edge == null ? (r.a.played ? 100 : 0) : 50 + r.edge;
          const even = r.edge != null && Math.abs(r.edge) <= EVEN_MAP_DIFF;
          return (
            <li
              key={r.map}
              className="grid items-center gap-3 py-2"
              style={{ gridTemplateColumns: "minmax(0,7rem) minmax(0,1fr) 5.5rem" }}
            >
              <span className="flex min-w-0 items-center gap-2 font-medium">
                <MapIcon id={r.map} size={26} />
                <span className="truncate">{name(r.map)}</span>
              </span>
              <div>
                <div className="flex justify-between text-[11px] text-muted tabular">
                  <span>
                    <b className="text-team-a">{r.a.rate == null ? "—" : `${r.a.rate}%`}</b>{" "}
                    <span className="hidden sm:inline">
                      em {r.a.played} mapas
                      {r.a.raw != null && r.a.raw !== r.a.rate && (
                        <span className="text-subtle"> (bruto {r.a.raw}%)</span>
                      )}
                    </span>
                  </span>
                  <span>
                    <span className="hidden sm:inline">
                      {r.b.raw != null && r.b.raw !== r.b.rate && (
                        <span className="text-subtle">(bruto {r.b.raw}%) </span>
                      )}
                      em {r.b.played} mapas
                    </span>{" "}
                    <b className="text-team-b">{r.b.rate == null ? "—" : `${r.b.rate}%`}</b>
                  </span>
                </div>
                <div className="relative mt-1 flex h-2 overflow-hidden rounded-full bg-surface-3">
                  <div className="bg-team-a" style={{ width: `${pa}%` }} />
                  <div className="bg-team-b" style={{ width: `${100 - pa}%` }} />
                  <span className="absolute inset-y-0 left-1/2 w-px bg-bg" />
                </div>
              </div>
              <span
                className={cn(
                  "text-right text-xs font-semibold",
                  r.edge == null ? "text-subtle" : even ? "text-win" : r.edge > 0 ? "text-team-a" : "text-team-b",
                )}
              >
                {r.edge == null
                  ? "Sem dados"
                  : even
                    ? "⚖ Equilibrado"
                    : r.edge > 0
                      ? `${nameA} +${r.edge}`
                      : `${nameB} +${-r.edge}`}
                {r.few && <span className="block text-[10px] font-normal text-subtle">poucos jogos</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {veto && (
        <div className="grid gap-2 border-t border-border p-4 text-sm sm:grid-cols-3">
          {(
            [
              [`${nameA} deve banir`, veto.banA, "text-team-a", "var(--color-team-a)"],
              [`${nameB} deve banir`, veto.banB, "text-team-b", "var(--color-team-b)"],
              ["Mapa mais justo", veto.fair, "text-win", "var(--color-win)"],
            ] as const
          ).map(([label, map, cls, color]) => {
            const r = rows.find((x) => x.map === map)!;
            return (
              <div
                key={label}
                className="rounded-md px-3 py-2"
                style={{ background: `color-mix(in srgb, ${color} 10%, transparent)` }}
              >
                <span className={cn("block truncate text-[11px] tracking-wider uppercase", cls)}>{label}</span>
                <b>{name(map)}</b>{" "}
                <span className="text-xs text-muted">
                  ({r.a.rate}% × {r.b.rate}%)
                </span>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function DuelsCard({ A, B, nameA, nameB }: Teams) {
  const list = duels(A, B);
  const wa = list.filter((d) => d.winner === "a").length;
  const wb = list.filter((d) => d.winner === "b").length;
  const r = (n: number | null) => (n == null ? "—" : formatDecimal(n, 2));
  return (
    <Card>
      <CardHeader
        title="Duelos por posição"
        description="O maior ELO de um time contra o maior do outro, e assim por diante."
      />
      <ul className="divide-y divide-border px-4 pb-2 text-sm">
        {list.map((d) => (
          <li
            key={d.a.id}
            className="grid items-center gap-2 py-2"
            style={{ gridTemplateColumns: "minmax(0,1fr) auto minmax(0,1fr)" }}
          >
            <span className="flex min-w-0 items-center gap-2">
              <LevelBadge elo={d.a.elo} />
              <span className={cn("truncate", d.winner === "a" && "font-semibold text-team-a")}>{d.a.name}</span>
              <span className="ml-auto text-xs text-muted tabular">{r(d.a.rating)}</span>
            </span>
            <Swords className="size-3.5 text-subtle" aria-hidden />
            <span className="flex min-w-0 items-center gap-2">
              <span className="text-xs text-muted tabular">{r(d.b.rating)}</span>
              <span className={cn("ml-auto truncate", d.winner === "b" && "font-semibold text-team-b")}>
                {d.b.name}
              </span>
              <LevelBadge elo={d.b.elo} />
            </span>
          </li>
        ))}
      </ul>
      <p className="border-t border-border px-4 py-2 text-xs text-muted">
        Rating da GC na liga.{" "}
        {list.every((d) => d.winner == null && (d.a.rating == null || d.b.rating == null)) ? (
          "Sem rating da GC suficiente para comparar."
        ) : wa === wb ? (
          "Duelos empatados."
        ) : (
          <>
            <b className={wa > wb ? "text-team-a" : "text-team-b"}>{wa > wb ? nameA : nameB}</b> leva {Math.max(wa, wb)}{" "}
            de {list.length}.
          </>
        )}
      </p>
    </Card>
  );
}

function SynergyCard({ A, B, nameA, nameB, mixes }: Teams & { mixes: SimMix[] }) {
  const name = new Map([...A, ...B].map((p) => [p.id, p.name]));
  const top = (t: SimPlayer[]) => [...t].sort((x, y) => y.elo - x.elo)[0]!;
  const h2h = headToHead(top(A).id, top(B).id, mixes);
  return (
    <Card>
      <CardHeader title="Entrosamento" description="Mixes em que esses jogadores já estiveram no mesmo time." />
      <div className="space-y-4 p-4 text-sm">
        {(
          [
            [nameA, A, "text-team-a"],
            [nameB, B, "text-team-b"],
          ] as const
        ).map(([title, team, cls]) => {
          const ids = team.map((p) => p.id);
          const pairs = teamPairs(ids, mixes).slice(0, 3);
          const all = fullTeamRecord(ids, mixes);
          return (
            <div key={title}>
              <div className={cn("mb-1 flex items-center gap-1.5 text-xs font-semibold tracking-wider uppercase", cls)}>
                <Handshake className="size-3.5" aria-hidden />
                <span className="truncate">{title}</span>
                {ids.length > 1 && (
                  <span className="ml-auto shrink-0 font-normal tracking-normal text-muted normal-case">
                    {ids.length === TEAM_SIZE ? "Os 5" : `Os ${ids.length}`} juntos:{" "}
                    {all.mixes ? `${all.mixes} ${all.mixes > 1 ? "mixes" : "mix"} (${all.wins}V)` : "nunca"}
                  </span>
                )}
              </div>
              {pairs.length ? (
                <ul className="space-y-1">
                  {pairs.map((p) => {
                    const w = Math.round((p.wins / p.mixes) * 100);
                    return (
                      <li key={p.ids.join()} className="flex items-center gap-2 text-xs">
                        <span className="truncate" style={{ width: "8rem" }}>
                          {name.get(p.ids[0])} + {name.get(p.ids[1])}
                        </span>
                        <span className="shrink-0 text-muted tabular">
                          {p.mixes} {p.mixes > 1 ? "mixes" : "mix"}
                        </span>
                        <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-3">
                          <div className={w >= 50 ? "h-full bg-win" : "h-full bg-loss"} style={{ width: `${w}%` }} />
                        </div>
                        <span className="w-9 shrink-0 text-right tabular">{w}%</span>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-subtle">Nenhuma dupla deste time jogou junta ainda.</p>
              )}
            </div>
          );
        })}
        <p className="flex items-center gap-1.5 border-t border-border pt-2 text-xs text-muted">
          <UsersRound className="size-3.5 shrink-0" aria-hidden />
          {h2h.mixes ? (
            <span>
              Frente a frente: {top(A).name} × {top(B).name} em {h2h.mixes} {h2h.mixes > 1 ? "mixes" : "mix"},{" "}
              <b className="text-fg">
                {h2h.x === h2h.y
                  ? `${h2h.x}–${h2h.y}, empate`
                  : `${Math.max(h2h.x, h2h.y)}–${Math.min(h2h.x, h2h.y)} para ${h2h.x > h2h.y ? top(A).name : top(B).name}`}
              </b>
              .
            </span>
          ) : (
            <span>
              {top(A).name} e {top(B).name} nunca jogaram um contra o outro.
            </span>
          )}
        </p>
      </div>
    </Card>
  );
}
