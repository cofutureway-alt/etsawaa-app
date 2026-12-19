import { createHash, timingSafeEqual } from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { rateLimit } from "~/lib/rate-limit.server";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";
import { addCairoDays, cairoToday } from "~/lib/cairo-day";

/**
 * Hug staff portal "today's activity" (Private 2, item 29): per staff member, which of
 * their merchants added / published products on a Cairo day. Server-to-server only,
 * same shared secret as /api/portal/store-search. Data: fn_portal_today_activity.
 */
const input = z.strictObject({ day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() }).nullable();

function reply(body: unknown, status = 200, headers?: Record<string, string>) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export function loader() {
  return reply({ error: "METHOD_NOT_ALLOWED" }, 405, { Allow: "POST" });
}

export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST") return loader();
  const expected = process.env.SITE_SYNC_SECRET?.trim();
  if (!expected || expected.length < 32) return reply({ error: "UNAVAILABLE" }, 503);
  const supplied = request.headers.get("x-site-sync-secret") ?? "";
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!timingSafeEqual(digest(supplied), digest(expected))) return reply({ error: "NOT_ALLOWED" }, 403);
  if (!rateLimit("portal:today-activity", 120, 60_000)) return reply({ error: "RATE_LIMITED" }, 429, { "Retry-After": "60" });

  const raw = await request.text().catch(() => "");
  let body: unknown = null;
  if (raw.length > 1024) return reply({ error: "INVALID_INPUT" }, 400);
  if (raw.trim()) { try { body = JSON.parse(raw); } catch { return reply({ error: "INVALID_INPUT" }, 400); } }
  const parsed = input.safeParse(body);
  if (!parsed.success) return reply({ error: "INVALID_INPUT" }, 400);

  const today = cairoToday();
  const day = parsed.data?.day ?? today;
  const valid = !Number.isNaN(Date.parse(`${day}T00:00:00Z`)) && day <= today && day >= addCairoDays(today, -90);
  if (!valid) return reply({ error: "INVALID_INPUT" }, 400);

  const admin = getSupabaseAdminClient();
  if (!admin) return reply({ error: "UNAVAILABLE" }, 503);
  const { data, error } = await admin.rpc("fn_portal_today_activity", { p_day: day }).abortSignal(AbortSignal.timeout(8_000));
  if (error || !data) return reply({ error: "UNAVAILABLE" }, 503);
  return reply(data);
}
