import { createHash, timingSafeEqual } from "node:crypto";
import type { ActionFunctionArgs } from "react-router";
import { z } from "zod";
import { getSupabaseEnv } from "~/lib/env.server";
import { publicMediaUrl } from "~/lib/media.shared";
import { normalizeEgyptianPhone } from "~/lib/phone";
import { rateLimit } from "~/lib/rate-limit.server";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";

const input = z.union([
  z.strictObject({ query: z.string().trim().min(2).max(100) }),
  z.strictObject({ vendor_id: z.uuid() }),
  z.strictObject({ slug: z.string().trim().min(1).max(255) }),
]);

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
  if (!timingSafeEqual(digest(supplied), digest(expected))) {
    return reply({ error: "NOT_ALLOWED" }, 403);
  }
  if (!rateLimit("portal:store-search", 300, 60_000)) {
    return reply({ error: "RATE_LIMITED" }, 429, { "Retry-After": "60" });
  }

  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return reply({ error: "INVALID_INPUT" }, 400);
  const args = parsed.data;
  const query = "query" in args ? args.query : null;
  const phone = query ? normalizeEgyptianPhone(query) : null;
  const admin = getSupabaseAdminClient();
  const env = getSupabaseEnv();
  if (!admin || !env) return reply({ error: "UNAVAILABLE" }, 503);

  const { data, error } = await admin.rpc("fn_portal_store_search", {
    p_query: query,
    p_phone: phone?.ok ? phone.e164 : null,
    p_vendor_id: "vendor_id" in args ? args.vendor_id : null,
    p_slug: "slug" in args ? args.slug : null,
  }).abortSignal(AbortSignal.timeout(5_000));
  if (error || !data) return reply({ error: "UNAVAILABLE" }, 503);

  return reply({ stores: data.map((store: {
    id: string; slug: string; name_ar: string; name_en: string;
    logo_path: string | null; phone_last_four: string | null; status: string; accepted: boolean;
  }) => ({
    id: store.id,
    slug: store.slug,
    name_ar: store.name_ar,
    name_en: store.name_en,
    logo_url: store.logo_path ? publicMediaUrl(env.url, store.logo_path) : null,
    phone: store.phone_last_four ? `•••• ${store.phone_last_four}` : null,
    status: store.status,
    // registration and ID card accepted: Hug allows "joined" only then
    accepted: store.accepted,
  })) });
}
