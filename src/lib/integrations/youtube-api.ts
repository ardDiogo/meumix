import "server-only";
import {
  channelIdFromHtml,
  parseIsoDuration,
  parseYoutubeFeed,
  type YoutubeFeedEntry,
  type YoutubeInput,
} from "@/lib/youtube";

/**
 * YouTube: a lista de vídeos de cada canal vem do feed público (sem chave e sem
 * cota); a API oficial (Data API v3, `YOUTUBE_API_KEY`) só confirma quais são
 * lives, quando começaram e quanto duraram — 1 unidade de cota a cada 50 vídeos.
 * Sem a chave, ao vivo e gravações simplesmente não aparecem.
 * `YOUTUBE_API_URL` e `YOUTUBE_SITE_URL` permitem trocar os endereços (testes).
 */
const API = () => process.env.YOUTUBE_API_URL?.trim() || "https://www.googleapis.com/youtube/v3";
const SITE = () => process.env.YOUTUBE_SITE_URL?.trim() || "https://www.youtube.com";
const TIMEOUT_MS = 10_000;

const apiKey = () => process.env.YOUTUBE_API_KEY?.trim() || null;
export const youtubeConfigured = () => apiKey() != null;

type Cache = number | false;
const cacheOpt = (revalidate: Cache) =>
  revalidate === false ? { cache: "no-store" as const } : { next: { revalidate } };

async function api<T>(path: string, params: Record<string, string>, revalidate: Cache): Promise<T[]> {
  const key = apiKey();
  if (!key) return [];
  const qs = new URLSearchParams({ ...params, key });
  const res = await fetch(`${API()}/${path}?${qs}`, {
    ...cacheOpt(revalidate),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  // Nunca inclui o endereço (ele leva a chave).
  if (!res.ok) throw new Error(`YouTube respondeu HTTP ${res.status} em /${path}.`);
  return ((await res.json()) as { items?: T[] }).items ?? [];
}

/** Últimos vídeos do canal (até 15), do mais novo para o mais antigo. */
export async function getChannelFeed(channelId: string, revalidate: Cache = 300): Promise<YoutubeFeedEntry[]> {
  const res = await fetch(`${SITE()}/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, {
    ...cacheOpt(revalidate),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Feed do YouTube respondeu HTTP ${res.status}.`);
  return parseYoutubeFeed(await res.text());
}

export interface YoutubeVideo {
  id: string;
  channelId: string;
  title: string;
  /** "live" = transmitindo agora; "upcoming" = agendada; "none" = vídeo ou live encerrada. */
  liveState: "live" | "upcoming" | "none";
  /** Só lives: início e fim reais. */
  startedAt: string | null;
  endedAt: string | null;
  durationSec: number;
  viewers: number | null;
  thumbnailUrl: string | null;
}

type RawVideo = {
  id: string;
  snippet?: {
    channelId?: string;
    title?: string;
    liveBroadcastContent?: string;
    thumbnails?: Record<string, { url?: string }>;
  };
  contentDetails?: { duration?: string };
  liveStreamingDetails?: { actualStartTime?: string; actualEndTime?: string; concurrentViewers?: string };
};

/** Detalhes dos vídeos (em lotes de 50, 1 unidade de cota por lote). */
export async function getVideos(ids: string[], revalidate: Cache = 300): Promise<YoutubeVideo[]> {
  const unique = [...new Set(ids)];
  const batches = Array.from({ length: Math.ceil(unique.length / 50) }, (_, i) => unique.slice(i * 50, i * 50 + 50));
  const lists = await Promise.all(
    batches.map((b) =>
      api<RawVideo>(
        "videos",
        { part: "snippet,contentDetails,liveStreamingDetails", id: b.join(","), maxResults: "50" },
        revalidate,
      ),
    ),
  );
  return lists.flat().map((v) => {
    const state = v.snippet?.liveBroadcastContent;
    const t = v.snippet?.thumbnails ?? {};
    return {
      id: v.id,
      channelId: v.snippet?.channelId ?? "",
      title: v.snippet?.title ?? "",
      liveState: state === "live" || state === "upcoming" ? state : "none",
      startedAt: v.liveStreamingDetails?.actualStartTime ?? null,
      endedAt: v.liveStreamingDetails?.actualEndTime ?? null,
      durationSec: parseIsoDuration(v.contentDetails?.duration ?? ""),
      viewers: v.liveStreamingDetails?.concurrentViewers ? Number(v.liveStreamingDetails.concurrentViewers) : null,
      thumbnailUrl: (t.maxres ?? t.standard ?? t.high ?? t.medium ?? t.default)?.url ?? null,
    };
  });
}

export interface YoutubeChannel {
  id: string;
  /** @nome, sem o @ (null se o canal não tem). */
  handle: string | null;
  title: string;
}

type RawChannel = { id: string; snippet?: { title?: string; customUrl?: string } };
const toChannel = (c: RawChannel): YoutubeChannel => ({
  id: c.id,
  handle: c.snippet?.customUrl?.startsWith("@") ? c.snippet.customUrl.slice(1).toLowerCase() : null,
  title: c.snippet?.title ?? "",
});

async function pageChannelId(url: string): Promise<string | null> {
  const res = await fetch(url, {
    cache: "no-store",
    headers: { "accept-language": "pt-BR,pt;q=0.9" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) return null;
  return channelIdFromHtml(await res.text());
}

/**
 * Descobre o canal. Com a chave, pela API (confirma que existe e traz o @nome);
 * sem ela, abrindo a página pública. `null` = canal não encontrado.
 */
export async function resolveChannel(input: YoutubeInput): Promise<YoutubeChannel | null> {
  if (youtubeConfigured()) {
    let id: string | null = input.type === "channel" ? input.id : null;
    if (input.type === "handle") {
      const [c] = await api<RawChannel>("channels", { part: "snippet", forHandle: `@${input.handle}` }, false);
      return c ? toChannel(c) : null;
    }
    if (input.type === "video") {
      const [v] = await getVideos([input.id], false);
      id = v?.channelId || null;
    }
    if (input.type === "page") id = await pageChannelId(input.url);
    if (!id) return null;
    const [c] = await api<RawChannel>("channels", { part: "snippet", id }, false);
    return c ? toChannel(c) : null;
  }
  if (input.type === "channel") return { id: input.id, handle: null, title: "" };
  const url =
    input.type === "handle"
      ? `${SITE()}/@${encodeURIComponent(input.handle)}`
      : input.type === "video"
        ? `${SITE()}/watch?v=${encodeURIComponent(input.id)}`
        : input.url;
  const id = await pageChannelId(url);
  if (!id) return null;
  return { id, handle: input.type === "handle" ? input.handle : null, title: "" };
}
