/**
 * Rivalidades de um jogador: carrasco, freguês, parceiro e pé-frio.
 * Só leitura do histórico de mixes finalizados.
 */
import { playerResult, playerSide } from "./stats";
import type { ID, Mix } from "@/types/domain";

export type RivalKind = "carrasco" | "fregues" | "parceiro" | "pefrio";

export interface Rival {
  kind: RivalKind;
  playerId: ID;
  /** Mixes contra (carrasco/freguês) ou juntos (parceiro/pé-frio). */
  games: number;
  /** Vitórias suas nesses mixes. */
  wins: number;
  losses: number;
  /** Últimos resultados seus, do mais antigo ao mais recente. */
  recent: ("win" | "loss" | "draw")[];
}

/** Mínimo de mixes contra ou junto para entrar. */
export const RIVAL_MIN_GAMES = 3;
const RECENT = 6;

type Tally = { games: number; wins: number; losses: number; recent: ("win" | "loss" | "draw")[] };

export function computeRivalries(me: ID, mixes: Mix[], eligible?: (id: ID) => boolean): Rival[] {
  const ok = eligible ?? (() => true);
  const vs = new Map<ID, Tally>();
  const with_ = new Map<ID, Tally>();
  const sorted = mixes
    .filter((m) => m.status === "finished")
    .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt) || a.id.localeCompare(b.id));
  for (const mix of sorted) {
    const side = playerSide(mix, me);
    const res = playerResult(mix, me);
    if (!side || !res) continue;
    for (const team of mix.teams)
      for (const id of team.playerIds) {
        if (id === me || !ok(id)) continue;
        const map = team.side === side ? with_ : vs;
        const t = map.get(id) ?? { games: 0, wins: 0, losses: 0, recent: [] };
        t.games++;
        if (res === "win") t.wins++;
        if (res === "loss") t.losses++;
        t.recent.push(res);
        map.set(id, t);
      }
  }
  const rate = (t: Tally) => t.wins / t.games;
  const pick = (map: Map<ID, Tally>, best: boolean, keep: (t: Tally) => boolean) => {
    const list = [...map.entries()].filter(([, t]) => t.games >= RIVAL_MIN_GAMES && keep(t));
    list.sort(([ia, a], [ib, b]) => {
      const d = best ? rate(b) - rate(a) : rate(a) - rate(b);
      if (d) return d;
      // Empate: mais jogos (mais significativo), depois mais vitórias/derrotas, depois o id.
      return b.games - a.games || (best ? b.wins - a.wins : b.losses - a.losses) || ia.localeCompare(ib);
    });
    return list[0] ?? null;
  };
  const out: Rival[] = [];
  const add = (kind: RivalKind, hit: [ID, Tally] | null) => {
    if (!hit) return;
    const [playerId, t] = hit;
    out.push({ kind, playerId, games: t.games, wins: t.wins, losses: t.losses, recent: t.recent.slice(-RECENT) });
  };
  add(
    "carrasco",
    pick(vs, false, (t) => t.losses > t.wins),
  );
  add(
    "fregues",
    pick(vs, true, (t) => t.wins > t.losses),
  );
  add(
    "parceiro",
    pick(with_, true, (t) => t.wins > t.losses),
  );
  add(
    "pefrio",
    pick(with_, false, (t) => t.losses > t.wins),
  );
  return out;
}
