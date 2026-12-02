/// Gate for the PRIVATE University review copies of the Edge Functions.
///
/// The review web app is served behind Cloudflare Access, and its Worker
/// forwards Supabase function calls same-origin, adding the header
/// `x-review-proxy-secret`. Every other caller (a direct request to
/// <project>.supabase.co/functions/v1/..., a script, another site) lacks the
/// secret and is refused. CORS is kept as well, but it is not relied on.
///
/// Fails closed: until REVIEW_PROXY_SECRET (32+ characters) is set as a
/// function secret, every request gets 503.

function timingSafeEqual(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let diff = ea.length ^ eb.length;
  const len = Math.max(ea.length, eb.length);
  for (let i = 0; i < len; i++) diff |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return diff === 0;
}

function deny(status: number, error: string): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export function reviewGate(req: Request): Response | null {
  const expected = Deno.env.get("REVIEW_PROXY_SECRET") ?? "";
  if (expected.length < 32) return deny(503, "review_environment_locked");
  const provided = req.headers.get("x-review-proxy-secret") ?? "";
  if (!timingSafeEqual(provided, expected)) return deny(401, "unauthorized");
  return null;
}
