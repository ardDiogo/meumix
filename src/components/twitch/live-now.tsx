import { getDataSource } from "@/services";
import { liveChannels, toStreamItems } from "@/services/twitch";
import { liveYoutube, toYoutubeStreamItems } from "@/services/youtube";
import { TwitchStreams } from "./twitch-streams";

/** "Ao vivo agora": jogadores transmitindo na Twitch ou no YouTube (some quando ninguém está ao vivo). */
export async function LiveNow() {
  const [lives, youtube] = await Promise.all([liveChannels(), liveYoutube()]);
  if (!lives.length && !youtube.length) return null;
  const players = new Map((await getDataSource().listPlayers()).map((p) => [p.id, p]));
  const items = [...toStreamItems(lives, players), ...toYoutubeStreamItems(youtube, players)];
  if (!items.length) return null;
  const where = [
    items.some((i) => i.provider !== "youtube") && "na Twitch",
    items.some((i) => i.provider === "youtube") && "no YouTube",
  ]
    .filter(Boolean)
    .join(" e ");
  return (
    <TwitchStreams
      className="mb-4"
      title="Ao vivo agora"
      description={`${items.length} ${items.length > 1 ? "jogadores transmitindo" : "jogador transmitindo"} ${where}`}
      items={items}
    />
  );
}
