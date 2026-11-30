/** Relógio e timers simulados para testar o agrupamento (só nos testes). */
export function fakeClock() {
  let t = 0;
  let seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => t,
    setTimer: (fn: () => void, ms: number) => {
      const id = ++seq;
      timers.set(id, { at: t + ms, fn });
      return id;
    },
    clearTimer: (id: unknown) => void timers.delete(id as number),
    advance(ms: number) {
      const end = t + ms;
      for (;;) {
        let nextId: number | null = null;
        for (const [id, x] of timers)
          if (x.at <= end && (nextId === null || x.at < timers.get(nextId)!.at)) nextId = id;
        if (nextId === null) break;
        const x = timers.get(nextId)!;
        timers.delete(nextId);
        t = x.at;
        x.fn();
      }
      t = end;
    },
  };
}

/** Sorteio repetível (para a simulação de muitos navegadores). */
export function seeded(seed: number) {
  // Mistura a semente (sementes vizinhas davam sorteios quase iguais).
  let s = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) >>> 0;
  s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35) >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
