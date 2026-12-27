/** Perfil criado pelo site quando a regra do cadastro falta no banco (incidente de 26/12). */
import assert from "node:assert/strict";
import test from "node:test";
import { ensureProfile } from "./profile-ensure.ts";

function fakeAdmin(existing: boolean) {
  const calls: { inserted?: Record<string, unknown>; rpc: string[] } = { rpc: [] };
  const admin = {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: existing ? { id: "u1" } : null, error: null }) }),
      }),
      upsert: async (row: Record<string, unknown>) => {
        calls.inserted = row;
        return { error: null };
      },
    }),
    rpc: async (name: string, args: Record<string, number | null>) => {
      calls.rpc.push(name);
      return name === "initial_elo_from_gc"
        ? { data: args.p_gc === 10 ? 285 : 0, error: null }
        : { data: 3, error: null };
    },
  };
  return { admin: admin as never, calls };
}

test("logado sem perfil: cria com nick, GC e ELO/nível do banco, sem liga", async () => {
  const { admin, calls } = fakeAdmin(false);
  const created = await ensureProfile(
    { id: "u1", email: "x@y.com", user_metadata: { display_name: " ldvn ", gc_level: 10 } },
    admin,
  );
  assert.equal(created, true);
  assert.deepEqual(calls.rpc, ["initial_elo_from_gc", "level_for_elo"]);
  assert.deepEqual(calls.inserted, {
    id: "u1",
    display_name: "ldvn",
    full_name: null,
    gc_level: 10,
    elo: 285,
    level: 3,
  });
});

test("sem nick no cadastro: usa o começo do e-mail", async () => {
  const { admin, calls } = fakeAdmin(false);
  await ensureProfile({ id: "u1", email: "lucas@x.com", user_metadata: {} }, admin);
  assert.equal(calls.inserted?.display_name, "lucas");
  assert.equal(calls.inserted?.gc_level, null);
});

test("perfil já existe: não mexe em nada", async () => {
  const { admin, calls } = fakeAdmin(true);
  assert.equal(await ensureProfile({ id: "u1", email: "x@y.com" }, admin), false);
  assert.equal(calls.inserted, undefined);
  assert.deepEqual(calls.rpc, []);
});
