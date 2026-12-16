import { data, redirect, type ActionFunctionArgs } from "react-router";
import { clearSwitchCookie, readSwitchCookie, switchCookie } from "~/lib/account-switch.server";
import { getViewer } from "~/lib/auth/guards";
import { createSupabaseServerClient } from "~/lib/supabase/server";

/** Browsers always send Origin on a POST; anything from another site is refused. */
function sameOrigin(request: Request): boolean {
  if (request.headers.get("sec-fetch-site") === "cross-site") return false;
  const allowed = new Set([new URL(request.url).origin]);
  try { if (process.env.SITE_URL) allowed.add(new URL(process.env.SITE_URL).origin); } catch { /* bad SITE_URL */ }
  try { return allowed.has(new URL(request.headers.get("origin") ?? "").origin); } catch { return false; }
}

/**
 * POST /api/account-switch  intent=start {vendorId, reason} | intent=end
 * Outside the vendor scope on purpose: both run as the staff member themself.
 * Who may switch, and into what, is decided by fn_switch_start.
 */
export async function action({ request }: ActionFunctionArgs) {
  if (!sameOrigin(request)) throw new Response("Forbidden", { status: 403 });
  const { client, headers } = createSupabaseServerClient(request);
  if (!client) return data({ ok: false, reason: "db" }, { status: 503 });
  const { viewer } = (await getViewer(client)) ?? { viewer: null };
  const form = await request.formData();
  const lang = form.get("lang") === "en" ? "en" : "ar";
  const intent = String(form.get("intent") ?? "");

  if (intent === "end") {
    const open = readSwitchCookie(request);
    if (viewer && open) await client.rpc("fn_switch_end", { p_id: open.id });
    headers.append("Set-Cookie", clearSwitchCookie());
    throw redirect(`/${lang}/admin/vendors`, { headers });
  }

  const role = viewer?.profile.role;
  if (!viewer || (role !== "admin" && role !== "staff")) return data({ ok: false, reason: "forbidden" }, { status: 403, headers });
  const vendorId = String(form.get("vendorId") ?? "");
  if (intent !== "start" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(vendorId)) return data({ ok: false, reason: "bad_request" }, { status: 400, headers });
  const { data: res, error } = await client.rpc("fn_switch_start", {
    p_vendor: vendorId,
    p_reason: String(form.get("reason") ?? "").slice(0, 500),
    p_ip: (request.headers.get("cf-connecting-ip") ?? "").trim() || null,
    p_user_agent: request.headers.get("user-agent"),
  });
  const r = res as { ok: boolean; reason?: string; id: string; merchant_id: string; session_id: string; name_ar: string; name_en: string } | null;
  if (error || !r?.ok) return data({ ok: false, reason: r?.reason ?? "failed" }, { status: 400, headers });
  const cookie = switchCookie({
    id: r.id, staff: viewer.user.id, merchant: r.merchant_id, session: r.session_id,
    name_ar: r.name_ar ?? "", name_en: r.name_en ?? "",
  });
  if (!cookie) return data({ ok: false, reason: "failed" }, { status: 503, headers });
  headers.append("Set-Cookie", cookie);
  throw redirect(`/${lang}/vendor`, { headers });
}
