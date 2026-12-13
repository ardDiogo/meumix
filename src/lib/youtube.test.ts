import { test } from "node:test";
import assert from "node:assert/strict";
import {
  channelIdFromHtml,
  parseIsoDuration,
  parseYoutubeFeed,
  parseYoutubeInput,
  youtubeChannelUrl,
  youtubeEmbedUrl,
} from "./youtube";

const UC = "UCabcdefghijklmnopqrstuv"; // UC + 22

test("parseYoutubeInput: @nome, links do canal e de vídeos", () => {
  assert.deepEqual(parseYoutubeInput("@Paiked"), { type: "handle", handle: "paiked" });
  assert.deepEqual(parseYoutubeInput("paiked"), { type: "handle", handle: "paiked" });
  assert.deepEqual(parseYoutubeInput("https://www.youtube.com/@Paiked/streams"), { type: "handle", handle: "paiked" });
  assert.deepEqual(parseYoutubeInput("youtube.com/@paiked"), { type: "handle", handle: "paiked" });
  assert.deepEqual(parseYoutubeInput("https://m.youtube.com/@paiked"), { type: "handle", handle: "paiked" });
  assert.deepEqual(parseYoutubeInput(UC), { type: "channel", id: UC });
  assert.deepEqual(parseYoutubeInput(`https://www.youtube.com/channel/${UC}`), { type: "channel", id: UC });
  assert.deepEqual(parseYoutubeInput("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10"), {
    type: "video",
    id: "dQw4w9WgXcQ",
  });
  assert.deepEqual(parseYoutubeInput("https://youtu.be/dQw4w9WgXcQ?si=x"), { type: "video", id: "dQw4w9WgXcQ" });
  assert.deepEqual(parseYoutubeInput("https://www.youtube.com/live/dQw4w9WgXcQ"), { type: "video", id: "dQw4w9WgXcQ" });
  assert.deepEqual(parseYoutubeInput("https://www.youtube.com/c/Canal"), {
    type: "page",
    url: "https://www.youtube.com/c/Canal",
  });
  assert.deepEqual(parseYoutubeInput("https://www.youtube.com/user/canal"), {
    type: "page",
    url: "https://www.youtube.com/user/canal",
  });
});

test("parseYoutubeInput: recusa o que não é canal do YouTube", () => {
  for (const bad of [
    "",
    "  ",
    "ab",
    "https://www.twitch.tv/paiked",
    "https://evil.com/@paiked",
    "https://youtube.com.evil.com/@paiked",
    "https://www.youtube.com/",
    "https://www.youtube.com/channel/UCcurto",
    "https://www.youtube.com/watch?v=curto",
    "javascript:alert(1)",
    "nome com espaço",
  ]) {
    assert.equal(parseYoutubeInput(bad), null, bad);
  }
});

test("links e player", () => {
  assert.equal(youtubeChannelUrl(UC, "paiked"), "https://www.youtube.com/@paiked");
  assert.equal(youtubeChannelUrl(UC, null), `https://www.youtube.com/channel/${UC}`);
  assert.equal(youtubeEmbedUrl("dQw4w9WgXcQ"), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0");
});

test("parseIsoDuration", () => {
  assert.equal(parseIsoDuration("PT2H5M3S"), 7503);
  assert.equal(parseIsoDuration("PT45M"), 2700);
  assert.equal(parseIsoDuration("P1DT1H"), 90000);
  assert.equal(parseIsoDuration("P0D"), 0);
  assert.equal(parseIsoDuration("lixo"), 0);
});

test("parseYoutubeFeed: vídeos do feed, título decodificado", () => {
  const xml = `<?xml version="1.0"?><feed>
    <entry><id>yt:video:aaaaaaaaaaa</id><yt:videoId>aaaaaaaaaaa</yt:videoId><title>MIX &amp; &quot;resenha&quot;</title>
      <published>2026-12-11T22:40:00+00:00</published></entry>
    <entry><yt:videoId>invalido</yt:videoId><title>x</title><published>2026-12-10T00:00:00+00:00</published></entry>
    <entry><yt:videoId>bbbbbbbbbbb</yt:videoId><title>Outro</title><published>2026-12-09T20:00:00+00:00</published></entry>
  </feed>`;
  assert.deepEqual(parseYoutubeFeed(xml), [
    { videoId: "aaaaaaaaaaa", title: 'MIX & "resenha"', published: "2026-12-11T22:40:00+00:00" },
    { videoId: "bbbbbbbbbbb", title: "Outro", published: "2026-12-09T20:00:00+00:00" },
  ]);
  assert.deepEqual(parseYoutubeFeed("<html>erro</html>"), []);
});

test("channelIdFromHtml", () => {
  assert.equal(channelIdFromHtml(`<link rel="canonical" href="https://www.youtube.com/channel/${UC}">`), UC);
  assert.equal(channelIdFromHtml(`{"externalId":"${UC}"}`), UC);
  assert.equal(channelIdFromHtml("<html></html>"), null);
});
