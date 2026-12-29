"use client";

import { createContext, useContext } from "react";
import { LEVELS, type LevelDef } from "@/lib/levels";
import type { RankDef } from "@/lib/ranks";

const LevelsContext = createContext<readonly LevelDef[]>(LEVELS);
const RanksContext = createContext<readonly RankDef[] | null>(null);

/**
 * Disponibiliza as faixas de nível configuradas no admin para os componentes e, se
 * ligadas, as patentes (que tomam o lugar do círculo do nível na tela).
 */
export function LevelsProvider({
  levels,
  ranks = null,
  children,
}: {
  levels: readonly LevelDef[];
  ranks?: readonly RankDef[] | null;
  children: React.ReactNode;
}) {
  return (
    <LevelsContext.Provider value={levels}>
      <RanksContext.Provider value={ranks}>{children}</RanksContext.Provider>
    </LevelsContext.Provider>
  );
}

export const useLevels = () => useContext(LevelsContext);
/** Patentes ligadas (ou `null`: mostra o nível, como antes). */
export const useRanks = () => useContext(RanksContext);
