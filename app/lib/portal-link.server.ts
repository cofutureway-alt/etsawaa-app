import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";

/**
 * Bridge to the employee portal (a separate Supabase project). The portal keeps which
 * employee brought each store; this server calls two portal functions protected by a
 * shared secret that never reaches a browser:
 *  - site_link_redeem: an employee confirms, while signed in here, that this site account is theirs
 *  - site_merchant_lookup: which merchant there is each store here, and the employee who follows it
 *  - site_store_states: which stores are accepted here, so Hug allows marking their merchants as joined
 * Settings (server .env): PORTAL_SUPABASE_URL, PORTAL_SUPABASE_KEY (the portal's public key),
 * SITE_SYNC_SECRET. Without them the feature is quietly off.
 */
interface PortalEnv { url: string; key: string; secret: string }

export function getPortalEnv(): PortalEnv | null {
  const url = process.env.PORTAL_SUPABASE_URL?.trim().replace(/\/+$/, "");
  const key = process.env.PORTAL_SUPABASE_KEY?.trim();
  const secret = process.env.SITE_SYNC_SECRET?.trim();
  if (!url || !key || !secret || secret.length < 32) return null;
  try {
    if (new URL(url).protocol !== "https:") return null;
  } catch {
    return null;
  }
  return { url, key, secret };
}

async function portalRpc<T>(env: PortalEnv, name: string, args: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${env.url}/rest/v1/rpc/${name}`, {
    method: "POST",
    headers: { apikey: env.key, Authorization: `Bearer ${env.key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_secret: env.secret, ...args }),
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`portal_${name}_${res.status}`);
  return (await res.json()) as T;
}

export const LINK_CODE = /^[a-f0-9]{48}$/;

export type RedeemResult =
  | { ok: true; employeeName: string }
  | { ok: false; reason: "not_configured" | "bad_code" | "expired" | "taken" | "failed" };

/** Link the signed-in site account to the portal employee who issued `code`. */
export async function redeemPortalLink(
  admin: SupabaseClient,
  code: string,
  user: { id: string; name: string },
): Promise<RedeemResult> {
  const env = getPortalEnv();
  if (!env) return { ok: false, reason: "not_configured" };
  if (!LINK_CODE.test(code)) return { ok: false, reason: "bad_code" };
  let r: { ok: boolean; reason?: string; employee_id?: string; employee_name?: string; role?: string };
  try {
    r = await portalRpc(env, "site_link_redeem", { p_code: code, p_site_user: user.id, p_site_name: user.name });
  } catch {
    return { ok: false, reason: "failed" };
  }
  if (!r.ok || !r.employee_id || !r.employee_name) {
    const reason = r.reason === "taken" || r.reason === "expired" || r.reason === "bad_code" ? r.reason : "failed";
    return { ok: false, reason };
  }
  // one site account per portal employee: a re-link moves it
  await admin.from("staff_portal_links").delete().eq("portal_employee_id", r.employee_id).neq("user_id", user.id);
  const { error } = await admin.from("staff_portal_links").upsert({
    user_id: user.id, portal_employee_id: r.employee_id, portal_name: r.employee_name,
    portal_role: r.role ?? null, linked_at: new Date().toISOString(),
  }, { onConflict: "user_id" });
  if (error) return { ok: false, reason: "failed" };
  lastSync = 0; // the next stores page view picks the new link up at once
  return { ok: true, employeeName: r.employee_name };
}

/**
 * Look up every store in Hug (by its store link, then by mobile number) and keep the answers:
 * vendor_hug_matches for the "found in Hug under" line, vendor_staff_attribution for the employee
 * the store counts for. One run at a time, every 10 minutes, or at once when a store was added
 * or changed (accepted, for example) since the last run. Never throws: the pages work with the last saved copy if Hug is down.
 */
let lastSync = 0;
let retryAt = 0;
let inflight: Promise<{ ok: boolean; matched: number }> | null = null;
const SYNC_EVERY_MS = 10 * 60_000;
const RETRY_AFTER_MS = 60_000;

export async function syncStaffAttribution(admin: SupabaseClient, force = false): Promise<{ ok: boolean; matched: number }> {
  if (!getPortalEnv()) return { ok: false, matched: 0 };
  if (inflight) return inflight;
  if (!force) {
    if (Date.now() < retryAt) return { ok: false, matched: 0 };
    if (Date.now() - lastSync < SYNC_EVERY_MS && !(await storeChangedSince(admin, lastSync))) return { ok: true, matched: -1 };
  }
  inflight ??= runSync(admin).finally(() => { inflight = null; });
  return inflight;
}

/** After a store or a document was reviewed: tell Hug now, without making the reviewer wait. */
export function announceStoreReview(): void {
  const admin = getSupabaseAdminClient();
  if (!admin) return;
  // a run that started before the review may carry the old answer, so wait for it and run once more
  void Promise.resolve(inflight).then(() => syncStaffAttribution(admin, true)).catch(() => undefined);
}

async function storeChangedSince(admin: SupabaseClient, since: number): Promise<boolean> {
  const { data } = await admin.from("vendors").select("id").gt("updated_at", new Date(since).toISOString()).limit(1);
  return Boolean(data?.length);
}

async function runSync(admin: SupabaseClient): Promise<{ ok: boolean; matched: number }> {
  const env = getPortalEnv();
  if (!env) return { ok: false, matched: 0 };
  const startedAt = Date.now();
  try {
    const { data: stores, error: readError } = await admin.rpc("fn_hug_lookup_stores");
    if (readError) throw readError;
    const list = stores as Array<{ id: string; slug: string; accepted: boolean }>;
    const matches = await portalRpc<unknown[]>(env, "site_merchant_lookup", { p_stores: list });
    if (!Array.isArray(matches)) throw new Error("invalid_portal_lookup");
    const { data: matched, error } = await admin.rpc("fn_sync_hug_matches", { p_checked: list.map((s) => s.id), p_matches: matches });
    if (error) throw error;
    await portalRpc(env, "site_store_states", { p_stores: list.map(({ id, slug, accepted }) => ({ id, slug, accepted })) });
    lastSync = startedAt;
    return { ok: true, matched };
  } catch (e) {
    retryAt = Date.now() + RETRY_AFTER_MS;
    console.warn("[portal-sync] failed", e instanceof Error ? e.message : "unknown");
    return { ok: false, matched: 0 };
  }
}

/**
 * One person in the staff trail. `name` is the employee's name on the employee portal when their
 * accounts are linked (the real name), otherwise the site account name. `siteName` is the
 * etsawaa.com account name, shown under it when it differs (e.g. Merna Maged / جورج ماجد).
 */
export interface StaffBadge { id: string | null; name: string; siteName?: string | null; avatar: string | null; at: string | null; action?: string | null }
/** The store's merchant record in Hug. `employee` null = looked up and not found there. */
export interface HugMatch { employee: string | null; merchant: string | null; status: string | null; hidden: boolean; others: string[] }
export interface VendorStaffInfo {
  addedBy: StaffBadge | null; approvedBy: StaffBadge | null; lastAction: StaffBadge | null;
  /** null = not looked up yet */
  hug: HugMatch | null;
}

/**
 * Who added (portal), who approved (vendors.reviewed_by) and who last acted (audit log)
 * for each vendor. `client` is the viewer's RLS client (needs vendors.view). Never throws.
 */
export async function loadVendorStaff(
  client: SupabaseClient,
  ids: string[],
): Promise<Record<string, VendorStaffInfo>> {
  try {
    return await readVendorStaff(client, ids);
  } catch (e) {
    console.warn("[vendor-staff] read failed", e instanceof Error ? e.message : "unknown");
    return Object.fromEntries(ids.map((id) => [id, { addedBy: null, approvedBy: null, lastAction: null, hug: null }]));
  }
}

async function readVendorStaff(client: SupabaseClient, ids: string[]): Promise<Record<string, VendorStaffInfo>> {
  const out: Record<string, VendorStaffInfo> = {};
  for (const id of ids) out[id] = { addedBy: null, approvedBy: null, lastAction: null, hug: null };
  if (!ids.length) return out;
  const { data: reviewed } = await client.from("vendors").select("id, reviewed_by, reviewed_at").in("id", ids);
  const vendors = (reviewed ?? []) as Array<{ id: string; reviewed_by: string | null; reviewed_at: string | null }>;
  const reviewerIds = [...new Set(vendors.map((v) => v.reviewed_by).filter((x): x is string => !!x))];
  const [attr, last, reviewers, hug] = await Promise.all([
    client.from("vendor_staff_attribution").select("vendor_id, added_by, added_by_name, onboarded_on").in("vendor_id", ids),
    client.rpc("fn_vendor_last_staff_actions", { p_vendor_ids: ids }),
    reviewerIds.length ? client.from("profiles").select("id, full_name, avatar_url").in("id", reviewerIds) : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null; avatar_url: string | null }> }),
    client.from("vendor_hug_matches").select("vendor_id, business_name, status, hidden, employee_name, others").in("vendor_id", ids),
  ]);
  for (const h of hug.data ?? []) {
    const slot = out[h.vendor_id as string];
    if (slot) slot.hug = { employee: h.employee_name, merchant: h.business_name, status: h.status, hidden: h.hidden, others: h.others ?? [] };
  }
  const addedIds = [...new Set((attr.data ?? []).map((a) => a.added_by as string | null).filter((x): x is string => !!x))];
  const { data: addedProfiles } = addedIds.length
    ? await client.from("profiles").select("id, full_name, avatar_url").in("id", addedIds)
    : { data: [] as Array<{ id: string; full_name: string | null; avatar_url: string | null }> };
  const avatarOf = new Map([...(reviewers.data ?? []), ...(addedProfiles ?? [])].map((p) => [p.id, p]));
  // the portal (real) name of every linked site account in this view
  const people = [...new Set([
    ...addedIds, ...reviewerIds,
    ...((last.data ?? []) as Array<{ actor: string }>).map((r) => r.actor),
  ])];
  const { data: links } = people.length
    ? await client.from("staff_portal_links").select("user_id, portal_name").in("user_id", people)
    : { data: [] as Array<{ user_id: string; portal_name: string }> };
  const portalName = new Map((links ?? []).map((l) => [l.user_id as string, l.portal_name as string]));
  const person = (userId: string | null, siteName: string | null, fallback: string) => {
    const real = (userId && portalName.get(userId)) || fallback || siteName || "";
    const site = userId && siteName && siteName.trim() !== real.trim() ? siteName : null;
    return { name: real, siteName: site };
  };
  for (const a of attr.data ?? []) {
    const p = a.added_by ? avatarOf.get(a.added_by as string) : undefined;
    const slot = out[a.vendor_id as string];
    if (!slot) continue;
    slot.addedBy = {
      id: (a.added_by as string | null) ?? null,
      ...person((a.added_by as string | null) ?? null, p?.full_name ?? null, a.added_by_name as string),
      avatar: p?.avatar_url ?? null, at: (a.onboarded_on as string | null) ?? null,
    };
  }
  for (const v of vendors) {
    const p = v.reviewed_by ? avatarOf.get(v.reviewed_by) : undefined;
    const slot = out[v.id];
    if (p && slot) slot.approvedBy = { id: p.id, ...person(p.id, p.full_name ?? "", ""), avatar: p.avatar_url ?? null, at: v.reviewed_at ?? null };
  }
  for (const r of (last.data ?? []) as Array<{ vendor_id: string; actor: string; actor_name: string | null; actor_avatar: string | null; action: string; acted_at: string }>) {
    const slot = out[r.vendor_id];
    if (slot) slot.lastAction = { id: r.actor, ...person(r.actor, r.actor_name ?? "", ""), avatar: r.actor_avatar, at: r.acted_at, action: r.action };
  }
  return out;
}

/** Run the throttled sync, but never hold the page longer than `ms`. */
export async function syncStaffAttributionQuickly(admin: SupabaseClient | null, ms = 2500): Promise<void> {
  if (!admin) return;
  await Promise.race([syncStaffAttribution(admin), new Promise((resolve) => setTimeout(resolve, ms))]);
}
