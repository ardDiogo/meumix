/**
 * Ferramenta temporária: completa Fragging e Lurking nos mapas da GC já
 * importados antes da atualização da GC. O botão (favorito) roda numa aba da
 * GC, com o login de quem clicou, busca as estatísticas das partidas da lista e
 * abre o MeuMix só com o `profile` de cada jogador. Os cookies da GC nunca
 * saem do navegador.
 */
import type { GcMapStored } from "./gc-api";
import { EXTRA_AXES, parseExtraAxes, type ExtraAxis } from "./gc-profile";

/** Partidas por clique do botão (o endereço do MeuMix leva os dados). */
export const BACKFILL_BATCH = 40;
export const BACKFILL_PATH = "/admin/perfil-gc";

export type ExtrasByPlayer = Map<string, Partial<Record<ExtraAxis, number>>>;
/** Número da partida na GC → ID do jogador na GC → eixos novos. */
export type BackfillData = Map<string, ExtrasByPlayer>;

const isId = (v: unknown): v is string => typeof v === "string" && /^\d{1,12}$/.test(v);

/** Endereço da GC que leva o lote de partidas (o botão lê daqui). */
export function gcBackfillUrl(ids: string[]) {
  return `https://gamersclub.com.br/#meumix=${ids.filter(isId).slice(0, BACKFILL_BATCH).join(",")}`;
}

/**
 * O botão é sempre o mesmo: a lista de partidas vem no endereço da aba da GC
 * (`#meumix=1,2,3`) ou, se a GC apagar, é colada quando ele pergunta. A aba do
 * MeuMix abre já no clique (depois da espera o navegador bloqueia como pop-up);
 * se mesmo assim for bloqueada, a própria aba da GC vai para o MeuMix.
 */
export function gcBackfillBookmarklet(origin: string) {
  const code = `(async()=>{try{
if(location.hostname.indexOf('gamersclub.com.br')<0){alert('Use este botão numa aba da Gamers Club (logado).');return}
var h=(location.hash.match(/meumix=([\\d,]+)/)||[])[1]||prompt('Cole a lista de partidas que o MeuMix mostrou:')||'';
var ids=h.split(',').filter(function(x){return /^\\d{1,12}$/.test(x)}).slice(0,${BACKFILL_BATCH}),out={},falhou=0;
if(!ids.length){alert('Nenhuma partida na lista. Abra pelo link do MeuMix (Admin > Completar perfil da GC).');return}
var w=window.open('about:blank','_blank');if(w)w.document.write('<p style="font:16px sans-serif">Lendo as partidas na GC... deixe esta aba aberta.</p>');
for(var i=0;i<ids.length;i++){document.title='MeuMix '+(i+1)+'/'+ids.length;
var j=await fetch('/api/lobby/match/'+ids[i]+'/stats',{credentials:'include',headers:{accept:'application/json'}}).then(function(r){return r.ok?r.json():null}).catch(function(){return null});
var ps=j&&j.players;if(!ps){falhou++;continue}
var o={};Object.keys(ps).forEach(function(k){var p=ps[k]&&ps[k].profile;if(p)o[k]={fragging:p.fragging,solo:p.solo}});out[ids[i]]=o;
await new Promise(function(r){setTimeout(r,250)})}
if(!Object.keys(out).length){if(w)w.close();alert('Não consegui ler nenhuma partida. Confira se você está logado na GC.');return}
var u=${JSON.stringify(`${origin}${BACKFILL_PATH}`)}+'#'+encodeURIComponent(JSON.stringify({v:1,maps:out,falhou:falhou}));
if(w&&!w.closed)w.location.href=u;else location.href=u;
}catch(e){alert('Erro: '+e.message)}})()`;
  return `javascript:${encodeURIComponent(code.replace(/\n/g, ""))}`;
}

/** Lê o que o botão mandou; ignora o que vier fora do esperado. */
export function parseBackfillPayload(raw: unknown): { data: BackfillData; failed: number } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { v?: unknown; maps?: unknown; falhou?: unknown };
  if (r.v !== 1 || !r.maps || typeof r.maps !== "object") return null;
  const data: BackfillData = new Map();
  for (const [matchId, players] of Object.entries(r.maps as Record<string, unknown>)) {
    if (!isId(matchId) || !players || typeof players !== "object") continue;
    const byPlayer: ExtrasByPlayer = new Map();
    for (const [gcId, profile] of Object.entries(players as Record<string, unknown>)) {
      if (!isId(gcId)) continue;
      const extras = parseExtraAxes(profile);
      if (Object.keys(extras).length) byPlayer.set(gcId, extras);
    }
    if (byPlayer.size) data.set(matchId, byPlayer);
  }
  const failed = Number(r.falhou);
  return { data, failed: Number.isInteger(failed) && failed > 0 ? failed : 0 };
}

/** O mapa ainda tem jogador com radar e sem algum dos eixos novos. */
export function needsExtras(map: GcMapStored): boolean {
  return (map.players ?? []).some((p) => p.profile && EXTRA_AXES.some((ax) => p.profile![ax] == null));
}

/**
 * Acrescenta Fragging e Lurking ao radar dos jogadores do mapa. Só preenche o que
 * falta: não mexe em nenhum outro campo nem troca um valor que já existe. Null
 * quando não há nada a mudar.
 */
export function mergeExtras(map: GcMapStored, extras: ExtrasByPlayer): GcMapStored | null {
  let changed = 0;
  const players = map.players.map((p) => {
    const add = extras.get(p.gcId);
    if (!p.profile || !add) return p;
    const profile = { ...p.profile };
    const before = changed;
    for (const ax of EXTRA_AXES) {
      if (profile[ax] == null && add[ax] != null) {
        profile[ax] = add[ax];
        changed++;
      }
    }
    return changed === before ? p : { ...p, profile };
  });
  return changed ? { ...map, players } : null;
}
