"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PLAYER_SORTS, type PlayerSort } from "@/lib/player-sorts";
import { PROFILE_AXES, STYLE_LABEL } from "@/lib/gc-profile";
import { Select } from "../ui/input";
import { useRanks } from "./levels-context";

/** Ordenar e filtrar por nível (ou patente, se ligadas) e por perfil de jogo (mantém a busca na URL). */
export function PlayerFilters({
  sort,
  level,
  rank = null,
  style,
}: {
  sort: PlayerSort;
  level: number | null;
  /** Patente filtrada (1–18), com as patentes ligadas. */
  rank?: number | null;
  style: string | null;
}) {
  const ranks = useRanks();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params.toString());
    if (value) next.set(key, value);
    else next.delete(key);
    const qs = next.toString();
    router.push(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  return (
    <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto">
      <label className="sr-only" htmlFor="player-sort">
        Ordenar por
      </label>
      <Select
        id="player-sort"
        className="col-span-2 h-9 min-w-0 flex-1 text-sm sm:w-auto sm:flex-none"
        value={sort}
        onChange={(e) => set("ordem", e.target.value === "elo" ? null : e.target.value)}
      >
        {Object.entries(PLAYER_SORTS).map(([value, label]) => (
          <option key={value} value={value}>
            Ordenar: {label}
          </option>
        ))}
      </Select>
      <label className="sr-only" htmlFor="player-level">
        {ranks ? "Patente" : "Nível"}
      </label>
      <Select
        id="player-level"
        className="h-9 min-w-0 flex-1 text-sm sm:w-auto sm:flex-none"
        value={ranks ? (rank ?? "") : (level ?? "")}
        onChange={(e) => set(ranks ? "patente" : "nivel", e.target.value || null)}
      >
        {ranks ? (
          <>
            <option value="">Todas as patentes</option>
            {ranks.map((r) => (
              <option key={r.rank} value={r.rank}>
                {r.name}
              </option>
            ))}
          </>
        ) : (
          <>
            <option value="">Todos os níveis</option>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                Nível {n}
              </option>
            ))}
          </>
        )}
      </Select>
      <label className="sr-only" htmlFor="player-style">
        Perfil de jogo
      </label>
      <Select
        id="player-style"
        className="h-9 min-w-0 flex-1 text-sm sm:w-auto sm:flex-none"
        value={style ?? ""}
        onChange={(e) => set("perfil", e.target.value || null)}
        title="Perfil pelo radar da Gamers Club (a partir de 5 mapas na liga)"
      >
        <option value="">Todos os perfis</option>
        {PROFILE_AXES.map((ax) => (
          <option key={ax} value={ax}>
            {STYLE_LABEL[ax]}
          </option>
        ))}
        <option value="equilibrado">Equilibrado</option>
      </Select>
    </div>
  );
}
