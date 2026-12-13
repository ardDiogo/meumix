/**
 * YouTube: canal de cada jogador, player incorporável e leitura do feed público
 * do canal. Funções puras (sem rede), testadas em youtube.test.ts.
 */
const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
const HANDLE = /^[A-Za-z0-9._-]{3,30}$/;

export type YoutubeInput =
  | { type: "channel"; id: string }
  | { type: "handle"; handle: string }
  | { type: "video"; id: string }
  /** Links antigos (/c/nome, /user/nome): só dá para descobrir o canal abrindo a página. */
  | { type: "page"; url: string };

/** Canal a partir de @nome, link do canal (/@nome, /channel/UC…, /c/…, /user/…) ou link de um vídeo. */
export function parseYoutubeInput(raw: string): YoutubeInput | null {
  const text = raw.trim();
  if (!text) return null;
  if (CHANNEL_ID.test(text)) return { type: "channel", id: text };
  if (!/[/:\s]/.test(text)) {
    const handle = text.replace(/^@/, "");
    return HANDLE.test(handle) && !/^\.|\.$/.test(handle) ? { type: "handle", handle: handle.toLowerCase() } : null;
  }
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);
  if (host === "youtu.be") return VIDEO_ID.test(parts[0] ?? "") ? { type: "video", id: parts[0]! } : null;
  if (!/^(www\.|m\.|music\.)?youtube\.com$/.test(host)) return null;
  const [first, second] = parts;
  if (!first) return null;
  if (first.startsWith("@")) {
    const handle = decodeURIComponent(first.slice(1));
    return HANDLE.test(handle) ? { type: "handle", handle: handle.toLowerCase() } : null;
  }
  if (first === "channel") return CHANNEL_ID.test(second ?? "") ? { type: "channel", id: second! } : null;
  if (first === "watch") {
    const v = url.searchParams.get("v") ?? "";
    return VIDEO_ID.test(v) ? { type: "video", id: v } : null;
  }
  if (first === "live" || first === "shorts" || first === "embed") {
    return VIDEO_ID.test(second ?? "") ? { type: "video", id: second! } : null;
  }
  if ((first === "c" || first === "user") && second && /^[A-Za-z0-9._-]{1,100}$/.test(second)) {
    return { type: "page", url: `https://www.youtube.com/${first}/${second}` };
  }
  return null;
}

export const isYoutubeChannelId = (id: string) => CHANNEL_ID.test(id);
export const isYoutubeVideoId = (id: string) => VIDEO_ID.test(id);

/** Página do canal: pelo @nome quando conhecido. */
export const youtubeChannelUrl = (channelId: string, handle?: string | null) =>
  handle ? `https://www.youtube.com/@${handle}` : `https://www.youtube.com/channel/${channelId}`;
export const youtubeVideoUrl = (id: string) => `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`;
/** Player sem cookies de rastreamento até o play. */
export const youtubeEmbedUrl = (id: string, autoplay = true) =>
  `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=${autoplay ? 1 : 0}&rel=0`;
export const youtubeThumbnailUrl = (id: string) => `https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`;

/** "PT2H5M3S" → segundos (formato de duração da API do YouTube). */
export function parseIsoDuration(text: string): number {
  const m = text.match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/);
  if (!m) return 0;
  return Number(m[1] ?? 0) * 86400 + Number(m[2] ?? 0) * 3600 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0);
}

export interface YoutubeFeedEntry {
  videoId: string;
  title: string;
  published: string;
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&");

/** Vídeos do feed público do canal (youtube.com/feeds/videos.xml), do mais novo para o mais antigo. */
export function parseYoutubeFeed(xml: string): YoutubeFeedEntry[] {
  const out: YoutubeFeedEntry[] = [];
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const videoId = entry!.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1]?.trim();
    if (!videoId || !VIDEO_ID.test(videoId)) continue;
    const title = decode(entry!.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim() ?? "");
    const published = entry!.match(/<published>([^<]+)<\/published>/)?.[1]?.trim() ?? "";
    out.push({ videoId, title, published });
  }
  return out;
}

/** ID do canal numa página do YouTube (para links antigos, sem a chave da API). */
export function channelIdFromHtml(html: string): string | null {
  const id =
    html.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{22})"/)?.[1] ??
    html.match(/"(?:externalId|channelId)":"(UC[A-Za-z0-9_-]{22})"/)?.[1];
  return id ?? null;
}
