import type { SupabaseClient } from "@supabase/supabase-js";
import { data } from "react-router";
import { requirePermission, type Viewer } from "~/lib/auth/guards";
import { recordAppAudit } from "~/lib/audit-log.server";
import { sendEmail } from "~/lib/email/server";
import { databaseError } from "~/lib/error-log.server";
import { ar } from "~/lib/i18n/ar";
import { loadRouting, routeFor, sendText } from "~/lib/messaging/dispatch.server";
import { egpToPiastres } from "~/lib/money";
import { can } from "~/lib/permissions";
import { announceStoreReview } from "~/lib/portal-link.server";
import { normalizeEgyptianPhone } from "~/lib/phone";
import { isRateLimited, rateLimit, recordHit } from "~/lib/rate-limit.server";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";
import {
  REMINDER_CHANNELS, graceDateTimestamp, reminderKind, storeDate, uuid, vendorSelection,
  type ReminderChannel, type StoreDirectory, type StoreDirectoryRow,
} from "./vendor-stores";

export interface StoreActionResult {
  ok: boolean;
  error?: string;
  changed?: number;
  failed?: number;
}

export function storeAccess(viewer: Viewer) {
  const allowed = (key: string) => can(viewer.profile.role, viewer.permissions ?? [], key);
  return {
    review: allowed("vendors.review"), verify: allowed("vendors.verify"), finance: allowed("vendors.finance"),
    edit: allowed("vendors.edit"), suspend: allowed("vendors.suspend"), penalty: allowed("penalties.manage"),
    users: allowed("users.view"), products: allowed("products.view"), orders: allowed("orders.view"),
    changes: allowed("store_changes.review"), levels: allowed("levels.manage"),
    switchInto: allowed("vendors.switch"),
    create: allowed("vendors.create") || allowed("users.create"), commissionEdit: viewer.profile.role === "admin",
  };
}

const STORE_ERRORS = new Set([
  "national_id_required", "business_documents_required", "seller_agreement_not_accepted", "reason_required",
  "bad_date", "not_pending", "grace_not_started",
]);

export function storeDatabaseError(error: { message: string }, request: Request) {
  return databaseError(error, { request, status: 400 }, STORE_ERRORS.has(error.message) ? error.message : undefined);
}

export async function vendorDirectory(client: SupabaseClient, input: {
  p_filters?: object; p_page?: number; p_export?: boolean; p_ids?: string[];
}) {
  const { error, data: result } = await client.rpc("fn_admin_vendor_directory", input);
  if (error) throw new Error(error.message);
  return result as StoreDirectory;
}

function interpolate(template: string, values: Record<string, string>) {
  return template.replace(/{{(\w+)}}/g, (_, key: string) => values[key] ?? "");
}

export const REMINDER_ACTOR_LIMIT = 200;
export const REMINDER_ACTOR_WINDOW_MS = 15 * 60_000;
export const REMINDER_RECIPIENT_WINDOW_MS = 12 * 60 * 60_000;

/** Cumulative reminder quota: one reminder per recipient+template per 12h, capped per actor. */
export function claimReminderSend(actorId: string, recipientId: string, templateKey: string): boolean {
  const recipientKey = `vendor-reminder:recipient:${recipientId}:${templateKey}`;
  const actorKey = `vendor-reminder:actor:${actorId}`;
  if (isRateLimited(recipientKey, 1) || isRateLimited(actorKey, REMINDER_ACTOR_LIMIT)) return false;
  if (!rateLimit(recipientKey, 1, REMINDER_RECIPIENT_WINDOW_MS)) return false;
  recordHit(actorKey, REMINDER_ACTOR_WINDOW_MS);
  return true;
}

async function sendReminders(client: SupabaseClient, viewer: Viewer, request: Request, ids: string[], channel: ReminderChannel) {
  requirePermission(viewer, ["vendors.review", "vendors.verify"]);
  const admin = getSupabaseAdminClient();
  if (!admin) return data<StoreActionResult>({ ok: false, error: "not_configured" }, { status: 503 });
  const scope = storeAccess(viewer);
  const { rows } = await vendorDirectory(client, { p_export: true, p_ids: ids });
  const routing = channel === "whatsapp" ? await loadRouting(admin) : undefined;
  const site = (process.env.SITE_URL ?? new URL(request.url).origin).replace(/\/$/, "");
  let limited = 0;
  const send = async (row: StoreDirectoryRow) => {
    const kind = reminderKind(row);
    if (!kind || !(kind === "completion" ? scope.review : scope.verify)) return false;
    const key = `vendor.reminder_${kind}`;
    const vars = {
      link: `${site}/ar/vendor/${kind === "completion" ? "onboarding" : "verification"}`,
      date: row.grace_until ? storeDate(row.grace_until, "ar") : "",
    };
    const subject = ar[`stores.reminder.${kind}.subject`];
    const body = interpolate(ar[`stores.reminder.${kind}.body`], vars);
    const phone = normalizeEgyptianPhone(row.owner_phone ?? "");
    const eligible = channel === "email" ? Boolean(row.owner_email) : phone.ok;
    if (eligible && !claimReminderSend(viewer.user.id, row.owner_id ?? row.id, key)) {
      limited += 1;
      return false;
    }
    let status = "missing_contact";
    try {
      if (channel === "email" && eligible) {
        status = (await sendEmail(admin, {
          to: row.owner_email!, templateKey: `event:${key}`, locale: "ar",
          variables: { title: subject, body, link: vars.link },
        })).status;
      } else if (channel !== "email" && phone.ok) {
        status = (await sendText(admin, {
          to: phone.e164, body: `${body}\n${vars.link}`, channel, eventKey: key, audience: "vendor",
          userId: row.owner_id, reference: row.id,
          senderId: routing ? routeFor(routing, key, "vendor").wa_sender_id : null,
        }, routing?.senders)).status;
      }
    } catch {
      status = "failed";
    }
    await recordAppAudit(viewer.user.id, {
      action: "vendor.reminder", entity: "vendors", entity_id: row.id, before: null,
      after: { channel, kind, status },
    });
    return status === "sent";
  };
  let changed = 0;
  for (let start = 0; start < rows.length; start += 5) {
    const results = await Promise.all(rows.slice(start, start + 5).map(send));
    changed += results.filter(Boolean).length;
  }
  if (changed === 0 && limited > 0) return data<StoreActionResult>({ ok: false, error: "rate_limited" }, { status: 429 });
  return data<StoreActionResult>({ ok: changed > 0, changed, failed: ids.length - changed });
}

export async function handleStoreAction(client: SupabaseClient, viewer: Viewer, request: Request, vendorId?: string) {
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");
  const id = vendorId ?? String(form.get("vendorId") ?? "");
  const reason = String(form.get("reason") ?? "").trim().slice(0, 2000);
  const decision = String(form.get("decision") ?? "");
  const fail = (error: string) => data<StoreActionResult>({ ok: false, error }, { status: 400 });

  if (intent === "remind") {
    const channel = String(form.get("channel") ?? "") as ReminderChannel;
    const ids = vendorSelection(id ? [id] : form.getAll("vendorIds").map(String));
    if (!ids.length || !REMINDER_CHANNELS.includes(channel)) return fail("bad_input");
    return sendReminders(client, viewer, request, ids, channel);
  }
  if (intent === "bulk_grace") {
    requirePermission(viewer, "vendors.verify");
    const ids = vendorSelection(form.getAll("vendorIds").map(String));
    const days = Number(form.get("days"));
    if (!ids.length || ![30, 90].includes(days)) return fail("bad_input");
    const result = await client.rpc("fn_admin_extend_vendor_grace", { p_vendor_ids: ids, p_days: days });
    return result.error ? fail(await storeDatabaseError(result.error, request)) : data<StoreActionResult>({
      ok: true, changed: result.data.changed, failed: ids.length - result.data.changed,
    });
  }

  if (!uuid(id)) return fail("bad_input");
  let response;
  switch (intent) {
    case "review": {
      requirePermission(viewer, "vendors.review");
      if (!["approve", "return", "reject", "decline"].includes(decision)) return fail("bad_decision");
      if (decision !== "approve" && !reason) return fail("reason_required");
      const args = { p_vendor_id: id, p_decision: decision, p_reason: reason };
      const docs = form.getAll("docIds").map(String);
      if (docs.length > 2 || !docs.every(uuid)) return fail("bad_input");
      response = vendorId
        ? await client.rpc("fn_admin_review_vendor_snapshot", { ...args, p_document_ids: docs })
        : await client.rpc("fn_admin_review_vendor", args);
      break;
    }
    case "verify":
      requirePermission(viewer, "vendors.verify");
      if (!["approve", "reject"].includes(decision)) return fail("bad_decision");
      response = await client.rpc("fn_admin_verify_vendor", { p_vendor_id: id, p_decision: decision, p_note: reason });
      break;
    case "document": {
      requirePermission(viewer, "vendors.verify");
      const doc = String(form.get("docId") ?? "");
      if (!uuid(doc) || !["verified", "rejected"].includes(decision)) return fail("bad_input");
      if (decision === "rejected" && !reason) return fail("reason_required");
      const { data: target } = await client.from("vendor_documents").select("id").eq("id", doc).eq("vendor_id", id)
        .in("type", ["commercial_register", "tax_card"]).maybeSingle();
      if (!target) return fail("not_found");
      response = await client.rpc("fn_admin_review_document", {
        p_doc: doc, p_decision: decision, p_reason: decision === "rejected" ? "other" : null, p_note: reason,
      });
      break;
    }
    case "grace": {
      requirePermission(viewer, "vendors.verify");
      const until = graceDateTimestamp(String(form.get("until") ?? ""));
      if (!until) return fail("bad_date");
      response = await client.rpc("fn_admin_set_vendor_grace", { p_vendor_id: id, p_until: until });
      break;
    }
    case "ban":
    case "unban":
      requirePermission(viewer, "vendors.suspend");
      if (reason.length < 3) return fail("reason_required");
      response = await client.rpc("fn_ban_vendor", { p_vendor_id: id, p_ban: intent === "ban", p_reason: reason });
      break;
    case "hide":
    case "unhide":
      requirePermission(viewer, "vendors.suspend");
      if (reason.length < 3) return fail("reason_required");
      response = await client.rpc("fn_hide_vendor_listings", { p_vendor_id: id, p_hide: intent === "hide", p_reason: reason });
      break;
    case "penalty": {
      requirePermission(viewer, "penalties.manage");
      if (reason.length < 3) return fail("reason_required");
      const amount = egpToPiastres(form.get("amount_egp"));
      if (!amount || amount < 1) return fail("bad_amount");
      response = await client.rpc("fn_admin_apply_penalty", { p_vendor_id: id, p_amount_piastres: amount, p_reason: reason });
      break;
    }
    default:
      return fail("bad_input");
  }
  if (response.error) return fail(await storeDatabaseError(response.error, request));
  if (response.data?.ok === false) return fail(response.data.reason ?? "failed");
  if (["review", "document", "ban", "unban"].includes(intent)) announceStoreReview();
  return data<StoreActionResult>({ ok: true });
}
