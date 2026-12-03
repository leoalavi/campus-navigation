import { handleCors, jsonCorsHeaders } from "../_shared/cors.ts";
import {
  ALLOWED_PARAMS,
  CACHE_MAX_ENTRIES,
  CACHE_TTL_MS,
  cacheKeyFor,
  roundCoord,
  ResponseCache,
  STALE_TTL_MS,
} from "./cache.ts";
import {
  clientIp,
  hasProjectKey,
  isValidLatLng,
  isValidShortText,
  isValidStopId,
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
  apiKey,
  latitude,
  longitude,
}: {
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
  apiKey,
  mode,
  query,
}: {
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
// TfNSW Open Data allows about 5 requests/second per key; stay below it.
const UPSTREAM_PER_MINUTE = 240;
const BACKOFF_MS = 30_000;
let backoffUntil = 0;
const responseCache = new ResponseCache(CACHE_MAX_ENTRIES);
const cachedResponse = (key: string, maxAgeMs: number) => responseCache.get(key, maxAgeMs);
const rememberResponse = (key: string, body: string) => responseCache.set(key, body);
const normalisedCacheKey = (p: URLSearchParams) => cacheKeyFor(p, normalizeMode);

function upstreamBackingOff(): boolean {
  return Date.now() < backoffUntil;
}

async function upstreamFetch(url: string, init: RequestInit): Promise<Response> {
  if (upstreamBackingOff()) throw new Error("upstream backing off");
  const res = await fetch(url, init);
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

  // Only recognised parameters are accepted; the cache key is built from
  // their validated, normalised values, so extra or reordered parameters
  // can't bypass or flush the cache.
  const reqUrl = new URL(req.url);
  const unknown = [...reqUrl.searchParams.keys()].filter((k) => !ALLOWED_PARAMS.has(k));
  if (unknown.length > 0) return deny(400, "unknown_parameter");
  const rawAction = reqUrl.searchParams.get("action") ?? "";
  if (rawAction !== "" && rawAction !== "stop-search") return deny(400, "invalid_action");
  const cacheKey = normalisedCacheKey(reqUrl.searchParams);
  const hit = cachedResponse(cacheKey, CACHE_TTL_MS);
  if (hit !== null) {
    return new Response(hit, {
      headers: { ...jsonCorsHeaders(req, { allowedOrigins }), "Content-Type": "application/json", "X-Cache": "HIT" },
    });
  }
  // No self-imposed global bucket (anonymous callers could drain it for
  // everyone). The shared TfNSW key is protected by the per-address and
  // per-network limits, the cache, and a circuit breaker that backs off
  // when TfNSW itself answers 429, serving recent cached results meanwhile.
  // Proactive ceiling on upstream calls, below the TfNSW key's quota. Only
  // cache misses reach this point, and the default-stop feed (the common
  // request, cached 30 s) is exempt, so callers can't drain it for everyone.
  // Exempt only the bare default-stop feed: its key varies by mode alone (a
  // small fixed set), so it can't be used to mint unlimited cache misses.
  const sp = reqUrl.searchParams;
  const isDefaultStop = rawAction === "" &&
    ["stopId", "lat", "lng", "route", "direction", "q"].every((k) => !(sp.get(k) ?? "").trim());
  if (!isDefaultStop) {
    try {
      const upstream = await rateLimit("tfnsw:upstream", UPSTREAM_PER_MINUTE, 60_000);
      if (!upstream.allowed) {
        const stale = cachedResponse(cacheKey, STALE_TTL_MS);
        if (stale !== null) {
          return new Response(stale, {
            headers: { ...jsonCorsHeaders(req, { allowedOrigins }), "Content-Type": "application/json", "X-Cache": "STALE" },
          });
        }
        return deny(429, "busy", { "Retry-After": String(upstream.retryAfterSeconds) });
      }
    } catch (err) {
      console.error("tfnsw-proxy rate limit unavailable", err);
      return deny(503, "rate_limit_unavailable");
    }
  }
  if (upstreamBackingOff()) {
    const stale = cachedResponse(cacheKey, STALE_TTL_MS);
    if (stale !== null) {
      return new Response(stale, {
        headers: { ...jsonCorsHeaders(req, { allowedOrigins }), "Content-Type": "application/json", "X-Cache": "STALE" },
      });
    }
    return deny(503, "upstream_busy", { "Retry-After": "30" });
  }

  const isStopSearch = rawAction === "stop-search";

  try {
    const apiKey = getEnvOrThrow("TFNSW_API_KEY");
    const url = new URL(req.url);
    if (isStopSearch) {
      const query = (url.searchParams.get("q") ?? "").trim();
      if (!isValidShortText(query)) return deny(400, "invalid_query");
      const stops = await searchStops({
        apiKey,
        mode: normalizeMode(url.searchParams.get("mode")),
        query,
      });
      return new Response(rememberResponse(cacheKey, JSON.stringify(stops)), {
        headers: {
          ...jsonCorsHeaders(req, { allowedOrigins }),
          "Content-Type": "application/json",
        },
      });
    }

    const commuteMode = normalizeMode(url.searchParams.get("mode"));
    const favoriteDirection = (url.searchParams.get("direction") ?? "").trim()
      .toLowerCase();
    const favoriteRoute = (url.searchParams.get("route") ?? "").trim()
      .toLowerCase();
    const preferredStopId = (url.searchParams.get("stopId") ?? "").trim();
    if (preferredStopId && !isValidStopId(preferredStopId)) return deny(400, "invalid_stop");
    if (!isValidShortText(favoriteRoute, 40) || !isValidShortText(favoriteDirection, 40)) {
      return deny(400, "invalid_filter");
    }
    // Only use coordinates when both are supplied and valid (Number(null) is 0,
    // which used to send lookups for 0,0).
    const latRaw = url.searchParams.get("lat");
    const lngRaw = url.searchParams.get("lng");
    // Rounded exactly as in the cache key (cache.ts), so a cached answer is
    // always the answer this request would have produced.
    const latitude = roundCoord(Number(latRaw));
    const longitude = roundCoord(Number(lngRaw));
    const hasLocation = latRaw !== null && lngRaw !== null && latRaw !== "" && lngRaw !== "";
    if (hasLocation && !isValidLatLng(latitude, longitude)) return deny(400, "invalid_location");

    const stopIdFromLocation = hasLocation
      ? await resolveNearestStopId({ apiKey, latitude, longitude })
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
  } catch (_error) {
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
