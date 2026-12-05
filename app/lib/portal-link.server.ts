import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Bridge to the employee portal (a separate Supabase project). The portal keeps which
 * employee brought each store; this server calls two portal functions protected by a
 * shared secret that never reaches a browser:
 *  - site_link_redeem: an employee confirms, while signed in here, that this site account is theirs
 *  - site_staff_attribution: every joined store's link (slug) and the employee who brought it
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

interface PortalStore {
  slug: string | null; business_id: string; onboarded_on: string | null;
  employee_id: string; employee_name: string; site_user_id: string | null;
}

/** Normalize a store link slug the same way on both sides. */
export function storeSlug(s: string | null | undefined): string | null {
  const v = (s ?? "").trim().toLowerCase();
  return v ? v : null;
}

/**
 * Copy the portal's "who brought this store" into vendor_staff_attribution, matched by
 * store slug. Throttled (one run at a time, at most every 10 minutes unless forced) and
 * never throws: the stores page works with the last synced copy if the portal is down.
 */
let lastSync = 0;
let inflight: Promise<{ ok: boolean; matched: number }> | null = null;
const SYNC_EVERY_MS = 10 * 60_000;

export function syncStaffAttribution(admin: SupabaseClient, force = false): Promise<{ ok: boolean; matched: number }> {
  if (!getPortalEnv()) return Promise.resolve({ ok: false, matched: 0 });
  if (!force && Date.now() - lastSync < SYNC_EVERY_MS) return Promise.resolve({ ok: true, matched: -1 });
  inflight ??= runSync(admin).finally(() => { inflight = null; });
  return inflight;
}

async function runSync(admin: SupabaseClient): Promise<{ ok: boolean; matched: number }> {
  const env = getPortalEnv();
  if (!env) return { ok: false, matched: 0 };
  try {
    const stores = await portalRpc<PortalStore[]>(env, "site_staff_attribution", {});
    const bySlug = new Map<string, PortalStore>();
    for (const s of stores) {
      const slug = storeSlug(s.slug);
      if (slug && !bySlug.has(slug)) bySlug.set(slug, s);
    }
    if (bySlug.size === 0) { lastSync = Date.now(); return { ok: true, matched: 0 }; }
    const [{ data: vendors }, { data: links }] = await Promise.all([
      admin.from("vendors").select("id, slug").in("slug", [...bySlug.keys()]),
      admin.from("staff_portal_links").select("user_id, portal_employee_id"),
    ]);
    const siteUserByEmployee = new Map((links ?? []).map((l) => [l.portal_employee_id as string, l.user_id as string]));
    const rows = (vendors ?? []).flatMap((v) => {
      const s = bySlug.get(storeSlug(v.slug as string) ?? "");
      if (!s) return [];
      return [{
        vendor_id: v.id, portal_employee_id: s.employee_id, portal_business_id: s.business_id,
        added_by: siteUserByEmployee.get(s.employee_id) ?? s.site_user_id ?? null,
        added_by_name: s.employee_name, onboarded_on: s.onboarded_on, synced_at: new Date().toISOString(),
      }];
    });
    if (rows.length) {
      // a portal site_user_id that does not exist here would break the foreign key
      const ids = [...new Set(rows.map((r) => r.added_by).filter((x): x is string => !!x))];
      const { data: known } = ids.length ? await admin.from("profiles").select("id").in("id", ids) : { data: [] };
      const ok = new Set((known ?? []).map((p) => p.id as string));
      for (const r of rows) if (r.added_by && !ok.has(r.added_by)) r.added_by = null;
      const { error } = await admin.from("vendor_staff_attribution").upsert(rows, { onConflict: "vendor_id" });
      if (error) throw error;
    }
    lastSync = Date.now();
    return { ok: true, matched: rows.length };
  } catch (e) {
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
export interface VendorStaffInfo { addedBy: StaffBadge | null; approvedBy: StaffBadge | null; lastAction: StaffBadge | null }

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
    return Object.fromEntries(ids.map((id) => [id, { addedBy: null, approvedBy: null, lastAction: null }]));
  }
}

async function readVendorStaff(client: SupabaseClient, ids: string[]): Promise<Record<string, VendorStaffInfo>> {
  const out: Record<string, VendorStaffInfo> = {};
  for (const id of ids) out[id] = { addedBy: null, approvedBy: null, lastAction: null };
  if (!ids.length) return out;
  const { data: reviewed } = await client.from("vendors").select("id, reviewed_by, reviewed_at").in("id", ids);
  const vendors = (reviewed ?? []) as Array<{ id: string; reviewed_by: string | null; reviewed_at: string | null }>;
  const reviewerIds = [...new Set(vendors.map((v) => v.reviewed_by).filter((x): x is string => !!x))];
  const [attr, last, reviewers] = await Promise.all([
    client.from("vendor_staff_attribution").select("vendor_id, added_by, added_by_name, onboarded_on").in("vendor_id", ids),
    client.rpc("fn_vendor_last_staff_actions", { p_vendor_ids: ids }),
    reviewerIds.length ? client.from("profiles").select("id, full_name, avatar_url").in("id", reviewerIds) : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null; avatar_url: string | null }> }),
  ]);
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
