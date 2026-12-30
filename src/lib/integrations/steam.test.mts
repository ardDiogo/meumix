import assert from "node:assert/strict";
import { test } from "node:test";
import { parseSteamInput, pendingSteamLink, SteamTemporaryError } from "./steam.ts";

const limited = new SteamTemporaryError("a Steam respondeu 429");

test("apelido com a Steam limitando: guarda o link para resolver depois", () => {
  const input = parseSteamInput("https://steamcommunity.com/id/voltage")!;
  assert.deepEqual(pendingSteamLink(input, limited), {
    steamId: null,
    steamUrl: "https://steamcommunity.com/id/voltage",
  });
  // O cron lê o link salvo de volta como o mesmo apelido.
  assert.deepEqual(parseSteamInput(pendingSteamLink(input, limited)!.steamUrl), input);
});

test("SteamID64 com a Steam limitando: grava o número na hora", () => {
  const input = parseSteamInput("76561198140431498")!;
  assert.deepEqual(pendingSteamLink(input, limited), {
    steamId: "76561198140431498",
    steamUrl: "https://steamcommunity.com/profiles/76561198140431498",
  });
});

test("perfil inexistente ou outro erro: não vincula", () => {
  const input = parseSteamInput("https://steamcommunity.com/id/voltage")!;
  assert.equal(pendingSteamLink(input, new Error("perfil não encontrado")), null);
});
