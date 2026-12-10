"use client";

import {
  ArrowLeftRight,
  CalendarClock,
  Eraser,
  Gauge,
  Handshake,
  Lightbulb,
  Plus,
  Scale,
  Search,
  Sparkles,
  Swords,
  UsersRound,
  X,
} from "lucide-react";
import { Fragment, useMemo, useState } from "react";
import { toast } from "sonner";
import { MapIcon } from "@/components/maps/map-icon";
import { StyleChip, TeamProfileCompare } from "@/components/registrations/team-profile-compare";
import { WinProbability } from "@/components/registrations/win-probability";
import { formatDecimal } from "@/lib/format";
import type { PickInfo } from "@/lib/pick-types";
import { playerStrength, suggestTeams, winProbability } from "@/lib/team-balance";
import {
  duels,
  EVEN_MAP_DIFF,
  fullTeamRecord,
  headToHead,
  mapRows,
  TEAM_SIZE,
  teamAvg,
  proposedStrengthParts,
  strengthParts,
  suggestSwaps,
  sumParts,
  swapImpact,
  teamPairs,
  vetoHints,
  type SimMix,
  type SwapChange,
  type SwapSuggestion,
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
  showStrength = false,
}: {
  players: SimPlayer[];
  mixes: SimMix[];
  pool: { id: MapId; name: string }[];
  initialA: string[];
  initialB: string[];
  /** Próximo mix 5 × 5: com a lista fechada, um clique traz os classificados. */
  nextMix?: { label: string; ids: string[]; needed: number } | null;
  /** Admins da liga: botão "Ver força" com a força de cada jogador aberta em partes (conferência). */
  showStrength?: boolean;
}) {
  const byId = useMemo(() => new Map(players.map((p) => [p.id, p])), [players]);
  const [teams, setTeams] = useState<{ a: string[]; b: string[] }>({ a: initialA, b: initialB });
  const [picking, setPicking] = useState<Side | null>(null);
  const [query, setQuery] = useState("");
  /** Times de antes do "Usar os 10 do próximo mix" (para o Desfazer). */
  const [undo, setUndo] = useState<{ a: string[]; b: string[] } | null>(null);
  /** Jogador marcado para troca (primeiro toque); o segundo toque decide. */
  const [selected, setSelected] = useState<string | null>(null);
  /** Última troca: times de antes (Desfazer, diferença de ELO) e quem trocou. */
  const [lastSwap, setLastSwap] = useState<{
    prev: { a: string[]; b: string[] };
    /** [quem saiu do time A, quem saiu do time B]. */
    ids: [string, string];
    text: string;
    /** Time de quem foi tocado primeiro: no celular, só ele aparece aberto no quadro. */
    focus: Side;
  } | null>(null);
  /** Trocas que aproximam a chance de 50% (botão "Sugerir troca") e qual delas está na faixa. */
  const [strengthOpen, setStrengthOpen] = useState(false);
  const [sug, setSug] = useState<{ list: SwapSuggestion[]; i: number } | null>(null);

  function update(next: { a: string[]; b: string[] }) {
    setTeams(next);
    setSelected(null);
    setLastSwap(null);
    setSug(null);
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
  const sideOf = (id: string): Side => (teams.a.includes(id) ? "a" : "b");
  const move = (id: string) => {
    const from = sideOf(id);
    const to: Side = from === "a" ? "b" : "a";
    if (teams[to].length >= TEAM_SIZE) return toast.info("O outro time já tem 5. Tire alguém de lá antes.");
    update({ [from]: teams[from].filter((x) => x !== id), [to]: [...teams[to], id] } as { a: string[]; b: string[] });
  };
  /** Troca dois jogadores de times diferentes; o placar de ELO mostra a diferença até a próxima mudança. */
  const swap = (x: string, y: string) => {
    const focus = sideOf(x);
    const [a, b] = focus === "a" ? [x, y] : [y, x];
    const prev = teams;
    const text = `${byId.get(a)?.name} e ${byId.get(b)?.name} trocaram de lado.`;
    update({ a: teams.a.map((id) => (id === a ? b : id)), b: teams.b.map((id) => (id === b ? a : id)) });
    setLastSwap({ prev, ids: [a, b], text, focus });
  };
  /** Toque no nome: marca; com alguém já marcado no outro time, troca os dois. */
  const tap = (id: string) => {
    if (!selected) return setSelected(id);
    if (selected === id) return setSelected(null);
    if (sideOf(selected) === sideOf(id)) return setSelected(id);
    swap(selected, id);
  };
  const suggest = () => {
    const list = suggestSwaps(A, B);
    if (!list.length)
      return toast.info("Nenhuma troca de um jogador deixa os times mais equilibrados do que já estão.");
    setSug({ list, i: 0 });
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
          <Button
            variant="outline"
            size="sm"
            onClick={suggest}
            disabled={!ready}
            className="border-win/50 text-win hover:border-win"
            title="Testa todas as trocas de um jogador por outro e mostra a que deixa a chance mais perto de 50%"
          >
            <Lightbulb /> Sugerir troca
          </Button>
          {showStrength && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setStrengthOpen(true)}
              title="Força de cada jogador na conta da chance de vitória (só admins veem)"
            >
              <Gauge /> Ver força
            </Button>
          )}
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
        {lastSwap && (
          <SwapPanel
            key={lastSwap.ids.join()}
            swap={lastSwap}
            byId={byId}
            A={A}
            B={B}
            nameA={nameA}
            nameB={nameB}
            pool={pool}
            onUndo={() => update(lastSwap.prev)}
          />
        )}
        {sug &&
          (() => {
            const s = sug.list[sug.i]!;
            const probNow = Math.round(
              winProbability(
                A.map((p) => p.balance),
                B.map((p) => p.balance),
              ) * 100,
            );
            return (
              <div className="flex flex-wrap items-center gap-2 border-b border-border bg-win/10 px-3 py-2 text-sm">
                <Lightbulb className="size-4 shrink-0 text-win" aria-hidden />
                <span className="min-w-0 flex-1">
                  <b>Para equilibrar:</b> trocar{" "}
                  <b>
                    {byId.get(s.a)?.name} ⇄ {byId.get(s.b)?.name}
                  </b>{" "}
                  deixa{" "}
                  <b className="tabular">
                    {s.probA}% × {100 - s.probA}%
                  </b>{" "}
                  <span className="text-muted">
                    (hoje {probNow}% × {100 - probNow}%)
                  </span>
                  .
                </span>
                <Button
                  variant="primary"
                  size="sm"
                  className="bg-win text-bg hover:bg-win/90"
                  onClick={() => swap(s.a, s.b)}
                >
                  Aplicar
                </Button>
                {sug.list.length > 1 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setSug({ ...sug, i: (sug.i + 1) % sug.list.length })}
                  >
                    Outra opção
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => setSug(null)}
                  aria-label="Fechar sugestão"
                  className="rounded p-0.5 text-subtle hover:text-fg"
                >
                  <X className="size-4" />
                </button>
              </div>
            );
          })()}
        <TeamsBoard
          A={A}
          B={B}
          nameA={nameA}
          nameB={nameB}
          info={info}
          selected={selected}
          swapped={lastSwap?.ids ?? null}
          prevAvg={
            lastSwap && {
              a: teamAvg(lastSwap.prev.a.map((id) => byId.get(id)!).filter(Boolean), (p) => p.elo),
              b: teamAvg(lastSwap.prev.b.map((id) => byId.get(id)!).filter(Boolean), (p) => p.elo),
            }
          }
          onTap={tap}
          onSwap={swap}
          onMoveHere={() => selected && move(selected)}
          onAdd={setPicking}
          onRemove={remove}
        />
        <p className="border-t border-border px-3 py-2 text-[11px] text-subtle">
          {selected ? (
            <>
              <b className="text-brand">{byId.get(selected)?.name} marcado.</b> Toque em um jogador do outro time para
              trocar os dois
              {teams[sideOf(selected) === "a" ? "b" : "a"].length < TEAM_SIZE &&
                " ou no espaço vazio para só mudar de time"}
              . Toque nele de novo para cancelar.
            </>
          ) : (
            <>
              ⇄ troca os dois jogadores da mesma linha. Toque em um nome e depois em outro do time adversário para
              trocar quaisquer dois. O endereço desta página guarda a simulação: dá para mandar no grupo.
            </>
          )}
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

      {showStrength && (
        <StrengthDialog open={strengthOpen} onOpenChange={setStrengthOpen} players={players} teams={teams} />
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

/**
 * Conferência (admins): a força de cada jogador na conta da chance de vitória, aberta em partes.
 * O total vem de playerStrength; as partes, de strengthParts (o teste garante que somam o mesmo).
 * A aba "Comparar com a proposta" mostra a força recalculada com a proposta, só para conferir:
 * nenhuma conta do site usa a proposta.
 */
function StrengthDialog({
  open,
  onOpenChange,
  players,
  teams,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  players: SimPlayer[];
  teams: { a: string[]; b: string[] };
}) {
  const inTeams = teams.a.length + teams.b.length > 0;
  const [onlyTeams, setOnlyTeams] = useState(true);
  const [compare, setCompare] = useState(false);
  const filter = inTeams && onlyTeams;
  const all = useMemo(() => {
    const list = players.map((p) => {
      const parts = strengthParts(p.balance);
      const prop = proposedStrengthParts(p.balance, { winRate: p.winRate, mixes: p.mixes });
      return { p, total: playerStrength(p.balance), parts, prop, propTotal: sumParts(prop) };
    });
    const rankBy = (f: (r: (typeof list)[number]) => number) =>
      new Map([...list].sort((x, y) => f(y) - f(x)).map((r, i) => [r.p.id, i + 1]));
    const now = rankBy((r) => r.total);
    const next = rankBy((r) => r.propTotal);
    return list.map((r) => ({ ...r, rankNow: now.get(r.p.id)!, rankNext: next.get(r.p.id)! }));
  }, [players]);
  const rows = all
    .filter((r) => !filter || teams.a.includes(r.p.id) || teams.b.includes(r.p.id))
    .sort((x, y) => (compare ? y.propTotal - x.propTotal : y.total - x.total));
  type Row = (typeof rows)[number];
  const d1 = (n: number) => formatDecimal(n, 1);
  const cols: [string, (r: Row) => string][] = [
    ["ELO ÷ 15", (r) => d1(r.parts.elo)],
    ["Vitórias", (r) => d1(r.parts.winRate)],
    ["MVP", (r) => d1(r.parts.mvp)],
    ["Lanterna", (r) => d1(r.parts.lantern)],
    ["Experiência", (r) => d1(r.parts.experience)],
    ["ADR", (r) => d1(r.parts.adr)],
    ["KAST", (r) => d1(r.parts.kast)],
    ["CSRep", (r) => d1(r.parts.csrep)],
  ];
  const raw: [string, (r: Row) => string][] = [
    ["ELO", (r) => int(r.p.balance.elo)],
    ["Jogos", (r) => int(r.p.balance.games)],
    ["% vit.", (r) => (r.p.balance.games ? pct((r.p.balance.wins / r.p.balance.games) * 100) : "—")],
    ["ADR real", (r) => (r.p.balance.adr == null ? "— (70)" : formatDecimal(r.p.balance.adr, 1))],
    ["KAST real", (r) => (r.p.balance.kast == null ? "— (65)" : pct(r.p.balance.kast))],
    ["HLTV", (r) => (r.p.balance.hltv == null ? "—" : formatDecimal(r.p.balance.hltv, 2))],
  ];
  const pair = (a: number, b: number) => `${d1(a)} → ${d1(b)}`;
  const cmp: [string, (r: Row) => React.ReactNode][] = [
    ["Vitórias (hoje → proposta)", (r) => pair(r.parts.winRate, r.prop.winRate)],
    [
      "% usada (hoje → proposta)",
      (r) =>
        `${r.p.balance.games ? pct((r.p.balance.wins / r.p.balance.games) * 100) : "—"} → ${r.p.mixes ? pct(r.p.winRate) : "—"}`,
    ],
    ["MVP (hoje → proposta)", (r) => pair(r.parts.mvp, r.prop.mvp)],
    ["Lanterna (hoje → proposta)", (r) => pair(r.parts.lantern, r.prop.lantern)],
    ["Mixes na liga", (r) => int(r.p.mixes)],
  ];
  // Chance dos times montados, hoje e com a proposta.
  const sumSide = (ids: string[], f: (r: (typeof all)[number]) => number) =>
    all.filter((r) => ids.includes(r.p.id)).reduce((s, r) => s + f(r), 0);
  const chance = (f: (r: (typeof all)[number]) => number) => {
    const a = sumSide(teams.a, f);
    const b = sumSide(teams.b, f);
    return a + b > 0 ? Math.round((a / (a + b)) * 100) : null;
  };
  const chanceNow = teams.a.length && teams.b.length ? chance((r) => r.total) : null;
  const chanceProp = teams.a.length && teams.b.length ? chance((r) => r.propTotal) : null;
  const th = "px-2 py-1.5 text-right font-medium whitespace-nowrap text-muted";
  const td = "px-2 py-1.5 text-right whitespace-nowrap tabular";
  const tab = (on: boolean) =>
    cn("rounded-md px-3 py-1.5 text-sm font-medium", on ? "bg-surface-3 text-fg" : "text-muted hover:text-fg");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-6xl"
        title="Força de cada jogador"
        description="Mesma conta da chance de vitória: a chance de um time é a soma das forças dele dividida pela soma das forças dos dois times. Só admins veem esta tabela."
      >
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <div className="flex gap-1 rounded-lg border border-border p-0.5">
            <button type="button" className={tab(!compare)} onClick={() => setCompare(false)}>
              Força de hoje
            </button>
            <button type="button" className={tab(compare)} onClick={() => setCompare(true)}>
              Comparar com a proposta
            </button>
          </div>
          {inTeams && (
            <label className="ml-auto flex items-center gap-2 text-sm">
              <input type="checkbox" checked={onlyTeams} onChange={(e) => setOnlyTeams(e.target.checked)} />
              Só os jogadores dos times montados
            </label>
          )}
        </div>
        {compare && (
          <div className="mb-2 rounded-md border border-brand/40 bg-brand/10 px-3 py-2 text-xs">
            <b>Proposta, só para conferência</b> (o site continua usando a força de hoje): 1) vitórias = séries vencidas
            ÷ mixes na liga, a mesma &quot;Vitórias na liga&quot; do site, no lugar de mapas vencidos ÷ mixes; 2) MVP e
            lanterna puxados para a média (1 em 10) com poucos jogos, como já é feito com as vitórias. O resto não muda.
            {chanceNow != null && chanceProp != null && (
              <span className="mt-1 block">
                Chance dos times montados: hoje{" "}
                <b className="tabular">
                  {chanceNow}% × {100 - chanceNow}%
                </b>{" "}
                · com a proposta{" "}
                <b className="tabular">
                  {chanceProp}% × {100 - chanceProp}%
                </b>
              </span>
            )}
          </div>
        )}
        <div className="max-h-[60vh] overflow-auto rounded-md border border-border">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 bg-surface-2">
              <tr>
                <th className={th}>#</th>
                <th className={cn(th, "text-left")}>Jogador</th>
                {compare ? (
                  <>
                    <th className={th}>Hoje</th>
                    <th className={cn(th, "text-brand")}>Proposta</th>
                    <th className={th}>Dif.</th>
                    <th className={th}>Posição</th>
                    {cmp.map(([h], i) => (
                      <th key={h} className={cn(th, i === 0 && "border-l border-border")}>
                        {h}
                      </th>
                    ))}
                  </>
                ) : (
                  <>
                    <th className={cn(th, "text-brand")}>Força</th>
                    {cols.map(([h]) => (
                      <th key={h} className={th}>
                        {h}
                      </th>
                    ))}
                    {raw.map(([h], i) => (
                      <th key={h} className={cn(th, i === 0 && "border-l border-border")}>
                        {h}
                      </th>
                    ))}
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const side = teams.a.includes(r.p.id) ? "a" : teams.b.includes(r.p.id) ? "b" : null;
                const diff = r.propTotal - r.total;
                const moved = r.rankNow - r.rankNext;
                return (
                  <tr key={r.p.id} className="border-t border-border">
                    <td className={cn(td, "text-subtle")}>{i + 1}</td>
                    <td className="px-2 py-1.5 text-left font-medium whitespace-nowrap">
                      {side && (
                        <span
                          aria-hidden
                          className={cn(
                            "mr-1.5 inline-block size-2 rounded-full",
                            side === "a" ? "bg-team-a" : "bg-team-b",
                          )}
                        />
                      )}
                      {r.p.name}
                    </td>
                    {compare ? (
                      <>
                        <td className={cn(td, "text-muted")}>{d1(r.total)}</td>
                        <td className={cn(td, "font-bold text-brand")}>{d1(r.propTotal)}</td>
                        <td
                          className={cn(
                            td,
                            "font-semibold",
                            diff > 0.05 ? "text-win" : diff < -0.05 ? "text-loss" : "text-muted",
                          )}
                        >
                          {diff > 0 ? "+" : diff < 0 ? "−" : ""}
                          {d1(Math.abs(diff))}
                        </td>
                        <td className={cn(td, moved > 0 ? "text-win" : moved < 0 ? "text-loss" : "text-muted")}>
                          {r.rankNow}º → {r.rankNext}º
                        </td>
                        {cmp.map(([h, f], j) => (
                          <td key={h} className={cn(td, "text-muted", j === 0 && "border-l border-border")}>
                            {f(r)}
                          </td>
                        ))}
                      </>
                    ) : (
                      <>
                        <td className={cn(td, "font-bold text-brand")}>{d1(r.total)}</td>
                        {cols.map(([h, f]) => (
                          <td key={h} className={td}>
                            {f(r)}
                          </td>
                        ))}
                        {raw.map(([h, f], j) => (
                          <td key={h} className={cn(td, "text-muted", j === 0 && "border-l border-border")}>
                            {f(r)}
                          </td>
                        ))}
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-subtle">
          Força = ELO ÷ 15 + vitórias × 40 + MVPs por jogo × 30 − lanternas por jogo × 20 + jogos ÷ 3 (até 10) + ADR ×
          0,1 + KAST × 0,1 + (HLTV − 1) × 15. Com menos de 30 jogos, a % de vitórias é puxada para 50%. Sem ADR/KAST,
          conta 70/65. A posição é entre todos os jogadores da liga.
        </p>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Quadro depois de uma troca: uma frase de resumo e, para cada time, a chance de vitória antes e
 * depois e as maiores mudanças (Força, Estilo, Mapas) com o valor de quem saiu e de quem entrou.
 * No celular, só o time tocado primeiro fica aberto; o outro (o espelho) num botão.
 */
function SwapPanel({
  swap,
  byId,
  A,
  B,
  nameA,
  nameB,
  pool,
  onUndo,
}: {
  swap: { prev: { a: string[]; b: string[] }; ids: [string, string]; text: string; focus: Side };
  byId: Map<string, SimPlayer>;
  A: SimPlayer[];
  B: SimPlayer[];
  nameA: string;
  nameB: string;
  pool: { id: MapId; name: string }[];
  onUndo: () => void;
}) {
  const [showOther, setShowOther] = useState(false);
  const of = (ids: string[]) => ids.map((id) => byId.get(id)!).filter(Boolean);
  const before = { a: of(swap.prev.a), b: of(swap.prev.b) };
  const mapIds = pool.map((m) => m.id);
  const mapName = (id: MapId) => pool.find((m) => m.id === id)?.name ?? id;
  const impact = {
    a: swapImpact({ team: before.a, rival: before.b }, { team: A, rival: B }, mapIds, mapName),
    b: swapImpact({ team: before.b, rival: before.a }, { team: B, rival: A }, mapIds, mapName),
  };
  const [outA, outB] = swap.ids;
  const other: Side = swap.focus === "a" ? "b" : "a";
  const name = (id: string) => byId.get(id)?.name ?? "";

  // Resumo: quem ficou mais forte, ou "neutra" quando a chance não mexe.
  const dA = impact.a.win.to - impact.a.win.from;
  const stronger: Side | null = dA > 0 ? "a" : dA < 0 ? "b" : null;
  const fairer = stronger != null && Math.abs(impact.a.win.to - 50) < Math.abs(impact.a.win.from - 50);
  const touched = (["estilo", "mapas"] as const).filter((g) => impact.a.groups[g].length || impact.b.groups[g].length);
  const extra = touched.length
    ? ` Muda ${touched.map((g) => (g === "estilo" ? "o estilo" : "alguns mapas")).join(" e ")}.`
    : "";

  const sideBox = (side: Side) => {
    const r = impact[side];
    const inId = side === "a" ? outB : outA;
    const outId = side === "a" ? outA : outB;
    const d = r.win.to - r.win.from;
    const empty = !r.groups.forca.length && !r.groups.estilo.length && !r.groups.mapas.length;
    return (
      <div
        key={side}
        className={cn(
          "min-w-0 p-3 sm:px-4",
          side === "b" && "border-t border-border md:border-t-0 md:border-l",
          side === other && !showOther && "hidden md:block",
        )}
      >
        <div className="flex flex-wrap items-baseline gap-x-2">
          <span className={cn("font-display text-xs font-bold tracking-wider uppercase", SIDE[side].text)}>
            {side === "a" ? nameA : nameB}
          </span>
          <span className="text-xs text-muted">
            entrou <b className="text-fg">{name(inId)}</b> · saiu {name(outId)}
          </span>
        </div>
        <div className="mt-2 flex items-baseline gap-2 text-sm text-muted">
          Chance de vitória <b className="font-display text-xl text-fg tabular">{r.win.to}%</b>
          <span>era {r.win.from}%</span>
          {d !== 0 && (
            <b className={cn("tabular", d > 0 ? "text-win" : "text-loss")}>
              {d > 0 ? "+" : ""}
              {d}
            </b>
          )}
        </div>
        <ChangeList title="Força" items={r.groups.forca} outName={name(outId)} inName={name(inId)} />
        <ChangeList title="Estilo" items={r.groups.estilo} outName={name(outId)} inName={name(inId)} />
        <ChangeList title="Mapas" items={r.groups.mapas} outName={name(outId)} inName={name(inId)} />
        {empty && <p className="mt-2 text-xs text-subtle">Nenhum número mudou o bastante para destacar.</p>}
      </div>
    );
  };
  return (
    <div className="border-b border-border">
      <div className="flex flex-wrap items-center gap-2 border-b border-border bg-brand/10 px-3 py-2 text-sm">
        <ArrowLeftRight className="size-4 shrink-0 text-brand" aria-hidden />
        <span className="min-w-0 flex-1">{swap.text}</span>
        <Button variant="ghost" size="sm" onClick={onUndo}>
          Desfazer
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border px-3 py-2 text-sm sm:px-4">
        {fairer ? (
          <>
            <span className="rounded-full bg-win/15 px-2 py-0.5 text-[11px] font-bold tracking-wide text-win uppercase">
              Mais equilibrado
            </span>
            <span>
              Os times ficam mais equilibrados:{" "}
              <b className="tabular">
                {impact.a.win.from}% × {impact.b.win.from}% → {impact.a.win.to}% × {impact.b.win.to}%
              </b>
              .{extra}
            </span>
          </>
        ) : stronger ? (
          <>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase",
                stronger === "a" ? "bg-team-a/15 text-team-a" : "bg-team-b/15 text-team-b",
              )}
            >
              +{Math.abs(dA)} para o {stronger === "a" ? nameA : nameB}
            </span>
            <span>
              {stronger === "a" ? nameA : nameB} fica mais forte:{" "}
              <b className="tabular">
                {impact[stronger].win.from}% → {impact[stronger].win.to}%
              </b>
              .{extra}
            </span>
          </>
        ) : (
          <>
            <span className="rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-bold tracking-wide uppercase">
              Troca neutra
            </span>
            <span>
              A chance de vitória não muda:{" "}
              <b className="tabular">
                {impact.a.win.to}% × {impact.b.win.to}%
              </b>
              .{extra}
            </span>
          </>
        )}
      </div>
      <div className="grid md:grid-cols-2">
        {sideBox("a")}
        {sideBox("b")}
      </div>
      {!showOther && (
        <button
          type="button"
          onClick={() => setShowOther(true)}
          className="w-full border-t border-border py-2 text-xs text-muted hover:text-fg md:hidden"
        >
          Ver {other === "a" ? nameA : nameB} (espelho)
        </button>
      )}
    </div>
  );
}

function ChangeList({
  title,
  items,
  outName,
  inName,
}: {
  title: string;
  items: SwapChange[];
  outName: string;
  inName: string;
}) {
  if (!items.length) return null;
  const fmt = (c: SwapChange, n: number) =>
    c.format === "dec" ? formatDecimal(n, 2) : c.format === "pct" ? pct(n) : int(n);
  const diff = (c: SwapChange) => {
    const d = c.to - c.from;
    const abs = Math.abs(d);
    return `${d > 0 ? "+" : "−"}${c.format === "dec" ? formatDecimal(abs, 2) : Math.round(abs)}`;
  };
  const who = (c: SwapChange, n: number | null, games: number | undefined) =>
    n == null ? "—" : `${fmt(c, n)}${games ? ` (${games} ${games === 1 ? "jogo" : "jogos"})` : ""}`;
  return (
    <div className="mt-2.5">
      <div className="text-[10px] tracking-wider text-subtle uppercase">{title}</div>
      <ul className="mt-0.5 space-y-1">
        {items.map((c) => {
          const good = c.to > c.from;
          return (
            <li key={c.key} className="text-sm">
              <div className="flex items-center gap-2">
                <span
                  aria-hidden
                  className={cn(
                    "flex size-4 shrink-0 items-center justify-center rounded text-[9px]",
                    good ? "bg-win/15 text-win" : "bg-loss/15 text-loss",
                  )}
                >
                  {good ? "▲" : "▼"}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {c.label}
                  {c.few && (
                    <span className="ml-1.5 rounded border border-team-b/40 px-1 text-[10px] text-team-b">
                      poucos jogos
                    </span>
                  )}
                </span>
                <span className="text-xs text-muted tabular">
                  {fmt(c, c.from)} → {fmt(c, c.to)}
                </span>
                <b className={cn("w-12 text-right text-xs tabular", good ? "text-win" : "text-loss")}>{diff(c)}</b>
              </div>
              {(c.out != null || c.in != null) && (
                <div className="pl-6 text-[11px] text-subtle">
                  sai <b className="font-semibold text-muted">{outName}</b> {who(c, c.out, c.games?.out)} · entra{" "}
                  <b className="font-semibold text-muted">{inName}</b> {who(c, c.in, c.games?.in)}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const byElo = (t: SimPlayer[]) => [...t].sort((x, y) => y.elo - x.elo);

/**
 * Os dois times lado a lado (também no celular), cada um do mais forte para o mais fraco,
 * com ⇄ entre as linhas para trocar os dois jogadores da mesma posição. A ordem é só de exibição.
 */
function TeamsBoard({
  A,
  B,
  nameA,
  nameB,
  info,
  selected,
  swapped,
  prevAvg,
  onTap,
  onSwap,
  onMoveHere,
  onAdd,
  onRemove,
}: {
  A: SimPlayer[];
  B: SimPlayer[];
  nameA: string;
  nameB: string;
  info: Record<string, PickInfo>;
  selected: string | null;
  swapped: [string, string] | null;
  prevAvg: { a: number | null; b: number | null } | null;
  onTap: (id: string) => void;
  onSwap: (x: string, y: string) => void;
  onMoveHere: () => void;
  onAdd: (side: Side) => void;
  onRemove: (id: string) => void;
}) {
  const sorted = { a: byElo(A), b: byElo(B) };
  const selSide: Side | null = selected ? (A.some((p) => p.id === selected) ? "a" : "b") : null;
  // Grade de 3 colunas: as caixas dos times ficam atrás (mesmas linhas), e as linhas se alinham com o ⇄.
  const box = (col: number): React.CSSProperties => ({ gridColumn: col, gridRow: `1 / span ${TEAM_SIZE + 1}` });
  const cell = (col: number, row: number): React.CSSProperties => ({ gridColumn: col, gridRow: row });

  function slot(side: Side, i: number) {
    const p = sorted[side][i];
    const team = sorted[side];
    if (!p) {
      if (i !== team.length) return null;
      const moveHere = selSide != null && selSide !== side;
      return (
        <button
          type="button"
          onClick={moveHere ? onMoveHere : () => onAdd(side)}
          className={cn(
            "flex h-11 w-full items-center justify-center gap-1.5 rounded-md border border-dashed text-xs text-muted sm:h-12 sm:text-sm",
            moveHere ? "border-brand text-brand" : "border-border-strong hover:border-brand hover:text-brand",
          )}
        >
          {moveHere ? (
            <>
              <ArrowLeftRight className="size-4" /> Mover para cá
            </>
          ) : (
            <>
              <Plus className="size-4" /> Escolher<span className="hidden sm:inline"> jogador</span>
            </>
          )}
        </button>
      );
    }
    const isSel = selected === p.id;
    const target = selSide != null && selSide !== side;
    return (
      <div
        className={cn(
          "flex h-11 items-center gap-1.5 rounded-md border bg-surface-2/60 px-1.5 sm:h-12 sm:gap-2.5 sm:px-2.5",
          isSel
            ? "border-brand bg-brand/10 ring-1 ring-brand"
            : swapped?.includes(p.id)
              ? "border-brand/60 bg-brand/10"
              : target
                ? "border-dashed border-brand/60"
                : "border-border",
        )}
      >
        <button
          type="button"
          onClick={() => onTap(p.id)}
          title={target ? `Trocar com ${p.name}` : isSel ? "Cancelar" : "Marcar para trocar"}
          aria-pressed={isSel}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left sm:gap-2.5"
        >
          <Avatar name={p.name} src={p.avatarUrl} size="sm" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium sm:text-base">{p.name}</span>
          {target && <span className="hidden text-[11px] text-brand md:inline">trocar</span>}
        </button>
        <span className="hidden sm:contents">
          <StyleChip info={info[p.id]} />
          <LevelBadge elo={p.elo} />
        </span>
        <span
          className={cn("w-8 text-right text-[11px] text-muted tabular sm:block sm:w-10 sm:text-xs", isSel && "hidden")}
        >
          {p.elo}
        </span>
        <button
          type="button"
          onClick={() => onRemove(p.id)}
          aria-label={`Tirar ${p.name}`}
          className={cn("rounded p-0.5 text-subtle hover:text-fg", !isSel && "hidden sm:block")}
        >
          <X className="size-4" />
        </button>
      </div>
    );
  }

  function header(side: Side, title: string, team: SimPlayer[]) {
    const avg = teamAvg(team, (p) => p.elo);
    const before = prevAvg?.[side];
    const diff = avg != null && before != null ? Math.round(avg) - Math.round(before) : 0;
    return (
      <div className="flex h-10 flex-col justify-center gap-0 sm:h-6 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
        <span className={cn("truncate font-display text-sm font-bold tracking-wider uppercase", SIDE[side].text)}>
          {title}
        </span>
        <span className="shrink-0 truncate text-[11px] text-muted sm:text-xs">
          {avg != null && (
            <>
              <span className="hidden sm:inline">ELO médio </span>
              <span className="sm:hidden">média </span>
              <b className="text-fg tabular">{int(avg)}</b>
              {diff !== 0 && (
                <span className={cn("ml-1 tabular", diff > 0 ? "text-win" : "text-loss")}>
                  {diff > 0 ? "+" : ""}
                  {diff}
                </span>
              )}{" "}
              ·{" "}
            </>
          )}
          {team.length}/{TEAM_SIZE}
        </span>
      </div>
    );
  }

  return (
    <div
      className="grid gap-x-2 gap-y-2 p-3 sm:gap-x-4 sm:p-4"
      style={{
        gridTemplateColumns: "minmax(0,1fr) auto minmax(0,1fr)",
        gridTemplateRows: `auto repeat(${TEAM_SIZE}, auto)`,
      }}
    >
      <div aria-hidden className={cn("-m-1.5 rounded-lg border sm:-m-2", SIDE.a.border)} style={box(1)} />
      <div aria-hidden className={cn("-m-1.5 rounded-lg border sm:-m-2", SIDE.b.border)} style={box(3)} />
      <div style={cell(1, 1)}>{header("a", nameA, A)}</div>
      <span
        className="flex h-10 items-center justify-center font-display text-[11px] font-bold text-subtle sm:h-6 sm:text-xs"
        style={cell(2, 1)}
      >
        VS
      </span>
      <div style={cell(3, 1)}>{header("b", nameB, B)}</div>
      {Array.from({ length: TEAM_SIZE }, (_, i) => {
        const a = sorted.a[i];
        const b = sorted.b[i];
        const hot = !!swapped && !!a && !!b && swapped.includes(a.id) && swapped.includes(b.id);
        return (
          <Fragment key={i}>
            <div className="relative min-w-0" style={cell(1, i + 2)}>
              {slot("a", i)}
            </div>
            <div className="flex items-center justify-center" style={cell(2, i + 2)}>
              {a && b && (
                <button
                  type="button"
                  onClick={() => onSwap(a.id, b.id)}
                  title={`Trocar ${a.name} e ${b.name} de lado`}
                  aria-label={`Trocar ${a.name} e ${b.name} de lado`}
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full border bg-surface-2 sm:size-8",
                    hot
                      ? "border-brand bg-brand/10 text-brand"
                      : "border-border-strong text-muted hover:border-brand hover:text-brand",
                  )}
                >
                  <ArrowLeftRight className="size-3.5 sm:size-4" />
                </button>
              )}
            </div>
            <div className="relative min-w-0" style={cell(3, i + 2)}>
              {slot("b", i)}
            </div>
          </Fragment>
        );
      })}
    </div>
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
          size="lg"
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
