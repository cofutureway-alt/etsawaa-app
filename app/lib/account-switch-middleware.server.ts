import { redirect } from "react-router";
import {
  clearSwitchCookie, inSwitchScope, readSwitchCookie, runSwitched, switchBlockedTarget,
} from "~/lib/account-switch.server";
import { createOwnSupabaseClient } from "~/lib/supabase/server";

/**
 * Runs on every request, before any loader or action. A vendor-panel request
 * with a switch cookie either runs as the merchant (switch confirmed by the
 * database with the staff member's own session) or does not run at all — it
 * never falls back to the staff member's own store.
 */
export async function accountSwitchMiddleware(
  { request }: { request: Request },
  next: () => Promise<Response>,
): Promise<Response> {
  const value = readSwitchCookie(request);
  if (!value || !inSwitchScope(request)) return next();

  const { client } = createOwnSupabaseClient(request);
  if (!client) throw new Response("Service unavailable", { status: 503 });
  await client.auth.getSession(); // refreshes an expired staff token first
  const { data: ok, error } = await client.rpc("fn_switch_check", { p_id: value.id });
  // unsure (network, server) → refuse, keep the cookie
  if (error && !/JWT|permission denied/i.test(error.message)) throw new Response("Service unavailable", { status: 503 });
  if (ok !== true) {
    const { pathname } = new URL(request.url);
    const headers = { "Set-Cookie": clearSwitchCookie(), "Cache-Control": "private, no-store" };
    if (pathname.startsWith("/api/")) return Response.json({ ok: false, reason: "switch_ended" }, { status: 409, headers });
    const lang = pathname.startsWith("/en/") ? "en" : "ar";
    throw redirect(`/${lang}/admin/vendors?switch=ended`, { headers });
  }

  const blocked = switchBlockedTarget(request);
  if (blocked) throw redirect(blocked);

  const response = await runSwitched(value, next);
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "private, no-store");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}
