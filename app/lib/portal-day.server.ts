import { createHash, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { addCairoDays, cairoToday } from "~/lib/cairo-day";
import { syncStaffAttribution } from "~/lib/portal-link.server";
import { rateLimit } from "~/lib/rate-limit.server";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";

const input = z.strictObject({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).nullable();

export function portalReply(body: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export const portalPostOnly = () => portalReply({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "POST" });

/**
 * Hug staff portal numbers for one Cairo day (today when none is given, up to 90 days back).
 * Server-to-server only, same shared secret as /api/portal/store-search. `fn` takes p_day and returns JSON.
 */
export async function portalDayNumbers(request: Request, name: string, fn: string) {
  if (request.method !== "POST") return portalPostOnly();
  const expected = process.env.SITE_SYNC_SECRET?.trim();
  if (!expected || expected.length < 32) return portalReply({ error: "UNAVAILABLE" }, 503);
  const supplied = request.headers.get("x-site-sync-secret") ?? "";
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(digest(supplied), digest(expected))) return portalReply({ error: "NOT_ALLOWED" }, 403);
  if (!rateLimit(`portal:${name}`, 120, 60_000)) return portalReply({ error: "RATE_LIMITED" }, 429, { "Retry-After": "60" });

  const raw = await request.text().catch(() => "");
  let body: unknown = null;
  if (raw.length > 1024) return portalReply({ error: "INVALID_INPUT" }, 400);
  if (raw.trim()) { try { body = JSON.parse(raw); } catch { return portalReply({ error: "INVALID_INPUT" }, 400); } }
  const parsed = input.safeParse(body);
  if (!parsed.success) return portalReply({ error: "INVALID_INPUT" }, 400);

  const today = cairoToday();
  const day = parsed.data?.day ?? today;
  const valid = !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && day <= today && day >= addCairoDays(today, -90);
  if (!valid) return portalReply({ error: "INVALID_INPUT" }, 400);

  const admin = getSupabaseAdminClient();
  if (!admin) return portalReply({ error: "UNAVAILABLE" }, 503);
  // keeps "whose store is this" fresh even when nobody opens the stores page; the answer does not wait for it
  void syncStaffAttribution(admin).catch(() => undefined);
  const { data, error } = await admin.rpc(fn, { p_day: day }).abortSignal(AbortSignal.timeout(8_000));
  if (error || !data) return portalReply({ error: "UNAVAILABLE" }, 503);
  return portalReply(data);
}
