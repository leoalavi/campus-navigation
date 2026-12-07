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

/// Rate-limit identity (see clientIp).
/// The value must be a well-formed IP address; anything else (junk meant to
/// mint fresh buckets) collapses into one shared, strictly limited bucket.
/// IPv4-mapped/compatible IPv6 forms are normalised to plain IPv4 first.
export function clientIp(req: Request): string {
  // Only cf-connecting-ip is trusted: Supabase's function endpoints sit behind
  // Cloudflare, which sets this header itself and overwrites any client value.
  // X-Forwarded-For is NOT used: its hops pass through Supabase's own proxies,
  // so neither end of it is a reliable client identity. Without the header,
  // every such request shares one strictly limited bucket.
  return normaliseIp(req.headers.get("cf-connecting-ip")?.trim() ?? "") ?? "invalid";
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

/// Parses an IPv6 address into exactly 8 16-bit groups, or null.
function ipv6Groups(v: string): number[] | null {
  if (!/^[0-9a-fA-F:.]+$/.test(v) || !v.includes(":")) return null;
  const parts = v.split("::");
  if (parts.length > 2) return null;
  const expand = (seg: string): number[] | null => {
    if (seg === "") return [];
    const out: number[] = [];
    const items = seg.split(":");
    for (let i = 0; i < items.length; i++) {
      const g = items[i];
      if (i === items.length - 1 && IPV4.test(g)) {
        const [a, b, c, d] = g.split(".").map(Number);
        out.push((a << 8) | b, (c << 8) | d);
      } else if (/^[0-9a-fA-F]{1,4}$/.test(g)) {
        out.push(parseInt(g, 16));
      } else return null;
    }
    return out;
  };
  const head = expand(parts[0]);
  const tail = parts.length === 2 ? expand(parts[1]) : [];
  if (!head || !tail) return null;
  if (parts.length === 1) return head.length === 8 ? head : null;
  const fill = 8 - head.length - tail.length;
  return fill >= 1 ? [...head, ...Array(fill).fill(0), ...tail] : null;
}

/// Canonical form: plain IPv4 (including from ::ffff:a.b.c.d and ::a.b.c.d),
/// or fully expanded lower-case IPv6; null when not a valid address.
export function normaliseIp(v: string): string | null {
  if (v.length === 0 || v.length > 45) return null;
  if (IPV4.test(v)) return v;
  const g = ipv6Groups(v);
  if (!g) return null;
  const isMapped = g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff;
  const isCompat = g.slice(0, 6).every((x) => x === 0) && (g[6] !== 0 || g[7] > 1);
  if (isMapped || isCompat) {
    return [g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join(".");
  }
  return g.map((x) => x.toString(16)).join(":");
}

export function isIp(v: string): boolean {
  return normaliseIp(v) !== null;
}

/// Network bucket: IPv4 /24 or IPv6 /64, so one network can't spread load
/// across many addresses to dodge the per-IP limit. Loopback, unspecified,
/// link-local and other special addresses each get their own exact bucket
/// rather than being grouped by leading zero groups.
export function subnetKey(ip: string): string {
  if (IPV4.test(ip)) return ip.split(".").slice(0, 3).join(".") + ".0/24";
  const g = ipv6Groups(ip);
  if (!g) return ip; // "invalid" stays one shared bucket
  const special = g.slice(0, 7).every((x) => x === 0) || // :: and ::1
    (g[0] & 0xffc0) === 0xfe80 || // link-local
    (g[0] & 0xff00) === 0xff00; // multicast
  if (special) return `special:${g.map((x) => x.toString(16)).join(":")}`;
  return g.slice(0, 4).map((x) => x.toString(16)).join(":") + "::/64";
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
  // The anon key injected here is not always the one the apps were built with,
  // so those are listed explicitly (public values, comma-separated).
  for (const k of (env.get("PUBLIC_CLIENT_KEYS") ?? "").split(",")) {
    if (k.trim()) keys.push(k.trim());
  }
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

export type GuardDenial = { status: number; error: string; retryAfterSeconds?: number };

/// The standard checks for a public function: project key, then per-address and
/// per-network limits. Returns null when the request may go ahead. Fails closed.
export async function guardPublicRequest(
  req: Request,
  opts: { name: string; perIp: number; perNetwork: number; keys?: readonly string[]; rpc?: RpcFn },
): Promise<GuardDenial | null> {
  if (!hasProjectKey(req, opts.keys ?? projectKeys())) return { status: 401, error: "unauthorized" };
  try {
    const rpc = opts.rpc ?? defaultRpc();
    const ip = clientIp(req);
    for (
      const [key, max] of [
        [`${opts.name}:ip:${ip}`, opts.perIp],
        [`${opts.name}:net:${subnetKey(ip)}`, opts.perNetwork],
      ] as const
    ) {
      const r = await rateLimit(key, max, 60_000, rpc);
      if (!r.allowed) {
        return { status: 429, error: "rate_limited", retryAfterSeconds: r.retryAfterSeconds };
      }
    }
    return null;
  } catch (err) {
    console.error(`${opts.name} rate limiter unavailable`, err);
    return { status: 503, error: "unavailable" };
  }
}

/// Daily ceiling for paid upstream calls, from an env var or a default. Zero
/// or an invalid value means none are allowed.
export function dailyCap(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === "") return fallback;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

// ── Input validation ────────────────────────────────────────────────────────
export const isValidStopId = (v: string) => /^[0-9A-Za-z:_-]{1,24}$/.test(v);
export const isValidLatLng = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) &&
  lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
export const isValidShortText = (v: string, max = 64) =>
  v.length <= max && !hasControlChar(v);

/// True if the string contains a control character (U+0000 to U+001F).
function hasControlChar(v: string): boolean {
  for (let i = 0; i < v.length; i++) if (v.charCodeAt(i) < 0x20) return true;
  return false;
}
