import { handleCors, jsonCorsHeaders } from "../_shared/cors.ts";
import {
  CACHE_MAX_ENTRIES,
  CACHE_TTL_MS,
  isDefaultStopFeed,
  parseRequest,
  ResponseCache,
  STALE_TTL_MS,
} from "./cache.ts";
import {
  clientIp,
  hasProjectKey,
  projectKeys,
  rateLimit,
  subnetKey,
} from "../_shared/abuse_guard.ts";

type Departure = {
  destination: string;
  line: string;
  minutesUntilDeparture: number;
  mode: string;
  platform: string;
  stopId: string;
};

type StopSearchResult = {
  id: string;
  modes?: number[];
  name: string;
};

function getAllowedWebOrigins(): string[] {
  return (Deno.env.get("ALLOWED_WEB_ORIGINS") ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

function getEnvOrThrow(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is not configured`);
  }
  return value;
}

function toMinutes(iso: string): number {
  const date = new Date(iso);
  const diffMs = date.getTime() - Date.now();
  // May be negative for a departure that already left; callers filter those
  // out rather than showing a sticky "0 min".
  return Math.floor(diffMs / 60000);
}

/// Direction is a *travel direction*, not a terminus. City-bound M1 metros
/// frequently short-run and terminate at Chatswood, and NW-bound services can
/// short-run too — a plain `destination.includes("sydenham")` drops those
/// trains and makes the Sydenham direction look far emptier/later than it
/// really is. Match any terminus that lies in the chosen direction of travel
/// (M1 stations relative to the Macquarie University campus).
const DIRECTION_DESTINATIONS: Record<string, string[]> = {
  tallawong: [
    "tallawong",
    "rouse hill",
    "hills showground",
    "castle hill",
    "cherrybrook",
    "epping",
  ],
  sydenham: [
    "sydenham",
    "chatswood",
    "crows nest",
    "victoria cross",
    "north sydney",
    "barangaroo",
    "martin place",
    "gadigal",
    "central",
    "waterloo",
    "city",
  ],
};

function matchesDirection(destination: string, direction: string): boolean {
  const dest = destination.toLowerCase();
  const accepted = DIRECTION_DESTINATIONS[direction];
  if (accepted) {
    return accepted.some((name) => dest.includes(name));
  }
  // Unknown direction preference: fall back to plain substring matching.
  return dest.includes(direction);
}

function modeToMotType(mode: string): string | null {
  return {
    bus: "5",
    metro: "2",
    train: "1",
  }[mode] ?? null;
}

function applyModeExclusions(
  params: URLSearchParams,
  mode: "none" | "metro" | "bus" | "train",
): void {
  const selectedMotType = modeToMotType(mode);
  if (selectedMotType == null) {
    return;
  }

  params.set("excludedMeans", "checkbox");
  for (const motType of ["1", "2", "4", "5", "7", "9", "11"]) {
    if (motType !== selectedMotType) {
      params.set(`exclMOT_${motType}`, "1");
    }
  }
}

function normalizeMode(
  value: string | null,
): "none" | "metro" | "bus" | "train" {
  if (value === "metro" || value === "bus" || value === "train") {
    return value;
  }
  return "none";
}

function inferMode(departure: Record<string, unknown>): string {
  const motType = String(
    ((departure.transportation as Record<string, unknown> | undefined)
      ?.product as Record<string, unknown> | undefined)?.class ??
      ((departure.transportation as Record<string, unknown> | undefined)
        ?.product as Record<string, unknown> | undefined)?.name ??
      "",
  ).toLowerCase();

  if (motType.includes("metro") || motType === "2") {
    return "metro";
  }
  if (motType.includes("train") || motType === "1") {
    return "train";
  }
  if (motType.includes("bus") || motType === "5") {
    return "bus";
  }
  return "unknown";
}

async function resolveNearestStopId({
  budget,
  apiKey,
  latitude,
  longitude,
}: {
  budget: Budget;
  apiKey: string;
  latitude: number;
  longitude: number;
}): Promise<string | null> {
  const nameSf = `${longitude}:${latitude}:EPSG:4326`;
  const params = new URLSearchParams({
    outputFormat: "rapidJSON",
    coordOutputFormat: "EPSG:4326",
    type_sf: "coord",
    name_sf: nameSf,
    version: "10.2.1.42",
  });
  const endpoint =
    `https://api.transport.nsw.gov.au/v1/tp/stop_finder?${params}`;
  const upstream = await upstreamFetch(endpoint, {
    budget,
    headers: {
      Authorization: `apikey ${apiKey}`,
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!upstream.ok) {
    return null;
  }
  const payload = await upstream.json() as {
    locations?: Array<{
      id?: string;
      disassembledName?: string;
      type?: string;
      parent?: { id?: string };
    }>;
  };
  const firstStop = (payload.locations ?? []).find((location) =>
    (location.type ?? "").toLowerCase().includes("stop") ||
    (location.type ?? "").toLowerCase().includes("platform")
  );
  return firstStop?.id ?? firstStop?.parent?.id ??
    firstStop?.disassembledName ?? null;
}

async function searchStops({
  budget,
  apiKey,
  mode,
  query,
}: {
  budget: Budget;
  apiKey: string;
  mode: "none" | "metro" | "bus" | "train";
  query: string;
}): Promise<StopSearchResult[]> {
  if (query.trim().length < 2) {
    return [];
  }

  const params = new URLSearchParams({
    coordOutputFormat: "EPSG:4326",
    name_sf: query.trim(),
    outputFormat: "rapidJSON",
    type_sf: "any",
    version: "10.2.1.42",
  });
  const endpoint =
    `https://api.transport.nsw.gov.au/v1/tp/stop_finder?${params}`;
  const upstream = await upstreamFetch(endpoint, {
    budget,
    headers: {
      Authorization: `apikey ${apiKey}`,
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!upstream.ok) {
    throw new Error(`TfNSW stop finder returned ${upstream.status}`);
  }

  const payload = await upstream.json() as {
    locations?: Array<{
      disassembledName?: string;
      id?: string;
      name?: string;
      modes?: number[];
      assignedStops?: Array<{ modes?: number[] }>;
      parent?: { id?: string };
      type?: string;
    }>;
  };

  const seenIds = new Set<string>();
  return (payload.locations ?? [])
    .filter((location) => {
      const type = (location.type ?? "").toLowerCase();
      return type.includes("stop") || type.includes("platform");
    })
    .map((location) => {
      const id = location.id ?? location.parent?.id ?? "";
      const name = location.disassembledName ?? location.name ?? id;
      const modes = location.modes ??
        (location.assignedStops ?? []).flatMap((stop) => stop.modes ?? []);
      return { id, modes, name };
    })
    .filter((stop) => stop.id.length > 0 && stop.name.length > 0)
    .filter((stop) => stopMatchesMode(stop, mode))
    .filter((stop) => {
      if (seenIds.has(stop.id)) {
        return false;
      }
      seenIds.add(stop.id);
      return true;
    })
    .slice(0, 8)
    .map(({ id, name }) => ({ id, name }));
}

function stopMatchesMode(
  stop: StopSearchResult,
  mode: "none" | "metro" | "bus" | "train",
): boolean {
  if (mode === "none") {
    return true;
  }

  const requestedMode = Number(modeToMotType(mode));
  if ((stop.modes ?? []).length > 0) {
    return stop.modes!.includes(requestedMode);
  }

  // Older TfNSW records occasionally omit `modes`. Keep a conservative
  // naming fallback for those records instead of discarding valid stops.
  const name = stop.name.toLowerCase();
  if (mode === "metro" || mode === "train") {
    return name.includes("station");
  }

  return (
    name.includes("stand") ||
    name.includes("interchange") ||
    name.includes("bus") ||
    !name.includes("station")
  );
}

const PER_IP_PER_MINUTE = 30;
const PER_NETWORK_PER_MINUTE = 120;
// TfNSW Open Data allows about 5 requests/second (300/minute) per key. The
// two pools together stay below it: 180 + 60 = 240/minute.
const UPSTREAM_PER_MINUTE = 180;
const DEFAULT_FEED_PER_MINUTE = 60;
const MISSES_PER_NETWORK_PER_MINUTE = 20;
const BACKOFF_MS = 30_000;
let backoffUntil = 0;
const responseCache = new ResponseCache(CACHE_MAX_ENTRIES);
const cachedResponse = (key: string, maxAgeMs: number) => responseCache.get(key, maxAgeMs);
const rememberResponse = (key: string, body: string) => responseCache.set(key, body);

function upstreamBackingOff(): boolean {
  return Date.now() < backoffUntil;
}

type Budget = { defaultFeed: boolean; network: string };
class BudgetExceeded extends Error {
  constructor(readonly retryAfterSeconds: number) { super("upstream budget exceeded"); }
}

/// Every call to TfNSW is charged here (not per request): first to the
/// caller's network cache-miss budget, so heavy networks are shed before they
/// reach the shared ceiling, then to that ceiling, which stays below the TfNSW
/// key's quota (see the two pools below).
async function upstreamFetch(
  url: string,
  init: RequestInit & { budget: Budget },
): Promise<Response> {
  const { budget, ...fetchInit } = init;
  // Every call is charged, with no exemptions: the in-memory cache is per
  // function instance, so cold instances miss and an exemption could be
  // used to reach TfNSW unmetered. The default-stop feed draws from its own
  // small pool so it can't be starved by, or starve, other requests.
  const net = await rateLimit(`tfnsw:miss:${budget.network}`, MISSES_PER_NETWORK_PER_MINUTE, 60_000);
  if (!net.allowed) throw new BudgetExceeded(net.retryAfterSeconds);
  const pool = budget.defaultFeed
    ? await rateLimit("tfnsw:upstream:default", DEFAULT_FEED_PER_MINUTE, 60_000)
    : await rateLimit("tfnsw:upstream", UPSTREAM_PER_MINUTE, 60_000);
  if (!pool.allowed) throw new BudgetExceeded(pool.retryAfterSeconds);
  if (upstreamBackingOff()) throw new BudgetExceeded(30);
  const res = await fetch(url, fetchInit);
  if (res.status === 429) backoffUntil = Date.now() + BACKOFF_MS;
  return res;
}



Deno.serve(async (req) => {
  const allowedOrigins = getAllowedWebOrigins();
  const cors = handleCors(req, { allowedOrigins });
  if (cors) {
    return cors;
  }

  // Abuse protection (holds with verify_jwt = false): project key, per-IP
  // and global rate limits that fail closed, then strict input validation.
  const deny = (status: number, error: string, extra: Record<string, string> = {}) =>
    new Response(JSON.stringify({ error }), {
      status,
      headers: { ...jsonCorsHeaders(req, { allowedOrigins }), "Content-Type": "application/json", ...extra },
    });
  if (!hasProjectKey(req, projectKeys())) return deny(401, "unauthorized");
  try {
    // Per address, then per network (/24 or /64). No single global bucket:
    // one anonymous caller must not be able to lock everyone else out.
    const ip = clientIp(req);
    const perIp = await rateLimit(`tfnsw:ip:${ip}`, PER_IP_PER_MINUTE, 60_000);
    if (!perIp.allowed) return deny(429, "rate_limited", { "Retry-After": String(perIp.retryAfterSeconds) });
    const perNet = await rateLimit(`tfnsw:net:${subnetKey(ip)}`, PER_NETWORK_PER_MINUTE, 60_000);
    if (!perNet.allowed) return deny(429, "rate_limited", { "Retry-After": String(perNet.retryAfterSeconds) });
  } catch (err) {
    console.error("tfnsw-proxy rate limit unavailable", err);
    return deny(503, "rate_limit_unavailable");
  }

  // One parse, shared by the cache key and the handler (cache.ts).
  const parsed = parseRequest(new URL(req.url).searchParams, normalizeMode);
  if (!parsed.ok) return deny(400, parsed.error);
  const { req: q, key: cacheKey } = parsed;
  const hit = cachedResponse(cacheKey, CACHE_TTL_MS);
  if (hit !== null) {
    return new Response(hit, {
      headers: { ...jsonCorsHeaders(req, { allowedOrigins }), "Content-Type": "application/json", "X-Cache": "HIT" },
    });
  }
  const budget: Budget = { defaultFeed: isDefaultStopFeed(q), network: subnetKey(clientIp(req)) };
  const serveStaleOr = (status: number, error: string, retryAfter: number) => {
    const stale = cachedResponse(cacheKey, STALE_TTL_MS);
    if (stale !== null) {
      return new Response(stale, {
        headers: { ...jsonCorsHeaders(req, { allowedOrigins }), "Content-Type": "application/json", "X-Cache": "STALE" },
      });
    }
    return deny(status, error, { "Retry-After": String(retryAfter) });
  };
  if (upstreamBackingOff()) return serveStaleOr(503, "upstream_busy", 30);

  const isStopSearch = q.action === "stop-search";

  try {
    const apiKey = getEnvOrThrow("TFNSW_API_KEY");
    if (isStopSearch) {
      const stops = await searchStops({ budget, apiKey, mode: q.mode as ReturnType<typeof normalizeMode>, query: q.query });
      return new Response(rememberResponse(cacheKey, JSON.stringify(stops)), {
        headers: {
          ...jsonCorsHeaders(req, { allowedOrigins }),
          "Content-Type": "application/json",
        },
      });
    }

    const commuteMode = q.mode as ReturnType<typeof normalizeMode>;
    const favoriteDirection = q.direction;
    const favoriteRoute = q.route;
    const preferredStopId = q.stopId;
    const stopIdFromLocation = q.location
      ? await resolveNearestStopId({ budget, apiKey, latitude: q.location.lat, longitude: q.location.lng })
      : null;
    // Default stop: Macquarie University Station (TfNSW id 211310). The old
    // fallback "10101403" returns zero metro departures from departure_mon,
    // so users with no preferred stop (and no usable geolocation — the common
    // web case) always saw an empty feed.
    const stopId = preferredStopId.length > 0
      ? preferredStopId
      : stopIdFromLocation ?? Deno.env.get("TFNSW_STOP_ID") ?? "211310";
    const params = new URLSearchParams({
      coordOutputFormat: "EPSG:4326",
      departureMonitorMacro: "true",
      outputFormat: "rapidJSON",
      type_dm: "stop",
      name_dm: stopId,
      mode: "direct",
      depArrMacro: "dep",
      TfNSWDM: "true",
      version: "10.2.1.42",
    });
    applyModeExclusions(params, commuteMode);
    const endpoint =
      `https://api.transport.nsw.gov.au/v1/tp/departure_mon?${params}`;

    const upstream = await upstreamFetch(endpoint, {
    budget,
      headers: {
        Authorization: `apikey ${apiKey}`,
      },
      signal: AbortSignal.timeout(10000),
    });
    if (!upstream.ok) {
      return new Response(JSON.stringify([]), {
        headers: {
          ...jsonCorsHeaders(req, { allowedOrigins }),
          "Content-Type": "application/json",
        },
      });
    }

    const payload = await upstream.json() as {
      departures?: Array<Record<string, unknown>>;
      stopEvents?: Array<Record<string, unknown>>;
    };

    const rawDepartures = payload.stopEvents ?? payload.departures ?? [];
    const departuresForMode: Departure[] = rawDepartures
      .map((item) => {
        const itemObj = item as {
          departureTimeBaseTimetable?: string;
          departureTimeEstimated?: string;
          departureTimePlanned?: string;
          location?: {
            name?: string;
            properties?: {
              platform?: string;
              platformName?: string;
              plannedPlatformName?: string;
            };
          };
          platform?: {
            name?: string;
            direction?: {
              name?: string;
              line?: {
                transportation?: {
                  number?: string;
                };
              };
            };
            stop?: {
              parent?: {
                departures?: string;
              };
            };
          };
          stop?: {
            parent?: {
              departures?: string;
            };
          };
          when?: string;
          transportation?: {
            destination?: {
              name?: string;
            };
            disassembledName?: string;
            product?: {
              class?: string;
              name?: string;
              number?: string;
            };
            number?: string;
          };
        };
        const when = itemObj.when ??
          itemObj.departureTimeEstimated ??
          itemObj.departureTimePlanned ??
          itemObj.departureTimeBaseTimetable ??
          itemObj.stop?.parent?.departures ??
          itemObj.platform?.stop?.parent?.departures;
        const line =
          itemObj.platform?.direction?.line?.transportation?.number ??
            itemObj.transportation?.product?.number ??
            itemObj.transportation?.number ??
            itemObj.transportation?.disassembledName ??
            "";
        const destination = itemObj.transportation?.destination?.name ??
          itemObj.platform?.direction?.name ?? "";
        const mode = inferMode(item as Record<string, unknown>);
        return {
          destination,
          line,
          mode,
          minutesUntilDeparture: when == null ? 0 : toMinutes(when),
          platform: itemObj.location?.properties?.platformName ??
            itemObj.location?.properties?.plannedPlatformName ??
            itemObj.location?.properties?.platform ??
            itemObj.location?.name ??
            itemObj.platform?.name ??
            "",
          stopId,
        };
      })
      .filter((item) => item.destination.length > 0)
      // Drop services that already departed instead of clamping them to a
      // sticky "0 min" that lingers until the next poll.
      .filter((item) => item.minutesUntilDeparture >= 0)
      .filter((item) =>
        commuteMode === "none" || item.mode === commuteMode ||
        item.mode === "unknown"
      )
      .sort((a, b) => a.minutesUntilDeparture - b.minutesUntilDeparture);

    const departuresMatchingRoute = favoriteRoute.length === 0
      ? departuresForMode
      : departuresForMode.filter((item) =>
        item.destination.toLowerCase().includes(favoriteRoute) ||
        item.line.toLowerCase().includes(favoriteRoute)
      );
    const routeFilteredDepartures = departuresMatchingRoute.length > 0
      ? departuresMatchingRoute
      : departuresForMode;
    // Unlike route (where several lines can legitimately serve the same
    // direction, so falling back to "all departures for this mode" is a
    // reasonable degrade), direction has exactly two mutually-exclusive
    // values. Falling back to the unfiltered list here would silently show
    // a departure heading the *opposite* way from what the user configured,
    // labelled as if it matched — so when a direction preference is set and
    // nothing matches it, we return no departures rather than a misleading
    // one.
    const departures = (
      favoriteDirection.length === 0
        ? routeFilteredDepartures
        : routeFilteredDepartures.filter((item) =>
          matchesDirection(item.destination, favoriteDirection)
        )
    ).slice(0, 3);

    return new Response(rememberResponse(cacheKey, JSON.stringify(departures)), {
      headers: {
        ...jsonCorsHeaders(req, { allowedOrigins }),
        "Content-Type": "application/json",
      },
    });
  } catch (error) {
    if (error instanceof BudgetExceeded) return serveStaleOr(429, "busy", error.retryAfterSeconds);
    if (error instanceof Error && /ratelimit|rate limit|SUPABASE/i.test(error.message)) {
      console.error("tfnsw-proxy rate limit unavailable", error);
      return deny(503, "rate_limit_unavailable");
    }
    return new Response(
      JSON.stringify(isStopSearch ? { error: "stop_search_unavailable" } : []),
      {
        headers: {
          ...jsonCorsHeaders(req, { allowedOrigins }),
          "Content-Type": "application/json",
        },
        status: isStopSearch ? 502 : 200,
      },
    );
  }
});
