"use client";

import { Lantern } from "@/components/ui/lantern";
import { AlertCircle, Crown, Loader2, Plus, Trash2, UserPlus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { aliasKey } from "@/lib/alias";
import { toast } from "sonner";
import { finalizeMix, type FinalizeMap, type FinalizePlayer } from "@/app/(app)/admin/finalizar/actions";
import { ELO_CAP, levelForElo } from "@/lib/levels";
import { useLevels, useRanks } from "../players/levels-context";
import { rankForElo } from "@/lib/ranks";
import { mapIdFromName, matchProfiles, type MergedResult } from "@/lib/gc-ocr";
import { pickMvpAndLanterna } from "@/lib/match-rules";
import { mixRp } from "@/lib/rp";
import { cn } from "@/lib/utils";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader } from "../ui/card";
import { Input, Label, Select } from "../ui/input";
import { TeamDot } from "../mixes/badges";
import { gcAlias, storeGcMap, type GcMap } from "@/lib/gc-api";
import { clearGcQueue } from "@/lib/gc-queue";
import { FaceitImport } from "./faceit-import";
import { GcApiImport } from "./gc-api-import";
import { GcImport } from "./gc-import";
import { MAP_COUNT_MAX } from "@/lib/mix-rules";

interface PlayerDraft extends Omit<
  FinalizePlayer,
  "kills" | "deaths" | "assists" | "firstKills" | "adr" | "kast" | "rp" | "s" | "fa" | "mk" | "drop"
> {
  key: string;
  elo: number | null;
  /** Nick do print que o admin vinculou a este jogador (vira apelido salvo). */
  aliasFrom?: string;
  /** Nick com que o jogador veio na importação (liga ao ID da GC). */
  importNick?: string;
  kills: string;
  deaths: string;
  assists: string;
  firstKills: string;
  adr: string;
  kast: string;
  rp: string;
  s: string;
  fa: string;
  mk: string;
  drop: string;
}

/** Colunas do placar na ordem da GC. */
const FIELDS = [
  ["kills", "K"],
  ["assists", "A"],
  ["deaths", "D"],
  ["adr", "ADR"],
  ["kast", "KAST"],
  ["s", "S"],
  ["fa", "FA"],
  ["mk", "MK"],
  ["firstKills", "FK"],
  ["rp", "RP GC"],
  ["drop", "DROP"],
] as const;
const DECIMAL = new Set(["adr", "kast", "rp"]);
const EMPTY_STATS = { s: "", fa: "", mk: "", drop: "" };

const intOr0 = (v: string) => (v.trim() === "" ? 0 : Number(v));
const numOrNull = (v: string) => (v.trim() === "" ? null : Number(v.replace(",", ".")));

export function FinalizeForm({
  scheduleId,
  date,
  maps,
  initialMaps,
  players,
  otherProfiles = [],
  aliases = {},
  steamIds = {},
}: {
  scheduleId: string;
  date: string;
  maps: { id: string; name: string }[];
  initialMaps: string[];
  players: { userId: string; name: string; team: "A" | "B"; elo: number }[];
  /** Cadastrados que não se inscreveram neste mix (para ligar nicks do print). */
  otherProfiles?: { userId: string; name: string; elo: number }[];
  /** Apelidos salvos: nick do print (normalizado) → jogador. */
  aliases?: Record<string, string>;
  /** SteamID64 → jogador (importação da GC). */
  steamIds?: Record<string, string>;
}) {
  const levels = useLevels();
  const ranks = useRanks();
  const router = useRouter();
  const [saving, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  // "gc": importado da página da partida; "gc-prints": lido dos prints (os dois salvam como GC).
  const [platform, setPlatform] = useState<"manual" | "gc" | "gc-prints" | "faceit">("gc");
  /** Mapas importados da GC (estatísticas completas, salvas junto com a partida). */
  const [gcMaps, setGcMaps] = useState<{ map: GcMap; mapId: string }[] | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [mapRows, setMapRows] = useState<{ mapId: string; scoreA: string; scoreB: string }[]>(
    (initialMaps.length ? initialMaps : [maps[0]?.id ?? ""]).map((id) => ({ mapId: id, scoreA: "", scoreB: "" })),
  );
  const [rows, setRows] = useState<PlayerDraft[]>(
    players.map((p) => ({
      key: p.userId,
      userId: p.userId,
      name: p.name,
      team: p.team,
      elo: p.elo,
      kills: "",
      deaths: "",
      assists: "",
      firstKills: "",
      adr: "",
      kast: "",
      rp: "",
      ...EMPTY_STATS,
      calculateElo: true,
    })),
  );

  const update = (key: string, patch: Partial<PlayerDraft>) =>
    setRows((r) => r.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  /**
   * Convidado do print → jogador cadastrado: os números vão para a linha do
   * jogador (ou o convidado vira ele, se não estava inscrito) e o nick fica
   * salvo como apelido ao finalizar.
   */
  function linkGuest(guestKey: string, userId: string) {
    setRows((current) => {
      const guest = current.find((r) => r.key === guestKey);
      if (!guest) return current;
      const stats = {
        team: guest.team,
        kills: guest.kills,
        deaths: guest.deaths,
        assists: guest.assists,
        firstKills: guest.firstKills,
        adr: guest.adr,
        kast: guest.kast,
        rp: guest.rp,
        s: guest.s,
        fa: guest.fa,
        mk: guest.mk,
        drop: guest.drop,
        aliasFrom: guest.name,
        importNick: guest.importNick,
      };
      if (current.some((r) => r.userId === userId)) {
        return current.filter((r) => r.key !== guestKey).map((r) => (r.userId === userId ? { ...r, ...stats } : r));
      }
      const p = otherProfiles.find((x) => x.userId === userId);
      if (!p) return current;
      return current.map((r) =>
        r.key === guestKey
          ? { ...r, ...stats, key: p.userId, userId: p.userId, name: p.name, elo: p.elo, calculateElo: true }
          : r,
      );
    });
  }
  const isEmpty = (r: PlayerDraft) => !r.kills && !r.deaths && !r.assists;

  const parsed = useMemo(
    () =>
      rows.map((r) => ({
        kills: intOr0(r.kills),
        deaths: intOr0(r.deaths),
        assists: intOr0(r.assists),
        firstKills: intOr0(r.firstKills),
        adr: numOrNull(r.adr),
      })),
    [rows],
  );
  // Só aponta MVP/lanterna depois que alguma estatística foi preenchida.
  const hasStats = parsed.some((p) => p.kills > 0 || p.deaths > 0);
  const { mvp, lanterna } = hasStats ? pickMvpAndLanterna(parsed) : { mvp: -1, lanterna: -1 };
  // Prévia do RP do MeuMix (a conta de verdade roda no banco ao finalizar).
  const seriesA = mapRows.filter(
    (m) => m.scoreA !== "" && m.scoreB !== "" && Number(m.scoreA) > Number(m.scoreB),
  ).length;
  const seriesB = mapRows.filter(
    (m) => m.scoreA !== "" && m.scoreB !== "" && Number(m.scoreB) > Number(m.scoreA),
  ).length;
  const preview = mixRp(
    rows.map((r, i) => ({
      ...parsed[i]!,
      team: r.team,
      elo: r.userId ? r.elo : null,
      score: (seriesA === seriesB ? 0.5 : seriesA > seriesB === (r.team === "A") ? 1 : 0) as 1 | 0.5 | 0,
    })),
  );
  const wins = mapRows.reduce(
    (acc, m) => {
      const a = Number(m.scoreA);
      const b = Number(m.scoreB);
      if (m.scoreA !== "" && m.scoreB !== "" && a !== b) acc[a > b ? "A" : "B"] += 1;
      return acc;
    },
    { A: 0, B: 0 },
  );

  function submit() {
    setError(null);
    const payloadMaps: FinalizeMap[] = mapRows.map((m) => ({
      mapId: m.mapId,
      scoreA: Number(m.scoreA),
      scoreB: Number(m.scoreB),
    }));
    if (mapRows.some((m) => m.scoreA === "" || m.scoreB === "")) {
      setError("Preencha o placar de todos os mapas.");
      return;
    }
    const payloadPlayers: FinalizePlayer[] = rows.map((r) => ({
      userId: r.userId,
      name: r.name,
      team: r.team,
      kills: intOr0(r.kills),
      deaths: intOr0(r.deaths),
      assists: intOr0(r.assists),
      firstKills: intOr0(r.firstKills),
      adr: numOrNull(r.adr),
      kast: numOrNull(r.kast),
      rp: intOr0(r.rp),
      s: r.s.trim() === "" ? null : intOr0(r.s),
      fa: intOr0(r.fa),
      mk: intOr0(r.mk),
      drop: intOr0(r.drop),
      calculateElo: r.calculateElo,
    }));
    const payloadAliases = rows.flatMap((r) =>
      r.userId && r.aliasFrom && aliasKey(r.aliasFrom) !== aliasKey(r.name)
        ? [{ alias: r.aliasFrom, userId: r.userId }]
        : [],
    );
    // GC: cada ID da GC fica ligado ao jogador (as próximas importações já vêm certas)
    // e as estatísticas completas de cada mapa vão junto, no lado A/B do mix.
    const rowOfGc = new Map<string, PlayerDraft>();
    for (const g of gcMaps ?? [])
      for (const p of g.map.players) {
        const row = rows.find((r) => r.importNick === p.nick);
        if (row) rowOfGc.set(p.gcId, row);
      }
    for (const [gcId, row] of rowOfGc)
      if (row.userId) payloadAliases.push({ alias: gcAlias(gcId), userId: row.userId });
    const payloadGc = (gcMaps ?? []).map((g, i) => {
      let same = 0;
      let swapped = 0;
      for (const p of g.map.players) {
        const row = rowOfGc.get(p.gcId);
        if (!row) continue;
        if (row.team === p.team) same++;
        else swapped++;
      }
      return storeGcMap(g.map, mapRows[i]?.mapId ?? g.mapId, swapped > same, (id) => rowOfGc.get(id)?.userId ?? null);
    });
    if (!confirm("Finalizar o mix? O ELO dos jogadores será atualizado e isso não pode ser desfeito por aqui.")) return;
    start(async () => {
      const result = await finalizeMix({
        scheduleId,
        date,
        platform: platform === "gc-prints" ? "gc" : platform,
        maps: payloadMaps,
        players: payloadPlayers,
        aliases: payloadAliases,
        gcMaps: payloadGc.length === mapRows.length ? payloadGc : undefined,
      });
      if (!result.ok) {
        setError(result.message);
        toast.error(result.message);
        return;
      }
      if (gcMaps) clearGcQueue();
      toast.success("Mix finalizado! ELO atualizado.");
      router.push(`/mixes/${result.matchId}`);
    });
  }

  const cell = "h-8 w-16 px-2 text-right tabular";

  /** Preenche o formulário com o resultado da leitura dos prints. */
  function applyImport(
    result: MergedResult,
    links: Record<string, string>,
    source: "gc" | "gc-prints" | "faceit",
    /** Importado da GC sem o RP de alguém (o resultado da partida não veio). */
    rpMissing = false,
  ) {
    const notes = [...result.warnings];
    const profileRows = rows.filter((r) => r.userId);
    // Vínculo garantido (SteamID / ID Faceit) vale antes da semelhança de nick.
    // …e os apelidos salvos em finalizações anteriores.
    const linkedId = (p: MergedResult["players"][number]) =>
      [p.name, ...p.aliases].map((n) => links[n] ?? aliases[aliasKey(n)]).find(Boolean) ?? null;
    const idx = matchProfiles(
      result.players,
      profileRows.map((r) => ({ name: r.name })),
    );
    result.players.forEach((p, i) => {
      const id = linkedId(p);
      if (!id) return;
      const row = profileRows.findIndex((r) => r.userId === id);
      idx.forEach((v, j) => {
        if (j !== i && v === row && row >= 0) idx[j] = -1;
      });
      idx[i] = row;
    });

    // Lado X do print = time A ou B? Decide pela maioria dos jogadores vinculados.
    let xIsA = 0;
    let xIsB = 0;
    result.players.forEach((p, i) => {
      const row = idx[i]! >= 0 ? profileRows[idx[i]!] : undefined;
      if (!row) return;
      if ((p.side === "X") === (row.team === "A")) xIsA += 1;
      else xIsB += 1;
    });
    const flip = xIsB > xIsA;
    const teamOf = (side: "X" | "Y"): "A" | "B" => ((side === "X") !== flip ? "A" : "B");

    setMapRows(
      result.maps.map((m, i) => {
        const id = mapIdFromName(m.mapName, maps) ?? mapRows[i]?.mapId ?? maps[0]?.id ?? "";
        if (!mapIdFromName(m.mapName, maps))
          notes.push(`Mapa ${i + 1}: nome "${m.mapName ?? "?"}" não reconhecido; escolha o mapa.`);
        const [a, b] = flip ? [m.scoreY, m.scoreX] : [m.scoreX, m.scoreY];
        return { mapId: id, scoreA: a == null ? "" : String(a), scoreB: b == null ? "" : String(b) };
      }),
    );

    const byProfile = new Map<string, MergedResult["players"][number]>();
    const guests: MergedResult["players"] = [];
    result.players.forEach((p, i) => {
      const row = idx[i]! >= 0 ? profileRows[idx[i]!] : undefined;
      if (row) byProfile.set(row.key, p);
      else guests.push(p);
    });
    const fill = (p: MergedResult["players"][number]) => ({
      team: teamOf(p.side),
      kills: String(p.k),
      assists: String(p.a),
      deaths: String(p.d),
      firstKills: String(p.fk),
      adr: p.adr == null ? "" : String(p.adr),
      kast: p.kast == null ? "" : String(p.kast),
      // Importado da GC: sem RP na resposta (fica em branco para o admin preencher).
      rp: source === "gc" && rpMissing ? "" : String(p.rp),
      s: p.s ? String(p.s) : "",
      fa: String(p.fa),
      mk: String(p.mk),
      drop: String(p.drop),
      importNick: p.name,
    });

    // Nicks sem inscrição no mix: procura entre os demais cadastrados antes de virar convidado.
    const usedIds = new Set(rows.map((r) => r.userId).filter(Boolean));
    const pool = otherProfiles.filter((p) => !usedIds.has(p.userId));
    const poolIdx = matchProfiles(
      guests,
      pool.map((p) => ({ name: p.name })),
    );
    guests.forEach((g, i) => {
      const id = linkedId(g);
      const at = id ? pool.findIndex((p) => p.userId === id) : -1;
      if (at < 0) return;
      poolIdx.forEach((v, j) => {
        if (j !== i && v === at) poolIdx[j] = -1;
      });
      poolIdx[i] = at;
    });
    const extra = guests.flatMap((g, i) => {
      const p = poolIdx[i]! >= 0 ? pool[poolIdx[i]!] : undefined;
      return p ? [{ g, p }] : [];
    });
    const realGuests = guests.filter((_, i) => !(poolIdx[i]! >= 0));
    if (extra.length)
      notes.push(
        `Ligados a jogadores cadastrados que não se inscreveram no site: ${extra.map((e) => `${e.g.name} → ${e.p.name}`).join(", ")}.`,
      );

    const missing = profileRows.filter((r) => !byProfile.has(r.key)).map((r) => r.name);
    if (missing.length) notes.push(`Sem dados no print (confira ou remova): ${missing.join(", ")}.`);
    if (realGuests.length)
      notes.push(`Adicionados como convidados (sem perfil vinculado): ${realGuests.map((g) => g.name).join(", ")}.`);

    setRows((current) => [
      ...current
        .filter((r) => r.userId)
        .map((r) => {
          const p = byProfile.get(r.key);
          return p ? { ...r, ...fill(p) } : r;
        }),
      ...extra.map(({ g, p }) => ({
        key: p.userId,
        userId: p.userId,
        name: p.name,
        elo: p.elo,
        calculateElo: true,
        ...fill(g),
      })),
      ...realGuests.map((g, i) => ({
        key: `guest-ocr-${i}-${Date.now()}`,
        userId: null,
        name: g.name,
        elo: null,
        calculateElo: false,
        ...fill(g),
      })),
    ]);
    setPlatform(source);
    setWarnings(notes);
  }

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div>
          <Label htmlFor="platform" className="text-brand">
            Plataforma da partida
          </Label>
          <Select
            id="platform"
            value={platform}
            onChange={(e) => setPlatform(e.target.value as "manual" | "gc" | "gc-prints" | "faceit")}
          >
            <option value="gc">GC (importar da partida)</option>
            <option value="gc-prints">GC (imagens das estatísticas)</option>
            <option value="faceit">Faceit (link da partida)</option>
            <option value="manual">Manual (digitar as estatísticas)</option>
          </Select>
        </div>
        {platform === "gc" && (
          <GcApiImport
            maps={maps}
            aliases={aliases}
            steamIds={steamIds}
            onImported={(result, links, chosen, rpMissing) => {
              setGcMaps(chosen);
              applyImport(result, links, "gc", rpMissing);
            }}
          />
        )}
        {platform === "gc-prints" && (
          <GcImport
            maps={maps}
            onImported={(result) => {
              setGcMaps(null);
              applyImport(result, {}, "gc-prints");
            }}
          />
        )}
        {platform === "faceit" && (
          <FaceitImport
            onImported={(result, links) => {
              setGcMaps(null);
              applyImport(result, links ?? {}, "faceit");
            }}
          />
        )}
      </div>
      {warnings.length > 0 && (
        <ul className="space-y-1 rounded-md border border-brand/40 bg-brand/5 px-4 py-3 text-sm">
          {warnings.map((w, i) => (
            <li key={i} className="flex gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-brand" /> {w}
            </li>
          ))}
        </ul>
      )}
      <Card>
        <CardHeader
          title="Mapas e placar"
          description={`Time A ${wins.A} × ${wins.B} Time B em mapas. Vitórias e derrotas são contadas por mapa.`}
        />
        <CardContent className="space-y-2">
          {mapRows.map((m, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <span className="w-14 text-xs font-semibold text-muted uppercase">Mapa {i + 1}</span>
              <Select
                aria-label={`Mapa ${i + 1}`}
                value={m.mapId}
                onChange={(e) => setMapRows((r) => r.map((x, j) => (j === i ? { ...x, mapId: e.target.value } : x)))}
                className="w-40"
              >
                {maps.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.name}
                  </option>
                ))}
              </Select>
              <TeamDot side="A" />
              <Input
                aria-label={`Placar do time A no mapa ${i + 1}`}
                inputMode="numeric"
                value={m.scoreA}
                onChange={(e) => setMapRows((r) => r.map((x, j) => (j === i ? { ...x, scoreA: e.target.value } : x)))}
                className="w-16 text-center tabular"
                placeholder="—"
              />
              <span className="text-subtle">×</span>
              <Input
                aria-label={`Placar do time B no mapa ${i + 1}`}
                inputMode="numeric"
                value={m.scoreB}
                onChange={(e) => setMapRows((r) => r.map((x, j) => (j === i ? { ...x, scoreB: e.target.value } : x)))}
                className="w-16 text-center tabular"
                placeholder="—"
              />
              <TeamDot side="B" />
              {mapRows.length > 1 && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8"
                  aria-label={`Remover mapa ${i + 1}`}
                  onClick={() => setMapRows((r) => r.filter((_, j) => j !== i))}
                >
                  <Trash2 />
                </Button>
              )}
            </div>
          ))}
          {mapRows.length < MAP_COUNT_MAX && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setMapRows((r) => [...r, { mapId: maps[0]?.id ?? "", scoreA: "", scoreB: "" }])}
            >
              <Plus /> Adicionar mapa
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader
          title="Estatísticas dos jogadores"
          description="Totais da série. O ELO muda pelo RP do MeuMix (resultado × força dos times + desempenho pela PTS), calculado sozinho; o RP GC é só informação (opcional). MVP e lanterna também são automáticos."
        />
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-2/60 text-[11px] font-semibold tracking-wide text-muted uppercase">
              <tr>
                <th className="px-3 py-2 text-left">Jogador</th>
                <th className="px-2 py-2">Time</th>
                {FIELDS.map(([, h]) => (
                  <th key={h} className="px-2 py-2 text-right">
                    {h}
                  </th>
                ))}
                <th className="px-2 py-2 text-right">ELO</th>
                <th className="px-3 py-2 text-center" title="Desmarque para não alterar o ELO deste jogador">
                  Calcular
                </th>
                <th className="px-2 py-2">
                  <span className="sr-only">Remover</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const after =
                  r.elo == null || !r.calculateElo
                    ? r.elo
                    : Math.min(Math.max(r.elo + (preview[i]?.rp ?? 0), 0), ELO_CAP);
                return (
                  <tr key={r.key} className="border-b border-border last:border-0">
                    <td className="px-3 py-1.5">
                      <div className="flex items-center gap-1.5 font-medium whitespace-nowrap">
                        {r.userId ? (
                          r.name
                        ) : (
                          <Input
                            aria-label="Nome do convidado"
                            value={r.name}
                            onChange={(e) => update(r.key, { name: e.target.value })}
                            className="h-8 w-32"
                            placeholder="Convidado"
                          />
                        )}
                        {!r.userId && (
                          <Select
                            aria-label={`Vincular ${r.name} a um jogador cadastrado`}
                            value=""
                            onChange={(e) => e.target.value && linkGuest(r.key, e.target.value)}
                            className="h-8 w-40 px-2 text-xs"
                          >
                            <option value="">Vincular a…</option>
                            <optgroup label="Neste mix">
                              {rows
                                .filter((x) => x.userId)
                                .sort((a, b) => Number(isEmpty(b)) - Number(isEmpty(a)) || a.name.localeCompare(b.name))
                                .map((x) => (
                                  <option key={x.userId!} value={x.userId!}>
                                    {x.name}
                                    {isEmpty(x) ? " (sem dados)" : ""}
                                  </option>
                                ))}
                            </optgroup>
                            <optgroup label="Outros cadastrados">
                              {otherProfiles
                                .filter((p) => !rows.some((x) => x.userId === p.userId))
                                .sort((a, b) => a.name.localeCompare(b.name))
                                .map((p) => (
                                  <option key={p.userId} value={p.userId}>
                                    {p.name}
                                  </option>
                                ))}
                            </optgroup>
                          </Select>
                        )}
                        {i === mvp && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-brand uppercase">
                            <Crown className="size-3" /> MVP
                          </span>
                        )}
                        {i === lanterna && (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-loss uppercase">
                            <Lantern className="size-3.5" glow={false} /> Lanterna
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      <Select
                        aria-label={`Time de ${r.name}`}
                        value={r.team}
                        onChange={(e) => update(r.key, { team: e.target.value as "A" | "B" })}
                        className="h-8 w-16 px-2"
                      >
                        <option value="A">A</option>
                        <option value="B">B</option>
                      </Select>
                    </td>
                    {FIELDS.map(([field, label]) => (
                      <td key={field} className="px-1 py-1.5">
                        <Input
                          aria-label={`${label} de ${r.name}`}
                          inputMode={DECIMAL.has(field) ? "decimal" : "numeric"}
                          value={r[field]}
                          onChange={(e) => update(r.key, { [field]: e.target.value })}
                          className={cn(cell, field === "rp" && "w-20", (field === "s" || field === "drop") && "w-14")}
                          placeholder={field === "adr" || field === "kast" || field === "s" ? "—" : "0"}
                        />
                      </td>
                    ))}
                    <td className="px-2 py-1.5 text-right text-xs whitespace-nowrap text-muted tabular">
                      {r.elo == null ? (
                        "—"
                      ) : (
                        <>
                          {r.elo} → <span className="font-semibold text-fg">{after}</span>
                          <span className="ml-1">
                            ({ranks ? rankForElo(after ?? 0, ranks).name : `N${levelForElo(after ?? 0, levels).level}`})
                          </span>
                        </>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-center">
                      <input
                        type="checkbox"
                        aria-label={`Calcular ELO de ${r.name}`}
                        checked={r.calculateElo}
                        disabled={!r.userId}
                        onChange={(e) => update(r.key, { calculateElo: e.target.checked })}
                        className="size-4 accent-brand"
                      />
                    </td>
                    {/* Inscrito que não jogou (ou linha a mais): sai da partida, sem ELO nem estatísticas. */}
                    <td className="px-2 py-1.5 text-center">
                      <button
                        type="button"
                        aria-label={`Remover ${r.name} da partida`}
                        title="Remover da partida (não jogou)"
                        onClick={() => {
                          if (confirm(`Remover ${r.name} desta partida? Ele não ganha nem perde ELO.`))
                            setRows((list) => list.filter((x) => x.key !== r.key));
                        }}
                        className="rounded-md p-1.5 text-muted hover:bg-loss/10 hover:text-loss"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-border p-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              setRows((r) => [
                ...r,
                {
                  key: `guest-${r.length}-${Date.now()}`,
                  userId: null,
                  name: "",
                  team: "A",
                  elo: null,
                  kills: "",
                  deaths: "",
                  assists: "",
                  firstKills: "",
                  adr: "",
                  kast: "",
                  rp: "",
                  ...EMPTY_STATS,
                  calculateElo: false,
                },
              ])
            }
          >
            <UserPlus /> Adicionar convidado (sem conta)
          </Button>
        </div>
      </Card>

      {error && (
        <p role="alert" className="flex items-center gap-2 text-sm text-loss">
          <AlertCircle className="size-4" /> {error}
        </p>
      )}
      <Button variant="primary" size="lg" className="w-full" disabled={saving} onClick={submit}>
        {saving && <Loader2 className="animate-spin" />} Finalizar mix e calcular ELO
      </Button>
    </div>
  );
}
