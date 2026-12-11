/**
 * Ferramenta temporária: completa o Lurking (`solo`) e os acertos por parte do corpo
 * nos mapas da GC importados antes dessas abas. O botão (favorito) roda numa aba da
 * GC, com o login de quem clicou, busca as estatísticas das partidas da lista e
 * abre o MeuMix só com esses números de cada jogador. Os cookies da GC nunca
 * saem do navegador.
 */
import { parseHits, parseSolo, type GcHits, type GcMapStored, type GcSolo } from "./gc-api";

/** Partidas por clique do botão (o endereço do MeuMix leva os dados). */
export const BACKFILL_BATCH = 20;
export const BACKFILL_PATH = "/admin/detalhes-gc";

/** O que a GC mandou de um jogador (null: a GC não tem esse dado para a partida). */
export type DetailOf = { solo: GcSolo | null; hits: GcHits | null };
/** Número da partida na GC → ID do jogador na GC → detalhes. */
export type BackfillData = Map<string, Map<string, DetailOf>>;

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
 * Cada jogador vai compacto: [% longe TR, % longe CT, abates solo, rounds TR,
 * rounds CT, tiros, cabeça, peito, estômago, braços, pernas] (null onde não veio).
 */
export function gcBackfillBookmarklet(origin: string) {
  const code = `(async()=>{try{
if(location.hostname.indexOf('gamersclub.com.br')<0){alert('Use este botão numa aba da Gamers Club (logado).');return}
var h=(location.hash.match(/meumix=([\\d,]+)/)||[])[1]||prompt('Cole a lista de partidas que o MeuMix mostrou:')||'';
var ids=h.split(',').filter(function(x){return /^\\d{1,12}$/.test(x)}).slice(0,${BACKFILL_BATCH}),out={},falhou=0,dbg=null;
if(!ids.length){alert('Nenhuma partida na lista. Abra pelo link do MeuMix (Admin > Completar Lurking e acertos).');return}
var w=window.open('about:blank','_blank');if(w)w.document.write('<p style="font:16px sans-serif">Lendo as partidas na GC... deixe esta aba aberta.</p>');
var n=function(v){return v==null||v===''||isNaN(+v)?null:Math.round(+v*10)/10};
for(var i=0;i<ids.length;i++){document.title='MeuMix '+(i+1)+'/'+ids.length;
var j=await fetch('/api/lobby/match/'+ids[i]+'/stats',{credentials:'include',headers:{accept:'application/json'}}).then(function(r){return r.ok?r.json():null}).catch(function(){return null});
var ps=j&&j.players;if(!ps){falhou++;continue}
var o={};if(!dbg){var p0=ps[Object.keys(ps)[0]]||{};dbg={p:Object.keys(p0).slice(0,20),r:Object.keys(p0.row||{}).slice(0,20),d:Object.keys(p0.details||{}).slice(0,20),s:Object.keys(j).slice(0,20),v:JSON.stringify([(p0.row||{}).solo,(p0.details||{}).solo]).slice(0,300)}}Object.keys(ps).forEach(function(k){var p=ps[k]||{},s=(p.row||{}).solo,d=p.details||{},ds=d.solo||{},a=d.aim||{},hh=a.hits||{};
var dt=ds.t||{},dc=ds.ct||{},kt=n(dt.kills),kc=n(dc.kills);o[k]=[s&&n(s.isolatedT)!=null?n(s.isolatedT):n(dt.isolated),s&&n(s.isolatedCt)!=null?n(s.isolatedCt):n(dc.isolated),s&&n(s.kills)!=null?n(s.kills):kt!=null||kc!=null?(kt||0)+(kc||0):null,n((ds.t||{}).rounds),n((ds.ct||{}).rounds),a.hits?n(a.shots):null,n(hh.head),n(hh.chest),n(hh.stomach),n(hh.arms),n(hh.legs)]});out[ids[i]]=o;
await new Promise(function(r){setTimeout(r,250)})}
if(!Object.keys(out).length){if(w)w.close();alert('Não consegui ler nenhuma partida. Confira se você está logado na GC.');return}
var u=${JSON.stringify(`${origin}${BACKFILL_PATH}`)}+'#'+encodeURIComponent(JSON.stringify({v:2,maps:out,falhou:falhou,dbg:dbg}));
if(w&&!w.closed)w.location.href=u;else location.href=u;
}catch(e){alert('Erro: '+e.message)}})()`;
  return `javascript:${encodeURIComponent(code.replace(/\n/g, ""))}`;
}

/** Converte o jogador compacto do botão nos mesmos formatos da importação. */
function detailFrom(raw: unknown): DetailOf | null {
  if (!Array.isArray(raw) || raw.length !== 11) return null;
  const [t, ct, kills, tRounds, ctRounds, shots, head, chest, stomach, arms, legs] = raw as unknown[];
  return {
    solo: parseSolo(kills == null && t == null && ct == null ? null : { isolatedT: t, isolatedCt: ct, kills }, {
      t: { rounds: tRounds },
      ct: { rounds: ctRounds },
    }),
    hits: shots == null ? null : parseHits({ shots, hits: { head, chest, stomach, arms, legs } }),
  };
}

/** Lê o que o botão mandou; ignora o que vier fora do esperado. */
/** Amostra do formato que a GC devolveu (só nomes de campos, para diagnóstico). */
export type BackfillShape = {
  player: string[];
  row: string[];
  details: string[];
  top: string[];
  /** O bloco `solo` do primeiro jogador como veio (só números e nomes de campos). */
  solo: string;
} | null;

const keyList = (v: unknown) =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && /^[\w-]{1,40}$/.test(x)).slice(0, 20) : [];

export function parseBackfillPayload(
  raw: unknown,
): { data: BackfillData; failed: number; shape: BackfillShape } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { v?: unknown; maps?: unknown; falhou?: unknown; dbg?: unknown };
  if (r.v !== 2 || !r.maps || typeof r.maps !== "object") return null;
  const data: BackfillData = new Map();
  for (const [matchId, players] of Object.entries(r.maps as Record<string, unknown>)) {
    if (!isId(matchId) || !players || typeof players !== "object") continue;
    const byPlayer = new Map<string, DetailOf>();
    for (const [gcId, compact] of Object.entries(players as Record<string, unknown>)) {
      const d = isId(gcId) ? detailFrom(compact) : null;
      if (d) byPlayer.set(gcId, d);
    }
    if (byPlayer.size) data.set(matchId, byPlayer);
  }
  const failed = Number(r.falhou);
  const d = r.dbg && typeof r.dbg === "object" ? (r.dbg as Record<string, unknown>) : null;
  // Só letras, números e pontuação de JSON (nada de texto livre).
  const solo = typeof d?.v === "string" ? d.v.replace(/[^\w.,:{}[\]" -]/g, "").slice(0, 300) : "";
  const shape = d ? { player: keyList(d.p), row: keyList(d.r), details: keyList(d.d), top: keyList(d.s), solo } : null;
  return { data, failed: Number.isInteger(failed) && failed > 0 ? failed : 0, shape };
}

/**
 * O mapa ainda tem jogador que nunca recebeu o Lurking ou sem os acertos. Lurking vazio
 * não volta para a lista: a GC não tem esse dado nas partidas antigas (vem `null`).
 */
export function needsDetail(map: GcMapStored): boolean {
  return (map.players ?? []).some((p) => p.solo === undefined || p.hits == null);
}

/**
 * Acrescenta o Lurking e os acertos aos jogadores do mapa. Só preenche o que falta
 * (campo ausente, ou vazio quando agora veio um valor): não mexe em nenhum outro
 * campo nem troca um valor que já existe. Null quando não há nada a mudar.
 */
export function mergeDetail(map: GcMapStored, detail: Map<string, DetailOf>): GcMapStored | null {
  let changed = 0;
  const players = map.players.map((p) => {
    const add = detail.get(String(p.gcId));
    // Preenche o que nunca veio; o que veio vazio só é trocado por um valor de verdade.
    const fillSolo = p.solo === undefined || (p.solo === null && add?.solo != null);
    const fillHits = p.hits === undefined || (p.hits === null && add?.hits != null);
    if (!add || (!fillSolo && !fillHits)) return p;
    changed++;
    return { ...p, ...(fillSolo ? { solo: add.solo } : {}), ...(fillHits ? { hits: add.hits } : {}) };
  });
  return changed ? { ...map, players } : null;
}
