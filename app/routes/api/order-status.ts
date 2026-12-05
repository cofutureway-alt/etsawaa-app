import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { data } from "react-router";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { getViewer } from "~/lib/auth/guards";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";
import { kashierOrderOwner, reconcileKashierOrder, type KashierOrderKind } from "~/features/checkout/kashier.server";
import { sameOriginRequest } from "~/lib/locale-preference.server";
import { rateLimit } from "~/lib/rate-limit.server";

const headers = { "Cache-Control": "private, no-store" };
const ORDER_NUMBER: Record<KashierOrderKind, RegExp> = {
  order: /^ETS-\d{2}-\d{3,20}$/,
  packaging: /^PKG-\d{8,20}$/,
  ad: /^AD-\d{8,20}$/,
  service: /^SV-\d{8,20}$/,
};

/**
 * GET /api/order-status?number=ETS-YY-### — RLS-scoped status probe used by
 * the order page while a Kashier webhook is awaited. Returns the two fields
 * the page polls; nothing else leaks.
 */
export async function loader({ request }: LoaderFunctionArgs) {
  const { client } = createSupabaseServerClient(request);
  if (!client) return data({ ok: false }, { status: 503, headers });
  const { viewer } = (await getViewer(client)) ?? { viewer: null };
  if (!viewer) return data({ ok: false, reason: "unauthenticated" }, { status: 401, headers });
  const number = new URL(request.url).searchParams.get("number") ?? "";
  if (!ORDER_NUMBER.order.test(number)) return data({ ok: false, reason: "bad_number" }, { status: 400, headers });
  const { data: row } = await client
    .from("orders")
    .select("status, payment_status")
    .eq("number", number)
    .maybeSingle();
  if (!row) return data({ ok: false, reason: "not_found" }, { status: 404, headers });
  return data({ ok: true, status: row.status, payment_status: row.payment_status }, { headers });
}

/** Refreshes a payment only for the buyer or the store that owns the order. */
export async function action({ request }: ActionFunctionArgs) {
  if (request.method !== "POST" || !sameOriginRequest(request)) return data({ ok: false }, { status: 403, headers });
  const { client } = createSupabaseServerClient(request);
  if (!client) return data({ ok: false }, { status: 503, headers });
  const { viewer } = (await getViewer(client)) ?? { viewer: null };
  if (!viewer) return data({ ok: false }, { status: 401, headers });

  const form = await request.formData().catch(() => null);
  const kind = form?.get("kind");
  const number = form?.get("number");
  if ((kind !== "order" && kind !== "packaging" && kind !== "ad" && kind !== "service") ||
      typeof number !== "string" || !ORDER_NUMBER[kind].test(number)) {
    return data({ ok: false, reason: "bad_number" }, { status: 400, headers });
  }

  const owner = kind === "order" ? viewer.user.id : (await client.rpc("own_vendor_id")).data;
  if (typeof owner !== "string" || !owner) return data({ ok: false, reason: "not_found" }, { status: 404, headers });
  const { table, column } = kashierOrderOwner(kind);
  const lookup = () => client.from(table).select("status, payment_status").eq("number", number).eq(column, owner).maybeSingle();
  const { data: row } = await lookup();
  if (!row) return data({ ok: false, reason: "not_found" }, { status: 404, headers });

  if (row.payment_status !== "unpaid" || !rateLimit(`payment-refresh:${viewer.user.id}:${kind}:${number}`, 1, 5000)) {
    return data({ ok: true, changed: false, ...row }, { headers });
  }
  const admin = getSupabaseAdminClient();
  const result = admin ? await reconcileKashierOrder(admin, kind, number, owner) : null;
  const refreshed = result?.ok ? (await lookup()).data : null;
  const current = refreshed ?? row;
  return data({ ok: true, changed: current.payment_status !== row.payment_status || current.status !== row.status, ...current }, { headers });
}
