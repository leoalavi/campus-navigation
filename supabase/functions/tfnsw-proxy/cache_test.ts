import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { isDefaultStopFeed, parseRequest, ResponseCache, roundCoord, STALE_TTL_MS } from "./cache.ts";

const mode = (v: string | null) => ((v ?? "").toLowerCase() === "bus" ? "bus" : "metro");
const parse = (qs: string) => parseRequest(new URLSearchParams(qs), mode);
const key = (qs: string) => {
  const r = parse(qs);
  if (!r.ok) throw new Error(`rejected: ${qs} (${r.error})`);
  return r.key;
};
const error = (qs: string) => {
  const r = parse(qs);
  return r.ok ? null : r.error;
};

Deno.test("one parse feeds both the key and the handler", () => {
  const r = parse("stopId=211310&mode=Metro&route= T1 &lat=-33.77412&lng=151.11234");
  assert(r.ok);
  if (!r.ok) return;
  assertEquals(r.req.route, "t1");
  assertEquals(r.req.location, { lat: -33.77, lng: 151.11 });
  assertEquals(r.key, JSON.stringify(r.req), "the key is exactly the parsed request");
});

Deno.test("equivalent requests share a key; different ones don't", () => {
  assertEquals(key("stopId=211310&mode=metro"), key("mode=metro&stopId=211310"));
  assertEquals(key("action=stop-search&q= Macquarie "), key("q=Macquarie&action=stop-search"));
  assertFalse(key("action=stop-search&q=Macquarie") === key("action=stop-search&q=macquarie"));
  assertFalse(key("stopId=211310") === key("stopId=211311"));
});

Deno.test("coordinates: whitespace-only or one-sided are rejected, never half-used", () => {
  assertEquals(error("lat=%20&lng=151.1"), "invalid_location");
  assertEquals(error("lat=-33.7"), "invalid_location");
  assertEquals(error("lat=91&lng=0"), "invalid_location");
  assertEquals(error("lat=abc&lng=0"), "invalid_location");
  assertEquals(key("lat=%20%20&lng="), key(""), "both blank means no location");
});

Deno.test("non-canonical or mismatched parameters are rejected", () => {
  assertEquals(error("action=Stop-Search&q=x"), "invalid_action");
  assertEquals(error("cachebuster=1"), "unknown_parameter");
  assertEquals(error("action=stop-search&q=x&stopId=1"), "unexpected_parameter");
  assertEquals(error("q=x"), "unexpected_parameter");
  assertEquals(error("stopId=1;drop"), "invalid_stop");
  assertEquals(error("route=" + "x".repeat(41)), "invalid_text");
});

Deno.test("only the bare default-stop feed uses the default pool", () => {
  const exempt = (qs: string) => {
    const r = parse(qs);
    return r.ok && isDefaultStopFeed(r.req);
  };
  assert(exempt(""));
  assert(exempt("mode=bus"));
  assertFalse(exempt("route=t1"));
  assertFalse(exempt("stopId=211310"));
  assertFalse(exempt("lat=-33.7&lng=151.1"));
  assertFalse(exempt("action=stop-search&q=x"));
});

Deno.test("roundCoord snaps to about 1 km", () => {
  assertEquals(roundCoord(-33.77412), -33.77);
  assertEquals(roundCoord(151.1151), 151.12);
});

Deno.test("fresh, stale and expired entries", () => {
  let t = 1_000_000;
  const c = new ResponseCache(10, () => t);
  c.set("k", "body");
  assertEquals(c.get("k", 30_000), "body");
  t += 31_000;
  assertEquals(c.get("k", 30_000), null);
  assertEquals(c.get("k", STALE_TTL_MS), "body");
  t += STALE_TTL_MS;
  assertEquals(c.get("k", STALE_TTL_MS), null);
});

Deno.test("bounded size evicts the least recently stored entry", () => {
  const c = new ResponseCache(2);
  c.set("a", "1"); c.set("b", "2"); c.set("a", "1b"); c.set("c", "3");
  assertEquals(c.size, 2);
  assertEquals(c.get("b", 60_000), null);
  assertEquals(c.get("a", 60_000), "1b");
});
