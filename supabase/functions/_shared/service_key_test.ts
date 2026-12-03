import { assertEquals, assertThrows } from "jsr:@std/assert@1";
import { serviceKey } from "./service_key.ts";

function withEnv(env: Record<string, string | undefined>, fn: () => void) {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = Deno.env.get(k);
    if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v);
  }
  try { fn(); } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) Deno.env.delete(k); else Deno.env.set(k, v);
    }
  }
}

Deno.test("prefers the new secret key", () => {
  withEnv({ SUPABASE_SECRET_KEYS: '{"default":"sb_secret_new"}', SUPABASE_SERVICE_ROLE_KEY: "legacy" }, () => {
    assertEquals(serviceKey(), "sb_secret_new");
  });
});

Deno.test("falls back to the legacy key when no secret key is injected", () => {
  withEnv({ SUPABASE_SECRET_KEYS: undefined, SUPABASE_SERVICE_ROLE_KEY: "legacy" }, () => {
    assertEquals(serviceKey(), "legacy");
  });
});

Deno.test("falls back on malformed SUPABASE_SECRET_KEYS and throws when nothing is set", () => {
  withEnv({ SUPABASE_SECRET_KEYS: "not-json", SUPABASE_SERVICE_ROLE_KEY: "legacy" }, () => {
    assertEquals(serviceKey(), "legacy");
  });
  withEnv({ SUPABASE_SECRET_KEYS: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined }, () => {
    assertThrows(() => serviceKey());
  });
});
