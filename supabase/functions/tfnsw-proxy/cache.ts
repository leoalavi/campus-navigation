/// Response cache and request normalisation for tfnsw-proxy (3 Dec 2026).
/// Departures and stop searches are public transport data, so one cache entry
/// can safely serve every caller.

export const ALLOWED_PARAMS = new Set([
  "action", "mode", "q", "stopId", "route", "direction", "lat", "lng",
]);
export const CACHE_TTL_MS = 30_000; // fresh
export const STALE_TTL_MS = 10 * 60_000; // served only while TfNSW backs us off
export const CACHE_MAX_ENTRIES = 500;

/// Coordinates are snapped to 2 decimal places (about 1 km).
export function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

export type ParsedRequest = {
  action: "" | "stop-search";
  mode: string;
  query: string;
  stopId: string;
  route: string;
  direction: string;
  location: { lat: number; lng: number } | null;
};

/// THE single parse of a request. The cache key and the handler both use its
/// result, so they can never disagree about what a request means.
export function parseRequest(
  p: URLSearchParams,
  normalizeMode: (v: string | null) => string,
): { ok: true; req: ParsedRequest; key: string } | { ok: false; error: string } {
  for (const k of p.keys()) if (!ALLOWED_PARAMS.has(k)) return { ok: false, error: "unknown_parameter" };
  const raw = (k: string) => p.get(k) ?? "";
  const action = raw("action");
  if (action !== "" && action !== "stop-search") return { ok: false, error: "invalid_action" };

  const query = raw("q").trim();
  const stopId = raw("stopId").trim();
  const route = raw("route").trim().toLowerCase();
  const direction = raw("direction").trim().toLowerCase();
  const latS = raw("lat").trim();
  const lngS = raw("lng").trim();

  if (!isShortText(query, 64) || !isShortText(route, 40) || !isShortText(direction, 40)) {
    return { ok: false, error: "invalid_text" };
  }
  if (stopId && !/^[0-9A-Za-z:_-]{1,24}$/.test(stopId)) return { ok: false, error: "invalid_stop" };

  let location: ParsedRequest["location"] = null;
  if (latS !== "" || lngS !== "") {
    if (latS === "" || lngS === "") return { ok: false, error: "invalid_location" };
    const lat = Number(latS);
    const lng = Number(lngS);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      return { ok: false, error: "invalid_location" };
    }
    location = { lat: roundCoord(lat), lng: roundCoord(lng) };
  }

  // Each request type accepts only its own fields, keeping the key space small.
  if (action === "stop-search" && (stopId || route || direction || location)) {
    return { ok: false, error: "unexpected_parameter" };
  }
  if (action === "" && query) return { ok: false, error: "unexpected_parameter" };

  const req: ParsedRequest = { action, mode: normalizeMode(p.get("mode")), query, stopId, route, direction, location };
  return { ok: true, req, key: JSON.stringify(req) };
}

/// The bare default-stop feed: its key varies only by mode (a small fixed set).
/// It is charged to its own upstream pool (index.ts), never exempt.
export function isDefaultStopFeed(r: ParsedRequest): boolean {
  return r.action === "" && !r.stopId && !r.location && !r.route && !r.direction;
}

function isShortText(v: string, max: number): boolean {
  return v.length <= max && !hasControlChar(v);
}

export class ResponseCache {
  #entries = new Map<string, { body: string; storedAt: number }>();
  constructor(private readonly maxEntries: number, private readonly now = () => Date.now()) {}

  /// The cached body if younger than maxAgeMs; entries older than the stale
  /// window are dropped.
  get(key: string, maxAgeMs: number): string | null {
    const entry = this.#entries.get(key);
    if (!entry) return null;
    const age = this.now() - entry.storedAt;
    if (age > STALE_TTL_MS) {
      this.#entries.delete(key);
      return null;
    }
    return age <= maxAgeMs ? entry.body : null;
  }

  set(key: string, body: string): string {
    this.#entries.delete(key); // re-insert: eviction drops the least recently stored
    if (this.#entries.size >= this.maxEntries) {
      const oldest = this.#entries.keys().next().value;
      if (oldest !== undefined) this.#entries.delete(oldest);
    }
    this.#entries.set(key, { body, storedAt: this.now() });
    return body;
  }

  get size(): number {
    return this.#entries.size;
  }
}

/// True if the string contains a control character (U+0000 to U+001F).
function hasControlChar(v: string): boolean {
  for (let i = 0; i < v.length; i++) if (v.charCodeAt(i) < 0x20) return true;
  return false;
}
