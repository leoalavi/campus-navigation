import { assert, assertEquals, assertFalse, assertRejects } from "jsr:@std/assert@1";
import {
  clientIp, hasProjectKey, isIp, isValidLatLng, isValidShortText, isValidStopId, normaliseIp, subnetKey,
  projectKeys, rateLimit, guardPublicRequest, dailyCap, type RpcFn,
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

Deno.test("clientIp trusts only cf-connecting-ip, never X-Forwarded-For", () => {
  const r = (h: Record<string, string>) => new Request("https://x/", { headers: h });
  assertEquals(clientIp(r({ "cf-connecting-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.6" })), "1.1.1.1");
  assertEquals(clientIp(r({ "x-forwarded-for": "6.6.6.6, 2.2.2.2" })), "invalid", "XFF is ignored");
  assertEquals(clientIp(r({})), "invalid");
});

Deno.test("clientIp collapses malformed values into one shared bucket", () => {
  const r = (h: Record<string, string>) => new Request("https://x/", { headers: h });
  assertEquals(clientIp(r({ "cf-connecting-ip": "not-an-ip-" + "x".repeat(200) })), "invalid");
  assertEquals(clientIp(r({ "cf-connecting-ip": "999.1.1.1" })), "invalid");
  assertEquals(clientIp(r({ "cf-connecting-ip": "2001:DB8::1" })), "2001:db8:0:0:0:0:0:1");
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

Deno.test("IPv4-mapped and compatible IPv6 become plain IPv4 and share its /24", () => {
  const r = (ip: string) => new Request("https://x/", { headers: { "cf-connecting-ip": ip } });
  assertEquals(clientIp(r("::ffff:203.0.113.9")), "203.0.113.9");
  assertEquals(clientIp(r("::ffff:cb00:7109")), "203.0.113.9");
  assertEquals(clientIp(r("::203.0.113.9")), "203.0.113.9");
  assertEquals(subnetKey(clientIp(r("::ffff:203.0.113.9"))), "203.0.113.0/24");
});

Deno.test("special IPv6 addresses get their own bucket, not a shared zero /64", () => {
  assertEquals(subnetKey(normaliseIpOrThrow("::1")), "special:0:0:0:0:0:0:0:1");
  assertEquals(subnetKey(normaliseIpOrThrow("fe80::1")), "special:fe80:0:0:0:0:0:0:1");
  assertFalse(subnetKey(normaliseIpOrThrow("::1")) === subnetKey(normaliseIpOrThrow("::2:1")));
});

Deno.test("strict IPv6 parsing", () => {
  assert(isIp("2001:db8:0:0:0:0:0:1"));
  assertFalse(isIp("2001:db8:0:0:0:0:0"), "7 groups without ::");
  assertFalse(isIp("1:2:3:4:5:6:7:8::"), "no room for ::");
  assertFalse(isIp("12345::1"));
});

function normaliseIpOrThrow(v: string): string {
  const n = normaliseIp(v);
  if (n === null) throw new Error(`not an ip: ${v}`);
  return n;
}

Deno.test("keys the apps were built with are accepted through PUBLIC_CLIENT_KEYS", () => {
  const keys = projectKeys({
    get: (n: string) =>
      ({ SUPABASE_ANON_KEY: "injected", PUBLIC_CLIENT_KEYS: " app-key , ,other" } as Record<string, string>)[n],
  });
  assertEquals(keys, ["injected", "app-key", "other"]);
  const req = (apikey: string) => new Request("https://x.test", { headers: { apikey } });
  assertEquals(hasProjectKey(req("app-key"), keys), true);
  assertEquals(hasProjectKey(req("stranger"), keys), false);
});

Deno.test("guardPublicRequest: key first, then address, then network, failing closed", async () => {
  const seen: string[] = [];
  const rpc = (counts: Record<string, number>): RpcFn => (_n, a) => {
    const key = String(a.rl_key);
    seen.push(key);
    const count = Object.entries(counts).find(([k]) => key.includes(k))?.[1] ?? 1;
    return Promise.resolve({ data: [{ count, reset_time_ms: Date.now() + 5000 }], error: null });
  };
  const req = (apikey: string) =>
    new Request("https://x.test", { headers: { apikey, "cf-connecting-ip": "198.51.100.7" } });
  const opts = { name: "f", perIp: 5, perNetwork: 10, keys: ["k"] };
  assertEquals((await guardPublicRequest(req("no"), { ...opts, rpc: rpc({}) }))?.status, 401);
  assertEquals(seen.length, 0);
  assertEquals(await guardPublicRequest(req("k"), { ...opts, rpc: rpc({}) }), null);
  assertEquals(seen, ["f:ip:198.51.100.7", "f:net:198.51.100.0/24"]);
  assertEquals((await guardPublicRequest(req("k"), { ...opts, rpc: rpc({ ":ip:": 6 }) }))?.status, 429);
  assertEquals((await guardPublicRequest(req("k"), { ...opts, rpc: rpc({ ":net:": 11 }) }))?.status, 429);
  const broken: RpcFn = () => Promise.resolve({ data: null, error: { message: "down" } });
  assertEquals((await guardPublicRequest(req("k"), { ...opts, rpc: broken }))?.status, 503);
});

Deno.test("dailyCap uses the default when unset and zero when invalid", () => {
  assertEquals([undefined, "", "0", "25", "-1", "abc"].map((v) => dailyCap(v, 300)), [300, 300, 0, 25, 0, 0]);
});
