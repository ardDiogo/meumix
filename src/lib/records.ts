/**
 * Recordes da liga: os melhores (e os piores) números já feitos nos mixes.
 * Só leitura do histórico (mixes finalizados e histórico de ELO); não grava nada.
 */
import { approxRating } from "./rating";
import { isLantern, playerResult, statsForPlayer } from "./stats";
import type { EloHistoryEntry, ID, MapId, Mix } from "@/types/domain";

export type RecordKey =
  | "kills"
  | "adr"
  | "rating"
  | "clutches"
  | "hs"
  | "eloGain"
  | "winStreak"
  | "mvps"
  | "worstKd"
  | "lossStreak"
  | "lanterns"
  | "baiter";

export interface RecordHolder {
  playerId: ID;
  value: number;
  /** Mix em que o recorde foi feito (sequências: o mix que fechou a sequência). */
  mixId: ID | null;
  mapId: MapId | null;
  date: string | null;
  /** Início da sequência (só nas sequências). */
  fromDate?: string | null;
  /** Mixes que entraram na média (só no "baiter"). */
  count?: number;
}

export interface LeagueRecord {
  key: RecordKey;
  holder: RecordHolder;
  /** Quem tinha o recorde antes (outro valor, menor). */
  previous: RecordHolder | null;
}

/** Mínimos para o número valer como recorde. */
export const RECORD_MIN = { hsKills: 15, kdRounds: 16, kdDeaths: 10, baiterMixes: 5 } as const;

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const r2 = (n: number) => Math.round(n * 100) / 100;

interface Line {
  playerId: ID;
  mix: Mix;
  kills: number;
  deaths: number;
  adr: number | null;
  rating: number | null;
  clutches: number | null;
  hs: number | null;
  kd: number | null;
}

/** Números de cada jogador em cada mix (soma dos mapas). */
function linesOf(mix: Mix): Line[] {
  const ids = new Set(mix.stats.map((s) => s.playerId));
  const out: Line[] = [];
  for (const playerId of ids) {
    const rows = statsForPlayer(mix, playerId);
    const kills = sum(rows.map((r) => r.kills));
    const deaths = sum(rows.map((r) => r.deaths));
    const assists = sum(rows.map((r) => r.assists));
    const rounds = sum(rows.filter((r) => r.roundsPlayed).map((r) => r.roundsPlayed!));
    const dmg = rows.filter((r) => r.damage != null && r.roundsPlayed);
    const kst = rows.filter((r) => r.kastRounds != null && r.roundsPlayed);
    const adrRaw = dmg.length ? sum(dmg.map((r) => r.damage!)) / sum(dmg.map((r) => r.roundsPlayed!)) : null;
    const kast = kst.length ? (sum(kst.map((r) => r.kastRounds!)) / sum(kst.map((r) => r.roundsPlayed!))) * 100 : null;
    const hsAll = rows.every((r) => r.headshotKills != null);
    const clAll = rows.every((r) => r.clutchesWon != null);
    out.push({
      playerId,
      mix,
      kills,
      deaths,
      adr: adrRaw == null ? null : Math.round(adrRaw * 10) / 10,
      rating: approxRating({
        kills,
        deaths,
        assists,
        rounds,
        adr: adrRaw == null ? null : r2(adrRaw),
        kast: kast == null ? null : r2(kast),
      }),
      clutches: clAll ? sum(rows.map((r) => r.clutchesWon!)) : null,
      hs:
        hsAll && kills >= RECORD_MIN.hsKills
          ? Math.round((sum(rows.map((r) => r.headshotKills!)) / kills) * 100)
          : null,
      kd: rounds >= RECORD_MIN.kdRounds && deaths >= RECORD_MIN.kdDeaths ? r2(kills / deaths) : null,
    });
  }
  return out;
}

/** Mapa do recorde: o único mapa do mix ou, numa série, o primeiro. */
const mapOf = (mix: Mix) => mix.maps[0]?.mapId ?? null;

/**
 * Percorre os candidatos em ordem de data e guarda quem bateu o recorde por último
 * e quem tinha antes. Empate não bate o recorde: fica com quem fez primeiro.
 */
function track(cands: RecordHolder[], better: (a: number, b: number) => boolean) {
  let holder: RecordHolder | null = null;
  let previous: RecordHolder | null = null;
  for (const c of cands) {
    if (!holder || better(c.value, holder.value)) {
      // O mesmo jogador melhorando a própria marca mantém o "antes" de outra pessoa.
      if (holder && holder.playerId !== c.playerId) previous = holder;
      holder = c;
    }
  }
  return holder ? { holder, previous } : null;
}

const byDate = (a: Mix, b: Mix) => a.scheduledAt.localeCompare(b.scheduledAt) || a.id.localeCompare(b.id);

/**
 * Calcula os recordes de uma lista de mixes finalizados.
 * `eligible` limita os donos (ex.: só jogadores com conta na liga).
 */
export function computeRecords(
  mixesIn: Mix[],
  history: EloHistoryEntry[],
  eligible?: (playerId: ID) => boolean,
): LeagueRecord[] {
  const ok = eligible ?? (() => true);
  const mixes = mixesIn.filter((m) => m.status === "finished").sort(byDate);
  const mixById = new Map(mixes.map((m) => [m.id, m]));
  const lines = mixes.flatMap(linesOf).filter((l) => ok(l.playerId));
  const at = (l: Line, value: number): RecordHolder => ({
    playerId: l.playerId,
    value,
    mixId: l.mix.id,
    mapId: mapOf(l.mix),
    date: l.mix.scheduledAt,
  });
  const pick = (get: (l: Line) => number | null) =>
    lines.flatMap((l) => {
      const v = get(l);
      return v == null ? [] : [at(l, v)];
    });
  const gt = (a: number, b: number) => a > b;
  const lt = (a: number, b: number) => a < b;

  const out: LeagueRecord[] = [];
  const add = (key: RecordKey, r: ReturnType<typeof track>, positive = true) => {
    if (r && (!positive || r.holder.value > 0)) out.push({ key, ...r });
  };

  add(
    "kills",
    track(
      pick((l) => l.kills),
      gt,
    ),
  );
  add(
    "adr",
    track(
      pick((l) => l.adr),
      gt,
    ),
  );
  add(
    "rating",
    track(
      pick((l) => l.rating),
      gt,
    ),
  );
  add(
    "clutches",
    track(
      pick((l) => l.clutches),
      gt,
    ),
  );
  add(
    "hs",
    track(
      pick((l) => l.hs),
      gt,
    ),
  );

  // Maior subida de ELO num mix (só mixes da lista).
  const gains = history
    .filter((h) => mixById.has(h.mixId) && ok(h.playerId))
    .map((h) => ({ h, mix: mixById.get(h.mixId)! }))
    .sort((a, b) => byDate(a.mix, b.mix) || a.h.playerId.localeCompare(b.h.playerId))
    .map(({ h, mix }) => ({
      playerId: h.playerId,
      value: h.eloAfter - h.eloBefore,
      mixId: mix.id,
      mapId: mapOf(mix),
      date: mix.scheduledAt,
    }));
  add("eloGain", track(gains, gt));

  // Sequências de vitórias e de derrotas (empate interrompe as duas).
  const winRuns: RecordHolder[] = [];
  const lossRuns: RecordHolder[] = [];
  const players = new Set(mixes.flatMap((m) => m.teams.flatMap((t) => t.playerIds)).filter(ok));
  for (const id of players) {
    let run = 0;
    let kind: "win" | "loss" | null = null;
    let start: Mix | null = null;
    const close = (end: Mix | null) => {
      if (!kind || !run || !end || !start) return;
      (kind === "win" ? winRuns : lossRuns).push({
        playerId: id,
        value: run,
        mixId: end.id,
        mapId: null,
        date: end.scheduledAt,
        fromDate: start.scheduledAt,
      });
    };
    let last: Mix | null = null;
    for (const mix of mixes) {
      const res = playerResult(mix, id);
      if (!res) continue;
      if (res === kind) run++;
      else {
        close(last);
        kind = res === "draw" ? null : res;
        run = kind ? 1 : 0;
        start = mix;
      }
      last = mix;
    }
    close(last);
  }
  const byHolderDate = (a: RecordHolder, b: RecordHolder) =>
    (a.date ?? "").localeCompare(b.date ?? "") || a.playerId.localeCompare(b.playerId);
  add("winStreak", track(winRuns.sort(byHolderDate), gt));

  // MVPs: total no período (o dono é quem tem mais; empate fica com quem chegou primeiro).
  const counter = (hit: (m: Mix, id: ID) => boolean) => {
    const count = new Map<ID, number>();
    const cands: RecordHolder[] = [];
    for (const mix of mixes)
      for (const id of mix.teams.flatMap((t) => t.playerIds)) {
        if (!ok(id) || !hit(mix, id)) continue;
        const n = (count.get(id) ?? 0) + 1;
        count.set(id, n);
        cands.push({ playerId: id, value: n, mixId: mix.id, mapId: mapOf(mix), date: mix.scheduledAt });
      }
    return cands;
  };
  add(
    "mvps",
    track(
      counter((m, id) => m.mvpPlayerId === id),
      gt,
    ),
  );

  add(
    "worstKd",
    track(
      pick((l) => l.kd),
      lt,
    ),
    false,
  );
  add("lossStreak", track(lossRuns.sort(byHolderDate), gt));
  add(
    "lanterns",
    track(
      counter((m, id) => isLantern(m, id)),
      gt,
    ),
  );

  // Baiter: menor média de first kills por mix (só mixes com o dado; mínimo de mixes).
  const fk = new Map<ID, { total: number; mixes: number; last: Mix }>();
  for (const mix of mixes) {
    for (const id of new Set(mix.stats.map((s) => s.playerId))) {
      if (!ok(id)) continue;
      const rows = statsForPlayer(mix, id);
      if (!rows.length || rows.some((r) => r.firstKills == null)) continue;
      const e = fk.get(id) ?? { total: 0, mixes: 0, last: mix };
      e.total += sum(rows.map((r) => r.firstKills!));
      e.mixes += 1;
      e.last = mix;
      fk.set(id, e);
    }
  }
  const baiter = [...fk.entries()]
    .filter(([, e]) => e.mixes >= RECORD_MIN.baiterMixes)
    .map(([playerId, e]) => ({ playerId, avg: r2(e.total / e.mixes), e }))
    .sort((a, b) => a.avg - b.avg || b.e.mixes - a.e.mixes || a.playerId.localeCompare(b.playerId))[0];
  if (baiter)
    out.push({
      key: "baiter",
      holder: {
        playerId: baiter.playerId,
        value: baiter.avg,
        mixId: null,
        mapId: null,
        date: baiter.e.last.scheduledAt,
        count: baiter.e.mixes,
      },
      previous: null,
    });
  return out;
}

/** O recorde batido mais recentemente (com dono anterior), se foi nos últimos `days` dias. */
export function latestBroken(records: LeagueRecord[], now: Date, days = 7) {
  const since = now.getTime() - days * 86_400_000;
  const fame = records.filter((r) => !SHAME_KEYS.has(r.key) && r.previous && r.holder.date);
  const recent = fame.filter((r) => new Date(r.holder.date!).getTime() >= since);
  return recent.sort((a, b) => b.holder.date!.localeCompare(a.holder.date!))[0] ?? null;
}

export const SHAME_KEYS: ReadonlySet<RecordKey> = new Set(["worstKd", "lossStreak", "lanterns", "baiter"]);
