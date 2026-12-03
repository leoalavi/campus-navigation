import { assert, assertEquals, assertFalse } from "jsr:@std/assert@1";
import { ALLOWED_PARAMS, cacheKeyFor, ResponseCache, STALE_TTL_MS } from "./cache.ts";

const mode = (v: string | null) => (v ?? "metro").toLowerCase();
const key = (qs: string) => cacheKeyFor(new URLSearchParams(qs), mode);

Deno.test("cache key ignores order, case and spacing, and rounds coordinates", () => {
  assertEquals(key("stopId=211310&mode=Metro"), key("mode=metro&stopId=211310"));
  assertEquals(key("action=stop-search&q= Macquarie "), key("q=macquarie&action=stop-search"));
  assertEquals(key("lat=-33.77412&lng=151.11234"), key("lat=-33.7743&lng=151.1121"));
  assertFalse(key("stopId=211310") === key("stopId=211311"));
});

Deno.test("only known parameters are allowed", () => {
  assert(ALLOWED_PARAMS.has("stopId"));
  assertFalse(ALLOWED_PARAMS.has("cachebuster"));
});

Deno.test("fresh, stale and expired entries", () => {
  let t = 1_000_000;
  const c = new ResponseCache(10, () => t);
  c.set("k", "body");
  assertEquals(c.get("k", 30_000), "body");
  t += 31_000;
  assertEquals(c.get("k", 30_000), null, "past fresh window");
  assertEquals(c.get("k", STALE_TTL_MS), "body", "still usable as stale");
  t += STALE_TTL_MS;
  assertEquals(c.get("k", STALE_TTL_MS), null, "expired entirely");
});

Deno.test("bounded size evicts the least recently stored entry", () => {
  const c = new ResponseCache(2);
  c.set("a", "1"); c.set("b", "2"); c.set("a", "1b"); c.set("c", "3");
  assertEquals(c.size, 2);
  assertEquals(c.get("b", 60_000), null);
  assertEquals(c.get("a", 60_000), "1b");
});
