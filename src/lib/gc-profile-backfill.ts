/**
 * Completar o radar dos mapas da GC importados antes de o MeuMix guardar o perfil.
 * Um botão de favorito (só do super admin) roda numa página qualquer da GC, logado,
 * busca as estatísticas de cada partida da lista, uma de cada vez, e volta ao MeuMix só
 * com o radar e o selo de cada jogador. Aqui: o código do botão, a leitura do que ele
 * manda e a mistura com o mapa guardado. Funções puras.
 */
import type { GcMapStored } from "./gc-api";
import { parseArchetype, parseProfile, PROFILE_AXES, type GcProfile } from "./gc-profile";

/** Partidas por rodada do botão (o endereço de volta fica abaixo de ~300 KB). */
export const BACKFILL_MAX = 400;
/** Pausa entre as buscas na GC (ms), para não sobrecarregar o site. */
export const BACKFILL_DELAY = 900;
/** Página do MeuMix que recebe o resultado. */
export const BACKFILL_PATH = "/admin/importar-gc/perfis";

/** O que veio de uma partida: por ID da GC do jogador, o radar e o selo; null = sem dados na GC. */
export type BackfillMatch = Record<string, { profile: GcProfile | null; archetype: string | null }> | null;

const GC_ID = /^\d{1,12}$/;

/**
 * Código do favorito. A lista de partidas vai dentro dele; no fim, a própria aba da GC
 * abre o MeuMix com o resultado no endereço (#...), como o "Enviar ao MeuMix".
 */
export function profileBackfillBookmarklet(origin: string, gcMatchIds: string[]) {
  const ids = gcMatchIds.filter((id) => GC_ID.test(id)).slice(0, BACKFILL_MAX);
  const code = `(async()=>{try{
if(location.hostname.indexOf('gamersclub.com.br')<0){alert('Abra qualquer página da Gamers Club (logado) e clique de novo.');return}
var ids=${JSON.stringify(ids)},out={},ok=0,bad=0;
var box=document.createElement('div');box.style.cssText='position:fixed;z-index:2147483647;right:16px;bottom:16px;background:#121419;color:#f5f5f5;border:1px solid #ff6a00;border-radius:8px;padding:12px 16px;font:14px sans-serif;box-shadow:0 4px 24px #0008';document.body.appendChild(box);
var ax=${JSON.stringify(PROFILE_AXES)};
for(var i=0;i<ids.length;i++){
box.textContent='MeuMix: completando perfis '+(i+1)+' de '+ids.length+'...';
var s=null;try{var r=await fetch('/api/lobby/match/'+ids[i]+'/stats',{credentials:'include',headers:{accept:'application/json'}});s=r.ok?await r.json():null}catch(e){}
var pl=s&&s.players,m=null;
if(pl){m={};Object.keys(pl).forEach(function(g){var x=pl[g]||{},p=x.profile;m[g]=[p?ax.map(function(k){return p[k]}):0,x.archetype&&x.archetype.key||0]})}
if(m&&Object.keys(m).length){out[ids[i]]=m;ok++}else{out[ids[i]]=0;bad++}
await new Promise(function(f){setTimeout(f,${BACKFILL_DELAY})});
}
box.textContent='MeuMix: '+ok+' com dados, '+bad+' sem dados. Abrindo o MeuMix...';
location.href=${JSON.stringify(`${origin}${BACKFILL_PATH}`)}+'#'+encodeURIComponent(JSON.stringify({v:1,r:out}));
}catch(e){alert('Erro ao completar perfis: '+e.message)}})()`;
  return `javascript:${encodeURIComponent(code.replace(/\n/g, ""))}`;
}

/** Confere o que o botão mandou. Ignora o que vier fora do formato. */
export function parseBackfillPayload(raw: unknown): Map<string, BackfillMatch> | null {
  if (!raw || typeof raw !== "object") return null;
  const r = (raw as { v?: unknown; r?: unknown }).r;
  if ((raw as { v?: unknown }).v !== 1 || !r || typeof r !== "object" || Array.isArray(r)) return null;
  const out = new Map<string, BackfillMatch>();
  for (const [id, m] of Object.entries(r as Record<string, unknown>).slice(0, BACKFILL_MAX)) {
    if (!GC_ID.test(id)) continue;
    if (!m || typeof m !== "object" || Array.isArray(m)) {
      out.set(id, null);
      continue;
    }
    const players: NonNullable<BackfillMatch> = {};
    for (const [gcId, v] of Object.entries(m as Record<string, unknown>).slice(0, 12)) {
      if (!GC_ID.test(gcId) || !Array.isArray(v)) continue;
      const [p, a] = v as unknown[];
      const profile = Array.isArray(p) ? parseProfile(Object.fromEntries(PROFILE_AXES.map((k, i) => [k, p[i]]))) : null;
      players[gcId] = { profile, archetype: typeof a === "string" ? parseArchetype({ key: a }) : null };
    }
    out.set(id, Object.values(players).some((x) => x.profile) ? players : null);
  }
  return out;
}

/**
 * Acrescenta o radar e o selo aos jogadores do mapa guardado (pelo ID da GC). Só
 * acrescenta: um radar que o mapa já tem fica, e nada mais muda. Marca o mapa como
 * conferido (`profileChecked`) para não ser tentado de novo, mesmo sem dados na GC.
 */
export function mergeBackfill(map: GcMapStored, found: BackfillMatch): { data: GcMapStored; filled: number } {
  let filled = 0;
  const players = map.players.map((p) => {
    const f = found?.[p.gcId];
    if (!f || p.profile) return p;
    if (f.profile) filled++;
    return { ...p, profile: f.profile, archetype: p.archetype ?? f.archetype };
  });
  return { data: { ...map, players, profileChecked: true }, filled };
}

/** Mapa ainda sem radar e nunca conferido (pelo primeiro jogador e pela marca). */
export const needsBackfill = (row: { gc_match_id: string | null; p0: unknown; checked: unknown }) =>
  !!row.gc_match_id && GC_ID.test(row.gc_match_id) && !row.p0 && row.checked !== true;
