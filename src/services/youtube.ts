import "server-only";
import type { StreamItem } from "@/components/twitch/twitch-streams";
import { formatInt } from "@/lib/format";
import {
  getChannelFeed,
  getVideos,
  resolveChannel,
  youtubeConfigured,
  type YoutubeVideo,
} from "@/lib/integrations/youtube-api";
import { playerHref } from "@/lib/player-slug";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { cachedYoutubeLinks } from "./cached-reads";
import { mixBroadcastWindow } from "@/lib/twitch";
import {
  isYoutubeChannelId,
  parseYoutubeInput,
  youtubeEmbedUrl,
  youtubeThumbnailUrl,
  youtubeVideoUrl,
} from "@/lib/youtube";
import type { Player } from "@/types/domain";

export interface YoutubeLink {
  channelId: string;
  handle: string | null;
}

/**
 * Canal do YouTube de cada perfil. Falha aberta: sem a migração 0067 devolve um
 * mapa vazio e as telas simplesmente não mostram o YouTube.
 */
export async function profileYoutube(ids?: string[]): Promise<Map<string, YoutubeLink>> {
  const map = new Map<string, YoutubeLink>();
  if (ids && !ids.length) return map;
  // Lido em várias páginas: todos os canais vêm do cache compartilhado e são filtrados aqui.
  const cached = await cachedYoutubeLinks();
  if (cached) {
    const wanted = ids ? new Set(ids) : null;
    for (const p of cached) {
      const channelId = p.youtube_channel_id;
      if (channelId && isYoutubeChannelId(channelId) && (!wanted || wanted.has(p.id))) {
        map.set(p.id, { channelId, handle: p.youtube_handle ?? null });
      }
    }
    return map;
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) return map;
  let query = supabase
    .from("profiles")
    .select("id, youtube_channel_id, youtube_handle")
    .not("youtube_channel_id", "is", null);
  if (ids) query = query.in("id", [...new Set(ids)]);
  const { data, error } = await query;
  if (error) return map;
  for (const p of data ?? []) {
    const channelId = p.youtube_channel_id as string | null;
    if (channelId && isYoutubeChannelId(channelId)) {
      map.set(p.id as string, { channelId, handle: (p.youtube_handle as string | null) ?? null });
    }
  }
  return map;
}

export interface YoutubeBroadcast {
  playerId: string;
  video: YoutubeVideo;
  live: boolean;
}

/** Vídeos recentes de cada canal (feed público) com os detalhes da API. */
async function recentVideos(links: Map<string, YoutubeLink>, revalidate: number) {
  const feeds = await Promise.all(
    [...links].map(async ([playerId, link]) => {
      try {
        return { playerId, entries: await getChannelFeed(link.channelId, revalidate) };
      } catch {
        return { playerId, entries: [] };
      }
    }),
  );
  const ids = feeds.flatMap((f) => f.entries.map((e) => e.videoId));
  if (!ids.length) return [];
  const byId = new Map((await getVideos(ids, revalidate)).map((v) => [v.id, v]));
  return feeds.flatMap((f) =>
    f.entries.flatMap((e) => {
      const video = byId.get(e.videoId);
      // Só vídeos do próprio canal (o feed é do canal, mas confere).
      return video && video.channelId === links.get(f.playerId)!.channelId ? [{ playerId: f.playerId, video }] : [];
    }),
  );
}

/** Jogadores ao vivo agora no YouTube (opcionalmente só entre `ids`). Nunca lança erro. */
export async function liveYoutube(ids?: string[]): Promise<YoutubeBroadcast[]> {
  if (!youtubeConfigured()) return [];
  try {
    const links = await profileYoutube(ids);
    if (!links.size) return [];
    const videos = await recentVideos(links, 120);
    const seen = new Set<string>();
    return videos
      .filter((v) => v.video.liveState === "live")
      .sort((a, b) => (b.video.viewers ?? 0) - (a.video.viewers ?? 0))
      .filter((v) => !seen.has(v.playerId) && !!seen.add(v.playerId))
      .map((v) => ({ ...v, live: true }));
  } catch (e) {
    console.error("[youtube] lives:", e instanceof Error ? e.message : e);
    return [];
  }
}

/**
 * Lives (agora) e gravações de lives do YouTube que cruzam a janela do mix:
 * uma por jogador, a ao vivo primeiro, senão a mais longa. Nunca lança erro.
 */
export async function mixYoutubeBroadcasts(scheduledAt: string, playerIds: string[]): Promise<YoutubeBroadcast[]> {
  if (!youtubeConfigured() || !playerIds.length) return [];
  try {
    const links = await profileYoutube(playerIds);
    if (!links.size) return [];
    const { start, end } = mixBroadcastWindow(scheduledAt);
    const now = Date.now();
    const videos = await recentVideos(links, 300);
    const best = new Map<string, YoutubeBroadcast>();
    for (const { playerId, video } of videos) {
      if (!video.startedAt || video.liveState === "upcoming") continue;
      const live = video.liveState === "live";
      const from = Date.parse(video.startedAt);
      const to = live ? now : video.endedAt ? Date.parse(video.endedAt) : from + video.durationSec * 1000;
      if (!(from < end.getTime() && to > start.getTime())) continue;
      const cur = best.get(playerId);
      const longer = (v: YoutubeVideo) => v.durationSec;
      if (!cur || (live && !cur.live) || (!cur.live && !live && longer(video) > longer(cur.video))) {
        best.set(playerId, { playerId, video, live });
      }
    }
    return [...best.values()].sort(
      (a, b) => Number(b.live) - Number(a.live) || a.video.startedAt!.localeCompare(b.video.startedAt!),
    );
  } catch (e) {
    console.error("[youtube] transmissões do mix:", e instanceof Error ? e.message : e);
    return [];
  }
}

const timeFmt = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
const hm = (sec: number) => `${Math.floor(sec / 3600)}h${String(Math.floor((sec % 3600) / 60)).padStart(2, "0")}`;

/** Lives e gravações do YouTube prontas para o cartão de transmissões. */
export function toYoutubeStreamItems(
  entries: YoutubeBroadcast[],
  players: Map<string, Pick<Player, "id" | "nickname" | "avatarUrl">>,
): StreamItem[] {
  return entries.flatMap(({ playerId, video, live }) => {
    const p = players.get(playerId);
    if (!p) return [];
    const at = video.startedAt ? timeFmt.format(new Date(video.startedAt)) : "";
    const meta = live
      ? `YouTube · ${video.viewers != null ? `${formatInt(video.viewers)} assistindo · ` : ""}desde ${at}`
      : `YouTube · Gravação · ${at}${video.durationSec ? ` · ${hm(video.durationSec)}` : ""}`;
    return [
      {
        key: `${playerId}:yt:${video.id}`,
        provider: "youtube" as const,
        playerName: p.nickname,
        playerHref: playerHref(p),
        avatarUrl: p.avatarUrl,
        live,
        src: youtubeEmbedUrl(video.id),
        url: youtubeVideoUrl(video.id),
        title: video.title,
        meta,
        thumbnailUrl: video.thumbnailUrl ?? youtubeThumbnailUrl(video.id),
      },
    ];
  });
}

/** Valida o canal: `channel` null = remover. */
export async function resolveYoutubeChannel(
  input: string,
): Promise<{ ok: true; channel: YoutubeLink | null } | { ok: false; message: string }> {
  if (!input.trim()) return { ok: true, channel: null };
  const parsed = parseYoutubeInput(input);
  if (!parsed) return { ok: false, message: "Canal inválido. Ex.: https://www.youtube.com/@seucanal" };
  try {
    const found = await resolveChannel(parsed);
    if (!found) return { ok: false, message: "Não encontrei esse canal no YouTube. Confira o link." };
    return { ok: true, channel: { channelId: found.id, handle: found.handle } };
  } catch {
    // YouTube fora do ar: só dá para salvar quando o próprio ID do canal foi informado.
    if (parsed.type === "channel") return { ok: true, channel: { channelId: parsed.id, handle: null } };
    return { ok: false, message: "Não consegui consultar o YouTube agora. Tente de novo em instantes." };
  }
}
