/// Abuse protection for public Edge Functions that run with verify_jwt = false
/// (Campus Navigation has no accounts, so its callers can't send a user JWT).
///
/// Three layers, added 3 Dec 2026 before tfnsw-proxy drops gateway JWT checks:
///   1. hasProjectKey: the request must carry one of this project's own
///      publishable or anon keys (apikey header or Bearer). These keys are
///      public, so this only blocks drive-by and cross-project traffic.
///   2. rateLimit: per-IP and global counters through the atomic, server-only
///      ratelimit_increment() RPC. If the counter store is unavailable the
///      caller must refuse (fail closed); it never lets traffic through
///      unmetered.
///   3. Input validation helpers for the parameters these functions accept.
/// CORS is kept, but it isn't relied on: non-browser clients ignore it.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { serviceKey } from "./service_key.ts";

type Env = { get(name: string): string | undefined };

/// Rate-limit identity. cf-connecting-ip is set by the Cloudflare edge in front
/// of Supabase; failing that, the last X-Forwarded-For hop (the one the nearest
/// proxy appended). Client-supplied first hops are never trusted.
/// The value must be a well-formed IP address; anything else (junk meant to
/// mint fresh buckets) collapses into one shared, strictly limited bucket.
export function clientIp(req: Request): string {
  const edge = req.headers.get("cf-connecting-ip")?.trim();
  const hops = (req.headers.get("x-forwarded-for") ?? "")
    .split(",").map((h) => h.trim()).filter((h) => h.length > 0);
  const candidate = edge || hops.at(-1) || "";
  return isIp(candidate) ? candidate.toLowerCase() : "invalid";
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
export function isIp(v: string): boolean {
  if (v.length === 0 || v.length > 45) return false;
  if (IPV4.test(v)) return true;
  // IPv6: hex groups and colons (optionally an embedded IPv4 tail), one "::".
  if (!/^[0-9a-fA-F:.]+$/.test(v) || !v.includes(":")) return false;
  if ((v.match(/::/g) ?? []).length > 1) return false;
  const groups = v.split(":");
  return groups.length >= 3 && groups.length <= 8 &&
    groups.every((g) => g === "" || /^[0-9a-fA-F]{1,4}$/.test(g) || IPV4.test(g));
}

/// Network bucket: IPv4 /24 or IPv6 /64, so one network can't spread load
/// across many addresses to dodge the per-IP limit.
export function subnetKey(ip: string): string {
  if (IPV4.test(ip)) return ip.split(".").slice(0, 3).join(".") + ".0/24";
  if (ip.includes(":")) {
    const [head, tail = ""] = ip.split("::");
    const h = head ? head.split(":") : [];
    const t = tail ? tail.split(":") : [];
    const full = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill("0"), ...t];
    return full.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":") + "::/64";
  }
  return ip; // "invalid" stays one shared bucket
}

/// This project's public client keys: the new publishable keys (injected as
/// SUPABASE_PUBLISHABLE_KEYS, a JSON object) plus the legacy anon key while it
/// is still enabled.
export function projectKeys(env: Env = Deno.env): string[] {
  const keys: string[] = [];
  const raw = env.get("SUPABASE_PUBLISHABLE_KEYS");
  if (raw) {
    try {
      for (const v of Object.values(JSON.parse(raw) as Record<string, unknown>)) {
        if (typeof v === "string" && v.length > 0) keys.push(v);
      }
    } catch { /* ignore malformed value */ }
  }
  const anon = env.get("SUPABASE_ANON_KEY");
  if (anon) keys.push(anon);
  return keys;
}

export function hasProjectKey(req: Request, keys: readonly string[]): boolean {
  if (keys.length === 0) return false; // fail closed if nothing is configured
  const apikey = req.headers.get("apikey")?.trim();
  const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim();
  return [apikey, bearer].some((v) => !!v && keys.includes(v));
}

export type RpcFn = (
  name: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message?: string } | null }>;

function defaultRpc(): RpcFn {
  const url = Deno.env.get("SUPABASE_URL");
  if (!url) throw new Error("SUPABASE_URL is not configured");
  const admin = createClient(url, serviceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return (name, args) => admin.rpc(name, args);
}

/// Increments `key` in a fixed window and reports whether the request is
/// within `max`. Throws if the counter can't be read; callers return 503.
export async function rateLimit(
  key: string,
  max: number,
  windowMs: number,
  rpc: RpcFn = defaultRpc(),
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const { data, error } = await rpc("ratelimit_increment", {
    rl_key: key,
    rl_window_ms: windowMs,
  });
  if (error) throw new Error(error.message ?? "ratelimit_increment failed");
  const row = (Array.isArray(data) ? data[0] : data) as
    | { count?: unknown; reset_time_ms?: unknown }
    | null;
  const count = Number(row?.count);
  const reset = Number(row?.reset_time_ms);
  if (!Number.isFinite(count) || !Number.isFinite(reset)) {
    throw new Error("ratelimit_increment returned invalid data");
  }
  return {
    allowed: count <= max,
    retryAfterSeconds: Math.max(1, Math.ceil((reset - Date.now()) / 1000)),
  };
}

// ── Input validation ────────────────────────────────────────────────────────
export const isValidStopId = (v: string) => /^[0-9A-Za-z:_-]{1,24}$/.test(v);
export const isValidLatLng = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) &&
  lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
export const isValidShortText = (v: string, max = 64) =>
  v.length <= max && !/[\u0000-\u001f]/.test(v);
