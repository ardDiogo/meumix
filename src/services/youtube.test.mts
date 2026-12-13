/**
 * YouTube (src/services/youtube.ts): quem está ao vivo e qual gravação de live
 * entra no mix (a que cruza a janela do mix; ao vivo primeiro, senão a mais
 * longa). Banco e YouTube simulados. Rodar com `npm run test:youtube`.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const ROOT = new URL("../", import.meta.url).pathname.replace(/\/$/, "");
const url = (p: string) => pathToFileURL(`${ROOT}/${p}`).href;

const A = "UCaaaaaaaaaaaaaaaaaaaaaa";
const B = "UCbbbbbbbbbbbbbbbbbbbbbb";
const profiles = [
  { id: "p1", youtube_channel_id: A, youtube_handle: "aaa" },
  { id: "p2", youtube_channel_id: B, youtube_handle: null },
  { id: "p3", youtube_channel_id: null, youtube_handle: null },
];
const db = {
  from: () => {
    let rows = profiles;
    const q: any = {
      select: () => q,
      not: (c: string) => ((rows = rows.filter((r: any) => r[c] != null)), q),
      in: (c: string, v: string[]) => ((rows = rows.filter((r: any) => v.includes(r[c]))), q),
      then: (res: (v: unknown) => void) => res({ data: rows, error: null }),
    };
    return q;
  },
};
mock.module(url("lib/supabase/server.ts"), { namedExports: { createSupabaseServerClient: async () => db } });

// Vídeos: id → [canal, estado, início, fim, duração ISO]
type V = [string, string, string | null, string | null, string];
let videos: Record<string, V> = {};
let feeds: Record<string, string[]> = {};
const calls: string[] = [];
mock.method(globalThis, "fetch", async (input: string) => {
  const u = new URL(input);
  calls.push(u.pathname);
  if (u.pathname.endsWith("/feeds/videos.xml")) {
    const ids = feeds[u.searchParams.get("channel_id")!] ?? [];
    const xml = ids.map((id) => `<entry><yt:videoId>${id}</yt:videoId><title>${id}</title></entry>`).join("");
    return new Response(`<feed>${xml}</feed>`);
  }
  if (u.pathname.endsWith("/videos")) {
    assert.equal(u.searchParams.get("key"), "k");
    const items = u.searchParams
      .get("id")!
      .split(",")
      .filter((id) => videos[id])
      .map((id) => {
        const [channelId, state, start, end, dur] = videos[id]!;
        return {
          id,
          snippet: { channelId, title: `t-${id}`, liveBroadcastContent: state },
          contentDetails: { duration: dur },
          liveStreamingDetails: start ? { actualStartTime: start, actualEndTime: end ?? undefined } : undefined,
        };
      });
    return Response.json({ items });
  }
  return new Response("", { status: 404 });
});

process.env.YOUTUBE_API_KEY = "k";
const { liveYoutube, mixYoutubeBroadcasts } = await import(url("services/youtube.ts"));

// Mix de 11/12/2026 (janela: 11/12 12h até 12/12 6h, Brasília = 15h–09h UTC).
const MIX = "2026-12-11T23:00:00Z";

test("gravação: a live que cruza a janela; a mais longa; ignora vídeos comuns e de outro dia", async () => {
  feeds = { [A]: ["a1aaaaaaaaa", "a2aaaaaaaaa", "a3aaaaaaaaa", "a4aaaaaaaaa"], [B]: ["b1bbbbbbbbb"] };
  videos = {
    a1aaaaaaaaa: [A, "none", "2026-12-11T22:30:00Z", "2026-12-12T00:30:00Z", "PT2H"], // no mix, 2h
    a2aaaaaaaaa: [A, "none", "2026-12-11T23:00:00Z", "2026-12-11T23:30:00Z", "PT30M"], // no mix, mais curta
    a3aaaaaaaaa: [A, "none", null, null, "PT10M"], // vídeo comum
    a4aaaaaaaaa: [A, "none", "2026-12-09T22:00:00Z", "2026-12-10T01:00:00Z", "PT3H"], // outro dia
    b1bbbbbbbbb: [B, "none", "2026-12-12T10:00:00Z", "2026-12-12T12:00:00Z", "PT2H"], // depois da janela
  };
  const r = await mixYoutubeBroadcasts(MIX, ["p1", "p2", "p3"]);
  assert.deepEqual(
    r.map((x: any) => [x.playerId, x.video.id, x.live, x.video.durationSec]),
    [["p1", "a1aaaaaaaaa", false, 7200]],
  );
});

test("ao vivo: só quem está transmitindo agora; vídeo de outro canal no feed é ignorado", async () => {
  feeds = { [A]: ["a5aaaaaaaaa", "xxxxxxxxxxx"], [B]: ["b2bbbbbbbbb"] };
  videos = {
    a5aaaaaaaaa: [A, "live", new Date(Date.now() - 600_000).toISOString(), null, "P0D"],
    xxxxxxxxxxx: [B, "live", new Date().toISOString(), null, "P0D"],
    b2bbbbbbbbb: [B, "upcoming", null, null, "P0D"],
  };
  const r = await liveYoutube();
  assert.deepEqual(
    r.map((x: any) => [x.playerId, x.video.id]),
    [["p1", "a5aaaaaaaaa"]],
  );
});

test("um lote de detalhes para todos os canais (cota)", async () => {
  calls.length = 0;
  await liveYoutube();
  assert.equal(calls.filter((c) => c.endsWith("/videos")).length, 1);
});

test("sem a chave: nada é consultado", async () => {
  delete process.env.YOUTUBE_API_KEY;
  calls.length = 0;
  assert.deepEqual(await liveYoutube(), []);
  assert.deepEqual(await mixYoutubeBroadcasts(MIX, ["p1"]), []);
  assert.equal(calls.length, 0);
  process.env.YOUTUBE_API_KEY = "k";
});
