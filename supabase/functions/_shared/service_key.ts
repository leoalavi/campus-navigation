/// Server-side Supabase key for Edge Functions.
///
/// Prefers Supabase's new secret API key, which the platform injects as
/// SUPABASE_SECRET_KEYS (a JSON object such as {"default": "sb_secret_..."}).
/// It falls back to the legacy JWT SUPABASE_SERVICE_ROLE_KEY only while the
/// project still has legacy keys enabled. This lets the legacy keys be
/// disabled without breaking these functions (3 Dec 2026).
export function serviceKey(): string {
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (raw) {
    try {
      const keys = JSON.parse(raw) as Record<string, string>;
      const key = keys["default"] ?? Object.values(keys)[0];
      if (typeof key === "string" && key.length > 0) return key;
    } catch {
      // fall through to the legacy key
    }
  }
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!legacy) throw new Error("No Supabase server key configured");
  return legacy;
}
