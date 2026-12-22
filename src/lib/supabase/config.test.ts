import { test } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { supabaseServerConfig } from "./config";

const PUBLIC = "https://api.meumix.app.br";
const KEY = "chave-de-teste";

function withEnv(env: Record<string, string | undefined>, fn: () => void) {
  const keys = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_INTERNAL_URL"];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  try {
    for (const k of keys) {
      if (env[k] === undefined) delete process.env[k];
      else process.env[k] = env[k];
    }
    fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

/** Nome do cookie que a biblioteca usa para um endereço (o mesmo que o navegador grava). */
const libraryCookieName = (url: string) =>
  (createClient(url, KEY, { auth: { persistSession: false } }).auth as unknown as { storageKey: string }).storageKey;

test("sem SUPABASE_INTERNAL_URL: servidor usa o endereço público, sem mudar o cookie", () => {
  withEnv({ NEXT_PUBLIC_SUPABASE_URL: PUBLIC, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY }, () => {
    assert.deepEqual(supabaseServerConfig(), { url: PUBLIC, anonKey: KEY, cookieOptions: undefined });
  });
});

test("com SUPABASE_INTERNAL_URL: servidor usa o caminho interno e o cookie do endereço público", () => {
  withEnv(
    { NEXT_PUBLIC_SUPABASE_URL: PUBLIC, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: KEY, SUPABASE_INTERNAL_URL: " http://127.0.0.1:8000/ " },
    () => {
      const c = supabaseServerConfig();
      assert.equal(c?.url, "http://127.0.0.1:8000");
      assert.equal(c?.anonKey, KEY);
      // Igual ao que a biblioteca deriva do endereço público (o navegador grava esse nome)...
      assert.equal(c?.cookieOptions?.name, libraryCookieName(PUBLIC));
      // ...e diferente do que ela derivaria do endereço interno (o erro que isso evita).
      assert.notEqual(c?.cookieOptions?.name, libraryCookieName("http://127.0.0.1:8000"));
    },
  );
});

test("sem configuração pública: continua null", () => {
  withEnv({ SUPABASE_INTERNAL_URL: "http://127.0.0.1:8000" }, () => {
    assert.equal(supabaseServerConfig(), null);
  });
});
