import type { GcMapStored } from "@/lib/gc-api";
import { aggregateGc, type GcLine } from "@/lib/gc-analysis";

export interface GcSummary {
  lines: GcLine[];
  sides: Record<string, { rounds: number; ctWins: number }>;
}

/** Soma os mapas importados da GC: a linha de cada jogador do MeuMix e, por mapa, os rounds e as vitórias do CT. */
export function summarizeGc(rows: { map_id: string; data: unknown }[]): GcSummary {
  const maps = rows
    .map((r) => ({ ...(r.data as GcMapStored), mapId: r.map_id }))
    .filter((m) => Array.isArray(m.players) && Array.isArray(m.rounds));
  const sides: GcSummary["sides"] = {};
  for (const m of maps) {
    const s = (sides[m.mapId] ??= { rounds: 0, ctWins: 0 });
    for (const r of m.rounds) {
      if (!r.ct) continue;
      s.rounds += 1;
      if (r.w === r.ct) s.ctWins += 1;
    }
  }
  return { lines: aggregateGc(maps).filter((l) => l.userId), sides };
}
