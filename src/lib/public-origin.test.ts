import assert from "node:assert/strict";
import { test } from "node:test";
import { publicOrigin } from "./public-origin";
const r = (url: string, h: Record<string, string>) => new Request(url, { headers: h });
test("proxy", () => {
  assert.equal(
    publicOrigin(r("http://localhost:3000/auth/callback", { host: "meumix.app.br", "x-forwarded-proto": "https" })),
    "https://meumix.app.br",
  );
  assert.equal(
    publicOrigin(r("http://localhost:3000/x", { "x-forwarded-host": "meumix.app.br", host: "localhost:3000" })),
    "https://meumix.app.br",
  );
  assert.equal(publicOrigin(r("http://localhost:3000/x", { host: "localhost:3000" })), "http://localhost:3000");
});
