/** Testes do motor de insígnias: `npm run test:badges`. */
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeBadges, type EngineBadge, type EngineMatch, type EngineRecord } from "./badge-engine";

const FOGUINHO: EngineBadge = { id: "b-fog", rule: "win_streak", params: { n: 3 } };
const PE_FRIO: EngineBadge = { id: "b-pe", rule: "loss_streak", params: { n: 3 } };
const REI: EngineBadge = { id: "b-rei", rule: "ranking_leader", params: { min_mixes: 1 } };
const MVP: EngineBadge = { id: "b-mvp", rule: "latest_mvp" };
const VETERANO: EngineBadge = { id: "b-vet", rule: "veteran", params: { mixes: 2 } };
const CONSISTENTE: EngineBadge = { id: "b-con", rule: "consistent", params: { mixes: 2, min_rating: 0.9 } };
const REI_MAPA: EngineBadge = { id: "b-map", rule: "map_king", params: { min_maps: 2, min_win_rate: 60 } };
const LANTERNA: EngineBadge = { id: "b-lan", rule: "latest_lanterna" };
const LANTERNA_VERMELHA: EngineBadge = { id: "b-lv", rule: "lanterna_streak", params: { n: 3 } };
const FOGUETE: EngineBadge = { id: "b-fgt", rule: "rank_climber", params: { positions: 2, window: 1 } };

let seq = 0;
const rec = (userId: string, team: "A" | "B", extra: Partial<EngineRecord> = {}): EngineRecord => ({
  userId,
  team,
  kills: 20,
  deaths: 15,
  assists: 5,
  adr: 85,
  kast: 75,
  isMvp: false,
  eloAfter: null,
  ...extra,
});
/** Mix com mapas [placarA, placarB] (null = não jogado). ARD no time A, BARKER no B. */
function mix(scores: [number | null, number | null][], extra: { records?: EngineRecord[] } = {}): EngineMatch {
  seq++;
  const day = String(seq).padStart(2, "0");
  return {
    id: `m${seq}`,
    date: `2026-09-${day}`,
    finalizedAt: `2026-09-${day}T23:30:00Z`,
    maps: scores.map(([a, b], i) => ({ mapId: ["de_mirage", "de_inferno", "de_nuke"][i % 3]!, scoreA: a, scoreB: b })),
    records: extra.records ?? [rec("ard", "A"), rec("barker", "B")],
  };
}
const W: [number, number] = [13, 7]; // A vence
const L: [number, number] = [7, 13]; // B vence
const of = (rows: ReturnType<typeof computeBadges>["rows"], badgeId: string, userId: string) =>
  rows.filter((r) => r.badgeId === badgeId && r.userId === userId);
const active = (rows: ReturnType<typeof computeBadges>["rows"], badgeId: string, userId: string) =>
  of(rows, badgeId, userId).filter((r) => r.deactivatedAt == null);

describe("Foguinho (vitórias seguidas em mapas)", () => {
  it("3 vitórias seguidas concedem Foguinho", () => {
    const { rows } = computeBadges({ matches: [mix([W, W]), mix([W])], badges: [FOGUINHO] });
    assert.equal(active(rows, "b-fog", "ard").length, 1);
    assert.equal(of(rows, "b-fog", "barker").length, 0);
  });

  it("2 vitórias não bastam e o progresso mostra 2/3", () => {
    const { rows, progress } = computeBadges({ matches: [mix([W, W])], badges: [FOGUINHO] });
    assert.equal(of(rows, "b-fog", "ard").length, 0);
    const p = progress.find((x) => x.userId === "ard" && x.badgeId === "b-fog")!;
    assert.deepEqual([p.current, p.target], [2, 3]);
    assert.match(p.detail, /2 de 3 mapas/);
  });

  it("uma derrota desativa (sem apagar o histórico) e nova sequência conquista de novo", () => {
    const { rows } = computeBadges({ matches: [mix([W, W, W]), mix([L]), mix([W, W, W])], badges: [FOGUINHO] });
    const all = of(rows, "b-fog", "ard");
    assert.equal(all.length, 2, "duas conquistas no histórico");
    assert.ok(all[0]!.deactivatedAt, "a primeira foi encerrada");
    assert.match(all[0]!.endReason!, /derrota/);
    assert.equal(all[1]!.deactivatedAt, null, "a segunda está ativa");
    assert.notEqual(all[0]!.sourceRef, all[1]!.sourceRef);
  });

  it("após a derrota, sem nova sequência, fica só no histórico", () => {
    const { rows } = computeBadges({ matches: [mix([W, W, W]), mix([L])], badges: [FOGUINHO] });
    assert.equal(of(rows, "b-fog", "ard").length, 1);
    assert.equal(active(rows, "b-fog", "ard").length, 0);
  });

  it("mapa não jogado ou empatado não conta nem quebra a sequência", () => {
    const { rows } = computeBadges({ matches: [mix([W, [null, null], W]), mix([[12, 12], W])], badges: [FOGUINHO] });
    assert.equal(active(rows, "b-fog", "ard").length, 1);
  });

  it("não mistura jogadores: o rival não ganha nada", () => {
    const { rows } = computeBadges({ matches: [mix([W, W, W])], badges: [FOGUINHO] });
    assert.equal(of(rows, "b-fog", "barker").length, 0);
  });
});

describe("Pé Frio (derrotas seguidas em mapas)", () => {
  it("3 derrotas concedem Pé Frio e uma vitória encerra", () => {
    const one = computeBadges({ matches: [mix([L, L, L])], badges: [PE_FRIO] });
    assert.equal(active(one.rows, "b-pe", "ard").length, 1);
    const two = computeBadges({ matches: [mix([L, L, L]), mix([W])], badges: [PE_FRIO] });
    assert.equal(active(two.rows, "b-pe", "ard").length, 0);
    assert.match(of(two.rows, "b-pe", "ard")[0]!.endReason!, /vitória/);
  });
});

describe("Rei do Mix (liderança do ranking)", () => {
  it("concede ao líder e passa para quem o ultrapassa", () => {
    const m1 = mix([W], { records: [rec("ard", "A", { eloAfter: 1100 }), rec("barker", "B", { eloAfter: 900 })] });
    const m2 = mix([L, L], { records: [rec("ard", "A", { eloAfter: 950 }), rec("barker", "B", { eloAfter: 1050 })] });
    const first = computeBadges({ matches: [m1], badges: [REI] });
    assert.equal(active(first.rows, "b-rei", "ard").length, 1);
    const second = computeBadges({ matches: [m1, m2], badges: [REI] });
    assert.equal(active(second.rows, "b-rei", "ard").length, 0);
    assert.equal(active(second.rows, "b-rei", "barker").length, 1);
    assert.equal(of(second.rows, "b-rei", "ard").length, 1, "o reinado do ard fica no histórico");
  });

  it("respeita o mínimo de mixes para ser elegível", () => {
    const strict = { ...REI, params: { min_mixes: 2 } };
    const { rows } = computeBadges({
      matches: [mix([W], { records: [rec("ard", "A", { eloAfter: 1100 }), rec("barker", "B", { eloAfter: 900 })] })],
      badges: [strict],
    });
    assert.equal(rows.length, 0);
  });

  it("empate de ELO: desempata pela taxa de vitória", () => {
    const { rows } = computeBadges({
      matches: [mix([L], { records: [rec("ard", "A", { eloAfter: 1000 }), rec("barker", "B", { eloAfter: 1000 })] })],
      badges: [REI],
    });
    assert.equal(active(rows, "b-rei", "barker").length, 1);
  });

  it("ajuste manual de ELO depois do último mix muda o líder", () => {
    const m1 = mix([W], { records: [rec("ard", "A", { eloAfter: 1100 }), rec("barker", "B", { eloAfter: 900 })] });
    const { rows } = computeBadges({
      matches: [m1],
      badges: [REI],
      currentElo: new Map([
        ["ard", 1000],
        ["barker", 1200],
      ]),
      now: "2026-10-19T12:00:00.000Z",
    });
    assert.equal(active(rows, "b-rei", "barker").length, 1);
    assert.equal(active(rows, "b-rei", "ard").length, 0);
  });
});

describe("Resultados editados e reprocessamento", () => {
  it("corrigir um placar recalcula as conquistas afetadas", () => {
    const m1 = mix([W, W]);
    const m2 = mix([W]);
    const before = computeBadges({ matches: [m1, m2], badges: [FOGUINHO] });
    assert.equal(active(before.rows, "b-fog", "ard").length, 1);
    const fixed = { ...m2, maps: [{ ...m2.maps[0]!, scoreA: 7, scoreB: 13 }] };
    const after = computeBadges({ matches: [m1, fixed], badges: [FOGUINHO] });
    assert.equal(of(after.rows, "b-fog", "ard").length, 0, "a conquista deixa de existir");
  });

  it("excluir um mix recalcula", () => {
    const m1 = mix([W, W]);
    const m2 = mix([W]);
    assert.equal(computeBadges({ matches: [m1], badges: [FOGUINHO] }).rows.length, 0);
    assert.equal(computeBadges({ matches: [m1, m2], badges: [FOGUINHO] }).rows.length, 1);
  });

  it("os mesmos dados geram exatamente o mesmo resultado (sem duplicar)", () => {
    const matches = [mix([W, W, W]), mix([L]), mix([W, W, W])];
    const a = computeBadges({ matches, badges: [FOGUINHO, PE_FRIO, MVP] });
    const b = computeBadges({ matches: [...matches].reverse(), badges: [FOGUINHO, PE_FRIO, MVP] });
    assert.deepEqual(a, b);
    const refs = a.rows.map((r) => `${r.userId}|${r.badgeId}|${r.sourceRef}`);
    assert.equal(new Set(refs).size, refs.length);
  });
});

describe("Permanentes, MVP, consistência, mapa e subida", () => {
  it("Veterano é permanente: continua depois de derrotas", () => {
    const { rows } = computeBadges({ matches: [mix([W]), mix([L]), mix([L, L, L])], badges: [VETERANO] });
    const v = of(rows, "b-vet", "ard");
    assert.equal(v.length, 1);
    assert.equal(v[0]!.deactivatedAt, null);
  });

  it("MVP passa para o MVP do mix seguinte", () => {
    const m1 = mix([W], { records: [rec("ard", "A", { isMvp: true }), rec("barker", "B")] });
    const m2 = mix([L], { records: [rec("ard", "A"), rec("barker", "B", { isMvp: true })] });
    const { rows } = computeBadges({ matches: [m1, m2], badges: [MVP] });
    assert.equal(active(rows, "b-mvp", "ard").length, 0);
    assert.equal(active(rows, "b-mvp", "barker").length, 1);
  });

  it("Consistente exige nota mínima em todos os últimos N mixes", () => {
    const bad = rec("ard", "A", { kills: 2, deaths: 20, adr: 20, kast: 30 });
    const ok = computeBadges({ matches: [mix([W]), mix([W])], badges: [CONSISTENTE] });
    assert.equal(active(ok.rows, "b-con", "ard").length, 1);
    const broken = computeBadges({
      matches: [mix([W]), mix([W]), mix([L], { records: [bad, rec("barker", "B")] })],
      badges: [CONSISTENTE],
    });
    assert.equal(active(broken.rows, "b-con", "ard").length, 0);
  });

  it("Rei do Mapa vai para o melhor aproveitamento no mapa", () => {
    const { rows } = computeBadges({ matches: [mix([W]), mix([W])], badges: [REI_MAPA] });
    const r = active(rows, "b-map", "ard");
    assert.equal(r.length, 1);
    assert.equal(r[0]!.scope, "de_mirage");
  });

  it("Foguete: subir o mínimo de posições na janela", () => {
    const records = (elos: Record<string, number>) =>
      Object.entries(elos).map(([u, e], i) => rec(u, i % 2 ? "B" : "A", { eloAfter: e }));
    const m1 = mix([W], { records: records({ ard: 800, p1: 1000, p2: 950, p3: 900 }) });
    const m2 = mix([W], { records: records({ ard: 1100, p1: 1000, p2: 950, p3: 900 }) });
    const { rows } = computeBadges({ matches: [m1, m2], badges: [FOGUETE] });
    assert.equal(active(rows, "b-fgt", "ard").length, 1);
  });
});

describe("Lanterna", () => {
  const lanterna = (user: "ard" | "barker") =>
    mix([W], {
      records: [rec("ard", "A", { isLanterna: user === "ard" }), rec("barker", "B", { isLanterna: user === "barker" })],
    });

  it("Lanterna vai para o lanterna do último mix e passa adiante", () => {
    const { rows } = computeBadges({ matches: [lanterna("ard"), lanterna("barker")], badges: [LANTERNA] });
    assert.equal(active(rows, "b-lan", "ard").length, 0);
    assert.equal(active(rows, "b-lan", "barker").length, 1);
    assert.match(of(rows, "b-lan", "ard")[0]!.endReason!, /Novo lanterna/);
  });

  it("Lanterna Vermelha: 3 mixes seguidos como lanterna", () => {
    const two = computeBadges({ matches: [lanterna("ard"), lanterna("ard")], badges: [LANTERNA_VERMELHA] });
    assert.equal(of(two.rows, "b-lv", "ard").length, 0);
    const p = two.progress.find((x) => x.userId === "ard" && x.badgeId === "b-lv")!;
    assert.deepEqual([p.current, p.target], [2, 3], "progresso 2/3");
    const three = computeBadges({
      matches: [lanterna("ard"), lanterna("ard"), lanterna("ard")],
      badges: [LANTERNA_VERMELHA],
    });
    assert.equal(active(three.rows, "b-lv", "ard").length, 1);
  });

  it("Lanterna Vermelha sai no primeiro mix fora da lanterna (histórico fica)", () => {
    const { rows } = computeBadges({
      matches: [lanterna("ard"), lanterna("ard"), lanterna("ard"), lanterna("barker")],
      badges: [LANTERNA_VERMELHA],
    });
    assert.equal(active(rows, "b-lv", "ard").length, 0);
    assert.equal(of(rows, "b-lv", "ard").length, 1);
  });

  it("mix que o jogador não jogou não quebra nem soma a sequência", () => {
    const solo = mix([W], { records: [rec("barker", "B"), rec("p3", "A")] });
    const { rows } = computeBadges({
      matches: [lanterna("ard"), lanterna("ard"), solo, lanterna("ard")],
      badges: [LANTERNA_VERMELHA],
    });
    assert.equal(active(rows, "b-lv", "ard").length, 1);
  });
});

describe("Progresso de todas as regras", () => {
  it("toda insígnia automática gera progresso com texto", () => {
    const all: EngineBadge[] = [
      FOGUINHO,
      PE_FRIO,
      REI,
      MVP,
      VETERANO,
      CONSISTENTE,
      REI_MAPA,
      FOGUETE,
      LANTERNA,
      LANTERNA_VERMELHA,
    ];
    const m = (a: number, b: number) =>
      mix([W], { records: [rec("ard", "A", { eloAfter: a }), rec("barker", "B", { eloAfter: b })] });
    const { progress } = computeBadges({ matches: [m(1000, 900), m(1010, 890)], badges: all });
    for (const b of all) {
      const p = progress.find((x) => x.userId === "barker" && x.badgeId === b.id);
      assert.ok(p, `sem progresso para ${b.rule}`);
      assert.ok(p.detail.length > 0 && p.current <= p.target);
    }
    const rei = progress.find((x) => x.userId === "barker" && x.badgeId === "b-rei")!;
    assert.match(rei.detail, /2º no ranking · faltam 120 de ELO/);
  });
});

describe("Destaques do último mix", () => {
  const MATADOR: EngineBadge = { id: "b-k", rule: "latest_top_kills" };
  const BAITER: EngineBadge = { id: "b-bait", rule: "latest_low_fk" };
  const withTops = (tops: EngineMatch["tops"]) => ({ ...mix([W]), tops });

  it("Maior Matador vai para o destaque do último mix e passa adiante", () => {
    const { rows } = computeBadges({
      matches: [withTops({ kills: "ard" }), withTops({ kills: "barker" })],
      badges: [MATADOR],
    });
    assert.equal(active(rows, "b-k", "ard").length, 0);
    assert.equal(active(rows, "b-k", "barker").length, 1);
    assert.match(of(rows, "b-k", "barker")[0]!.reason, /Maior matador do mix/);
  });

  it("mesmo jogador em mixes seguidos mantém uma conquista só", () => {
    const { rows } = computeBadges({
      matches: [withTops({ kills: "ard" }), withTops({ kills: "ard" })],
      badges: [MATADOR],
    });
    assert.equal(of(rows, "b-k", "ard").length, 1);
  });

  it("destaque de convidado (sem conta) tira a insígnia de quem tinha", () => {
    const { rows } = computeBadges({
      matches: [withTops({ kills: "ard" }), withTops({ kills: null })],
      badges: [MATADOR],
    });
    assert.equal(active(rows, "b-k", "ard").length, 0);
  });

  it("Baiter vai para quem teve menos first kills", () => {
    const { rows, progress } = computeBadges({ matches: [withTops({ lowfk: "barker" })], badges: [BAITER] });
    assert.equal(active(rows, "b-bait", "barker").length, 1);
    assert.match(progress.find((p) => p.userId === "ard" && p.badgeId === "b-bait")!.detail, /menos first kills/);
  });
});

describe("Bolão", () => {
  const PITACO: EngineBadge = { id: "b-pit", rule: "bolao_leader", params: { min_bets: 2 } };
  const ALAMBRADO: EngineBadge = { id: "b-ala", rule: "bolao_spectator", params: { n: 2 } };
  const MAE_DINA: EngineBadge = { id: "b-dina", rule: "bolao_perfect" };
  const ZICADO: EngineBadge = { id: "b-zic", rule: "bolao_miss_streak", params: { n: 2 } };
  const CHUTOMETRO: EngineBadge = { id: "b-chu", rule: "bolao_zero" };
  const ALL = [PITACO, ALAMBRADO, MAE_DINA, ZICADO, CHUTOMETRO];
  /** Palpite conferido: v = acertou o vencedor, p = placar, m = MVP, l = lanterna. */
  const bet = (userId: string, hits: string, decided = true) => {
    const s = {
      winner: hits.includes("v"),
      score: hits.includes("p"),
      mvp: hits.includes("m"),
      lanterna: hits.includes("l"),
      coringa: false,
      max: 10,
    };
    return {
      userId,
      decided,
      score: { ...s, points: (s.winner ? 3 : 0) + (s.score ? 2 : 0) + (s.mvp ? 3 : 0) + (s.lanterna ? 2 : 0) },
    };
  };
  const withBets = (bets: ReturnType<typeof bet>[]) => ({ ...mix([W]), bets, participants: ["ard", "barker"] });

  it("Rei do Pitaco: 1º do bolão com o mínimo de palpites, e passa adiante", () => {
    const matches = [
      withBets([bet("ze", "vp"), bet("tio", "v")]),
      withBets([bet("ze", ""), bet("tio", "vm")]),
      withBets([bet("ze", ""), bet("tio", "v")]),
    ];
    const { rows } = computeBadges({ matches: matches.slice(0, 1), badges: ALL });
    assert.equal(of(rows, "b-pit", "ze").length, 0, "só 1 palpite: ainda não disputa");
    const full = computeBadges({ matches, badges: ALL }).rows;
    assert.equal(of(full, "b-pit", "ze").length, 0);
    assert.equal(active(full, "b-pit", "tio").length, 1);
  });

  it("Alambrado: palpitar em mixes seguidos sem jogar; jogar encerra", () => {
    const m1 = withBets([bet("ze", "v"), bet("ard", "v")]);
    const m2 = withBets([bet("ze", "")]);
    const m3 = { ...withBets([bet("ze", "v")]), participants: ["ard", "barker", "ze"] };
    const { rows } = computeBadges({ matches: [m1, m2, m3], badges: ALL });
    const z = of(rows, "b-ala", "ze");
    assert.equal(z.length, 1);
    assert.match(z[0]!.endReason ?? "", /Jogou o mix/);
    assert.equal(of(rows, "b-ala", "ard").length, 0, "quem jogou não é alambrado");
  });

  it("Mãe Diná é permanente: gabaritou uma vez, fica para sempre", () => {
    const { rows } = computeBadges({
      matches: [withBets([bet("ze", "vpml")]), withBets([bet("ze", "")])],
      badges: ALL,
    });
    const d = of(rows, "b-dina", "ze");
    assert.equal(d.length, 1);
    assert.equal(d[0]!.deactivatedAt, null);
  });

  it("Zicado: erra o vencedor seguido; empate não conta; acertar encerra", () => {
    const { rows } = computeBadges({
      matches: [
        withBets([bet("ze", "m")]),
        withBets([bet("ze", "", false)]),
        withBets([bet("ze", "l")]),
        withBets([bet("ze", "v")]),
      ],
      badges: ALL,
    });
    const z = of(rows, "b-zic", "ze");
    assert.equal(z.length, 1);
    assert.match(z[0]!.endReason ?? "", /Acertou o vencedor/);
  });

  it("Chutômetro Quebrado: quem zerou o último bolão; pontuar tira", () => {
    const { rows, progress } = computeBadges({
      matches: [withBets([bet("ze", ""), bet("tio", "")]), withBets([bet("ze", "v"), bet("tio", "")])],
      badges: ALL,
    });
    assert.equal(active(rows, "b-chu", "ze").length, 0);
    assert.equal(active(rows, "b-chu", "tio").length, 1);
    for (const b of ALL)
      assert.ok(
        progress.some((p) => p.userId === "ze" && p.badgeId === b.id),
        `sem progresso de ${b.rule}`,
      );
    assert.match(progress.find((p) => p.userId === "ze" && p.badgeId === "b-dina")!.detail, /Melhor bolão: 3 de 12/);
  });

  it("mix sem bolão não mexe nas insígnias do bolão", () => {
    const { rows } = computeBadges({ matches: [withBets([bet("ze", "")]), mix([W])], badges: ALL });
    assert.equal(active(rows, "b-chu", "ze").length, 1);
  });
});

describe("GC (mixes importados da GC)", () => {
  const ACE: EngineBadge = { id: "b-ace", rule: "gc_ace" };
  const CLUTCH: EngineBadge = { id: "b-clu", rule: "gc_clutch_master", params: { min_vs: 3 } };
  const VIRADA: EngineBadge = { id: "b-vir", rule: "gc_comeback", params: { deficit: 7 } };
  const ABRE: EngineBadge = { id: "b-abr", rule: "gc_entry_top", params: { window: 2, min_duels: 5 } };
  const CABECA: EngineBadge = { id: "b-hs", rule: "gc_hs_top", params: { window: 2, min_kills: 10 } };
  const ALFACE: EngineBadge = { id: "b-alf", rule: "gc_hs_low", params: { window: 2, min_kills: 10 } };
  const ALL = [ACE, CLUTCH, VIRADA, ABRE, CABECA, ALFACE];
  type P = NonNullable<EngineMatch["gc"]>["players"][number];
  const gp = (userId: string, extra: Partial<P> = {}): P => ({
    userId,
    kills: 20,
    headshots: 8,
    aces: 0,
    biggestClutch: null,
    entriesWon: 3,
    entriesDuels: 6,
    ...extra,
  });
  const gcMix = (players: P[], comebacks: NonNullable<EngineMatch["gc"]>["comebacks"] = []) => ({
    ...mix([W]),
    gc: { players, comebacks },
  });

  it("Ace, Clutch Master e Rei da Virada: permanentes, uma vez só", () => {
    const { rows } = computeBadges({
      matches: [
        gcMix(
          [gp("ard", { aces: 1, biggestClutch: 3 }), gp("barker", { biggestClutch: 2 })],
          [{ mapId: "de_mirage", deficit: 8, from: "2×10", final: "16×14", winners: ["barker"] }],
        ),
        gcMix(
          [gp("ard", { aces: 2 }), gp("barker")],
          [{ mapId: "de_nuke", deficit: 5, from: "3×8", final: "13×9", winners: ["ard"] }],
        ),
      ],
      badges: ALL,
    });
    assert.equal(of(rows, "b-ace", "ard").length, 1);
    assert.equal(active(rows, "b-ace", "ard").length, 1);
    assert.equal(of(rows, "b-ace", "barker").length, 0);
    assert.equal(active(rows, "b-clu", "ard").length, 1);
    assert.equal(of(rows, "b-clu", "barker").length, 0, "1v2 não basta");
    assert.equal(active(rows, "b-vir", "barker").length, 1);
    assert.match(of(rows, "b-vir", "barker")[0]!.reason, /2×10 para 16×14 em Mirage/);
    assert.equal(of(rows, "b-vir", "ard").length, 0, "virada de 5 rounds não basta");
  });

  it("Abre-Alas, Cabeçudo e Mão de Alface: janela dos últimos mixes e mínimos", () => {
    const m1 = gcMix([
      gp("ard", { entriesWon: 6, entriesDuels: 8, kills: 20, headshots: 14 }),
      gp("barker", { entriesWon: 2, entriesDuels: 6, kills: 20, headshots: 4 }),
      gp("tm", { entriesWon: 9, entriesDuels: 9, kills: 5, headshots: 5 }),
    ]);
    const first = computeBadges({ matches: [m1], badges: ALL }).rows;
    assert.equal(active(first, "b-abr", "tm").length, 1, "9 aberturas com 9 duelos (mín. 5)");
    assert.equal(active(first, "b-hs", "ard").length, 1);
    assert.equal(active(first, "b-alf", "barker").length, 1);
    assert.equal(of(first, "b-hs", "tm").length, 0, "100% de HS mas só 5 kills");

    // Dois mixes depois, o m1 sai da janela (2): o Barker vira o melhor de HS.
    const m2 = gcMix([gp("barker", { kills: 20, headshots: 15 }), gp("ard", { kills: 20, headshots: 2 })]);
    const m3 = gcMix([gp("barker", { kills: 20, headshots: 15 }), gp("ard", { kills: 20, headshots: 2 })]);
    const { rows, progress } = computeBadges({ matches: [m1, m2, m3], badges: ALL });
    assert.equal(active(rows, "b-hs", "barker").length, 1);
    assert.equal(active(rows, "b-hs", "ard").length, 0);
    assert.ok(of(rows, "b-hs", "ard")[0]!.deactivatedAt);
    assert.equal(active(rows, "b-alf", "ard").length, 1);
    assert.equal(active(rows, "b-abr", "tm").length, 0, "fora da janela");
    const p = progress.find((x) => x.userId === "barker" && x.badgeId === "b-clu")!;
    assert.match(p.detail, /Vencer um 1v3/);
  });

  it("mix sem dados da GC não mexe nas insígnias da GC", () => {
    const m1 = gcMix([gp("ard", { kills: 20, headshots: 14 }), gp("barker", { kills: 20, headshots: 4 })]);
    const { rows } = computeBadges({ matches: [m1, mix([W]), mix([L])], badges: ALL });
    assert.equal(active(rows, "b-hs", "ard").length, 1);
    assert.equal(active(rows, "b-alf", "barker").length, 1);
  });
});
