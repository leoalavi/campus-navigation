/// Edge Function: maps-places
/// Google Places Autocomplete proxy for the Flutter search fallback.
/// Returns place suggestions when campus building search yields no strong matches.
///
/// 2 Dec 2026: moved from the retired legacy Places Autocomplete endpoint
/// (maps/api/place/autocomplete, unavailable to new projects and returning no
/// results) to Places API (New) `places:autocomplete`. The response shape the
/// app reads ({ suggestions: [{ placeId, description }] }) is unchanged. The
/// response cache is optional: if `edge_response_cache` is missing or fails,
/// requests are served without caching instead of failing.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { handleCors, jsonCorsHeaders } from "../_shared/cors.ts";
import { serviceKey } from "../_shared/service_key.ts";

const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX_REQUESTS = 30;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

type CachePayload = {
  suggestions: Array<{
    placeId: string;
    description: string;
  }>;
};

function requireEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) {
    throw new Error(`${name} is not configured`);
  }
  return value;
}

function getAdminClient() {
  return createClient(
    requireEnv("SUPABASE_URL"),
    serviceKey(),
  );
}

// Rate-limit identity. The first X-Forwarded-For entry and X-Real-IP can be
// set by the client, so they must not decide the bucket. cf-connecting-ip is
// written by the Cloudflare edge in front of Supabase; failing that, use the
// last X-Forwarded-For hop (the one the nearest proxy appended). Same rule as
// maps-routes.
function getClientIp(req: Request): string {
  const edgeIp = req.headers.get("cf-connecting-ip")?.trim();
  if (edgeIp) return edgeIp;

  const hops = (req.headers.get("x-forwarded-for") ?? "")
    .split(",")
    .map((hop) => hop.trim())
    .filter((hop) => hop.length > 0);
  return hops.at(-1) ?? "unknown";
}

function getAllowedWebOrigins(): string[] {
  return (Deno.env.get("ALLOWED_WEB_ORIGINS") ?? "")
    .split(",")
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

async function enforceRateLimit(identity: string) {
  const supabase = getAdminClient();
  const key = `maps-places:${identity}`;
  const nowMs = Date.now();

  const { data: existing, error: selectError } = await supabase
    .from("rate_limits")
    .select("key,count,reset_time_ms,created_at")
    .eq("key", key)
    .maybeSingle();

  if (selectError) {
    throw selectError;
  }

  const resetTimeMs = Number(existing?.reset_time_ms ?? 0);
  const activeWindow = existing && resetTimeMs > nowMs;
  const currentCount = Number(existing?.count ?? 0);

  if (activeWindow && currentCount >= RATE_LIMIT_MAX_REQUESTS) {
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil((resetTimeMs - nowMs) / 1000)),
    };
  }

  const timestamp = new Date(nowMs).toISOString();
  const { error: upsertError } = await supabase.from("rate_limits").upsert(
    {
      key,
      count: activeWindow ? currentCount + 1 : 1,
      reset_time_ms: activeWindow ? resetTimeMs : nowMs + RATE_LIMIT_WINDOW_MS,
      created_at: existing?.created_at ?? timestamp,
      updated_at: timestamp,
    },
    { onConflict: "key" },
  );

  if (upsertError) {
    throw upsertError;
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

function normalizeCacheKey(
  query: string,
  latitude: number | null,
  longitude: number | null,
): string {
  const lat = Number.isFinite(latitude) ? latitude!.toFixed(3) : "none";
  const lng = Number.isFinite(longitude) ? longitude!.toFixed(3) : "none";
  return `maps-places:${query.trim().toLowerCase()}:${lat}:${lng}`;
}

async function getCachedResponse(
  cacheKey: string,
): Promise<CachePayload | null> {
  const supabase = getAdminClient();
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("edge_response_cache")
    .select("payload,expires_at")
    .eq("key", cacheKey)
    .gt("expires_at", now)
    .maybeSingle();

  if (error) {
    // Cache unavailable (e.g. table not created): serve uncached.
    console.warn("maps-places cache read skipped:", error.message);
    return null;
  }

  return (data?.payload as CachePayload | null) ?? null;
}

async function cacheResponse(cacheKey: string, payload: CachePayload) {
  const supabase = getAdminClient();
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + CACHE_TTL_MS).toISOString();
  const { error } = await supabase.from("edge_response_cache").upsert(
    {
      key: cacheKey,
      payload,
      expires_at: expiresAt,
      created_at: now,
      updated_at: now,
    },
    { onConflict: "key" },
  );

  if (error) {
    console.warn("maps-places cache write skipped:", error.message);
  }
}

Deno.serve(async (req) => {
  const allowedOrigins = getAllowedWebOrigins();
  const cors = handleCors(req, { allowedOrigins });
  if (cors) return cors;

  try {
    const apiKey = Deno.env.get("GOOGLE_ROUTES_API_KEY");
    if (!apiKey) {
      return new Response(
        JSON.stringify(
          { error: "Google Places API key is not configured" },
        ),
        {
          status: 503,
          headers: {
            ...jsonCorsHeaders(req, { allowedOrigins }),
            "Content-Type": "application/json",
          },
        },
      );
    }

    const rateLimit = await enforceRateLimit(`ip:${getClientIp(req)}`);
    if (!rateLimit.allowed) {
      return new Response(
        JSON.stringify({
          error: "Rate limit exceeded",
          retryAfterSeconds: rateLimit.retryAfterSeconds,
        }),
        {
          status: 429,
          headers: {
            ...jsonCorsHeaders(req, { allowedOrigins }),
            "Content-Type": "application/json",
            "Retry-After": String(rateLimit.retryAfterSeconds),
          },
        },
      );
    }

    const body = await req.json();
    const query = typeof body.query === "string" ? body.query.trim() : "";

    if (query.length < 2) {
      return new Response(JSON.stringify({ suggestions: [] }), {
        headers: {
          ...jsonCorsHeaders(req, { allowedOrigins }),
          "Content-Type": "application/json",
        },
      });
    }

    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const cacheKey = normalizeCacheKey(
      query,
      Number.isFinite(latitude) ? latitude : null,
      Number.isFinite(longitude) ? longitude : null,
    );

    const cached = await getCachedResponse(cacheKey);
    if (cached != null) {
      return new Response(JSON.stringify(cached), {
        headers: {
          ...jsonCorsHeaders(req, { allowedOrigins }),
          "Content-Type": "application/json",
          "Cache-Control": "private, max-age=300",
          "X-Cache": "HIT",
        },
      });
    }

    const requestBody: Record<string, unknown> = {
      input: query,
      includedRegionCodes: ["au"],
      languageCode: "en-AU",
    };
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      requestBody.locationBias = {
        circle: { center: { latitude, longitude }, radius: 5000 },
      };
    }

    const upstream = await fetch(
      "https://places.googleapis.com/v1/places:autocomplete",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask":
            "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text",
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(10_000),
      },
    );

    if (!upstream.ok) {
      return new Response(JSON.stringify({ suggestions: [] }), {
        headers: {
          ...jsonCorsHeaders(req, { allowedOrigins }),
          "Content-Type": "application/json",
        },
      });
    }

    const data = (await upstream.json()) as {
      suggestions?: Array<{
        placePrediction?: { placeId?: string; text?: { text?: string } };
      }>;
    };

    const payload: CachePayload = {
      suggestions: (data.suggestions ?? [])
        .map((s) => s.placePrediction)
        .filter((p) => p?.placeId && p?.text?.text)
        .map((p) => ({
          placeId: p!.placeId!,
          description: p!.text!.text!,
        })),
    };

    await cacheResponse(cacheKey, payload);

    return new Response(JSON.stringify(payload), {
      headers: {
        ...jsonCorsHeaders(req, { allowedOrigins }),
        "Content-Type": "application/json",
        "Cache-Control": "private, max-age=300",
        "X-Cache": "MISS",
      },
    });
  } catch (err) {
    console.error("maps-places failed", err);
    return new Response(JSON.stringify({ suggestions: [] }), {
      headers: {
        ...jsonCorsHeaders(req, { allowedOrigins }),
        "Content-Type": "application/json",
      },
    });
  }
});
