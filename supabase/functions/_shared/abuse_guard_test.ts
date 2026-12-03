import { assert, assertEquals, assertFalse, assertRejects } from "jsr:@std/assert@1";
import {
  clientIp, hasProjectKey, isIp, isValidLatLng, isValidShortText, isValidStopId, subnetKey,
  projectKeys, rateLimit, type RpcFn,
} from "./abuse_guard.ts";

const env = (vars: Record<string, string>) => ({ get: (k: string) => vars[k] });

Deno.test("projectKeys reads publishable keys and the legacy anon key", () => {
  const keys = projectKeys(env({
    SUPABASE_PUBLISHABLE_KEYS: '{"default":"sb_publishable_a","web":"sb_publishable_b"}',
    SUPABASE_ANON_KEY: "anon-jwt",
  }));
  assertEquals(keys.sort(), ["anon-jwt", "sb_publishable_a", "sb_publishable_b"]);
  assertEquals(projectKeys(env({ SUPABASE_PUBLISHABLE_KEYS: "not-json" })), []);
});

Deno.test("hasProjectKey accepts only this project's keys, via apikey or Bearer", () => {
  const keys = ["sb_publishable_a"];
  const req = (h: Record<string, string>) => new Request("https://x/", { headers: h });
  assert(hasProjectKey(req({ apikey: "sb_publishable_a" }), keys));
  assert(hasProjectKey(req({ authorization: "Bearer sb_publishable_a" }), keys));
  assertFalse(hasProjectKey(req({ apikey: "someone-elses-key" }), keys));
  assertFalse(hasProjectKey(req({}), keys));
  assertFalse(hasProjectKey(req({ apikey: "sb_publishable_a" }), []), "fails closed with no keys");
});

const stub = (count: number, error: { message: string } | null = null): RpcFn =>
  () => Promise.resolve({ data: error ? null : [{ count, reset_time_ms: Date.now() + 30_000 }], error });

Deno.test("rateLimit allows up to max and denies beyond it", async () => {
  assert((await rateLimit("k", 30, 60_000, stub(30))).allowed);
  const over = await rateLimit("k", 30, 60_000, stub(31));
  assertFalse(over.allowed);
  assert(over.retryAfterSeconds >= 1);
});

Deno.test("rateLimit fails closed when the counter store errors or returns junk", async () => {
  await assertRejects(() => rateLimit("k", 30, 60_000, stub(0, { message: "down" })));
  await assertRejects(() => rateLimit("k", 30, 60_000, () => Promise.resolve({ data: [{}], error: null })));
});

Deno.test("validators", () => {
  assert(isValidStopId("211310"));
  assertFalse(isValidStopId("211310; drop"));
  assertFalse(isValidStopId("x".repeat(25)));
  assert(isValidLatLng(-33.77, 151.11));
  assertFalse(isValidLatLng(91, 0));
  assertFalse(isValidLatLng(NaN, 0));
  assert(isValidShortText("Macquarie"));
  assertFalse(isValidShortText("x".repeat(65)));
  assertFalse(isValidShortText("bad\u0000"));
});

Deno.test("clientIp prefers the edge header and never trusts the first forwarded hop", () => {
  const r = (h: Record<string, string>) => new Request("https://x/", { headers: h });
  assertEquals(clientIp(r({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.6" })), "1.1.1.1");
  assertEquals(clientIp(r({ "x-forwarded-for": "6.6.6.6, 2.2.2.2" })), "2.2.2.2");
  assertEquals(clientIp(r({})), "invalid");
});

Deno.test("clientIp collapses malformed values into one shared bucket", () => {
  const r = (h: Record<string, string>) => new Request("https://x/", { headers: h });
  assertEquals(clientIp(r({ "cf-connecting-ip": "not-an-ip-" + "x".repeat(200) })), "invalid");
  assertEquals(clientIp(r({ "cf-connecting-ip": "999.1.1.1" })), "invalid");
  assertEquals(clientIp(r({ "cf-connecting-ip": "2001:DB8::1" })), "2001:db8::1");
  assert(isIp("203.0.113.9"));
  assertFalse(isIp("1:2:3:4:5:6:7:8:9"));
  assertFalse(isIp("1::2::3"));
});

Deno.test("subnetKey groups IPv4 by /24 and IPv6 by /64", () => {
  assertEquals(subnetKey("203.0.113.9"), "203.0.113.0/24");
  assertEquals(subnetKey("203.0.113.200"), "203.0.113.0/24");
  assertEquals(subnetKey("2001:db8:abcd:12::1"), "2001:db8:abcd:12::/64");
  assertEquals(subnetKey("2001:db8:abcd:12:ffff::9"), "2001:db8:abcd:12::/64");
  assertEquals(subnetKey("invalid"), "invalid");
});
