/// Response cache and request normalisation for tfnsw-proxy (3 Dec 2026).
/// Departures and stop searches are public transport data, so one cache entry
/// can safely serve every caller.

export const ALLOWED_PARAMS = new Set([
  "action", "mode", "q", "stopId", "route", "direction", "lat", "lng",
]);
export const CACHE_TTL_MS = 30_000; // fresh
export const STALE_TTL_MS = 10 * 60_000; // served only while TfNSW backs us off
export const CACHE_MAX_ENTRIES = 500;

/// Coordinates are snapped to 2 decimal places (about 1 km) for BOTH the
/// cache key and the nearest-stop lookup.
export function roundCoord(n: number): number {
  return Math.round(n * 100) / 100;
}

/// Cache key from the same normalised values the handler uses: `action` must
/// already be "" or "stop-search" (validated before this), `q` is trimmed
/// but not re-cased (it is sent to TfNSW as is), `route`/`direction` are
/// trimmed and lower-cased exactly as the handler does, and coordinates are
/// rounded with roundCoord. Unknown parameters are rejected before this.
export function cacheKeyFor(
  p: URLSearchParams,
  normalizeMode: (v: string | null) => string,
): string {
  const lower = (k: string) => (p.get(k) ?? "").trim().toLowerCase();
  const exact = (k: string) => (p.get(k) ?? "").trim();
  const coord = (k: string) => {
    const raw = p.get(k);
    const n = Number(raw);
    return raw !== null && raw.trim() !== "" && Number.isFinite(n) ? roundCoord(n).toFixed(2) : "";
  };
  return [
    p.get("action") ?? "", normalizeMode(p.get("mode")), exact("q"), exact("stopId"),
    lower("route"), lower("direction"), coord("lat"), coord("lng"),
  ].join("|");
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
