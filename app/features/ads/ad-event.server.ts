import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { BodyTooLargeError, readBodyLimited } from "../../lib/body-limit.server";
import { clientKey, rateLimit } from "../../lib/rate-limit.server";

/** Same-site check that also works behind the proxy, where request.url is http://… but the browser origin is SITE_URL. */
export function sameSiteAdRequest(request: Request): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const allowed = new Set([new URL(request.url).origin]);
  try { if (process.env.SITE_URL) allowed.add(new URL(process.env.SITE_URL).origin); } catch { /* ignore a bad SITE_URL */ }
  const supplied = request.headers.get("origin") || request.headers.get("referer");
  try { return !!supplied && allowed.has(new URL(supplied).origin); } catch { return false; }
}
export function adVisitorHash(salt: string, identity: string): string {
  return createHash("sha256").update(JSON.stringify([salt, identity])).digest("hex");
}
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|facebookexternalhit|^whatsapp\/|telegrambot|preview|curl|wget|python|fetch|monitor|scanner|selenium|puppeteer|playwright/i;
export const AD_EVENT_BODY_LIMIT = 4 * 1024;
export interface AdEventDependencies {
  admin: SupabaseClient | null; client: SupabaseClient | null; salt: string | null;
  limit?: typeof rateLimit; ip?: typeof clientKey;
}

/** All accepted/filtered paths are deliberately indistinguishable. */
export async function recordAdRequest(request: Request, deps: AdEventDependencies): Promise<void> {
  const ua = request.headers.get("user-agent")?.trim() ?? "";
  if (!ua || BOT.test(ua) || !sameSiteAdRequest(request)) return;
  const ip = (deps.ip ?? clientKey)(request);
  if (!ip || !deps.salt || !deps.admin) return;
  const ipHash = adVisitorHash(deps.salt, `ip:${ip}`);
  if (!(deps.limit ?? rateLimit)(`ad-event:${ipHash}`, 60, 60_000)) return;
  let body: { id?: unknown; kind?: unknown; placement?: unknown };
  try {
    body = JSON.parse(await readBodyLimited(request, AD_EVENT_BODY_LIMIT)) as typeof body;
  } catch (error) {
    if (error instanceof BodyTooLargeError) throw error;
    return;
  }
  if (typeof body.id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(body.id)
    || !["view", "click"].includes(String(body.kind)) || typeof body.placement !== "string") return;
  const { data: campaign, error } = await deps.admin.from("ad_campaigns")
    .select("vendor_id, placement, status, started_at, ends_at").eq("id", body.id).maybeSingle();
  if (error) throw error;
  if (!campaign || campaign.placement !== body.placement || campaign.status !== "active"
    || Date.parse(campaign.ends_at) <= Date.now() || Date.parse(campaign.started_at) > Date.now()) return;
  let uid: string | null = null;
  if (deps.client) {
    const { data, error: authError } = await deps.client.auth.getUser();
    if (authError && authError.name !== "AuthSessionMissingError") return;
    uid = data.user?.id ?? null;
  }
  if (uid) {
    const [profile, vendor, member] = await Promise.all([
      deps.admin.from("profiles").select("role").eq("id", uid).maybeSingle(),
      deps.admin.from("vendors").select("owner_id").eq("id", campaign.vendor_id).maybeSingle(),
      deps.admin.from("store_members").select("user_id").eq("vendor_id", campaign.vendor_id).eq("user_id", uid).limit(1),
    ]);
    if (profile.error || vendor.error || member.error) return;
    if (!profile.data || !vendor.data || ["admin", "staff"].includes(profile.data.role)
      || vendor.data.owner_id === uid || member.data?.length) return;
  }
  const visitor = adVisitorHash(deps.salt, uid ? `user:${uid}` : `guest:${ip}`);  // no User-Agent: a caller-chosen value must not mint new identities
  const result = await deps.admin.rpc("fn_record_ad_event", {
    p_campaign: body.id, p_kind: body.kind, p_visitor_hash: visitor, p_placement: body.placement, p_guest: !uid,
  });
  if (result.error) throw result.error;
}
