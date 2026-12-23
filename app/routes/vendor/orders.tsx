import { useEffect, useState } from "react";
import { data, useFetcher, useSearchParams, redirect } from "react-router";
import { clientSwitch } from "~/lib/supabase/request-scope";
import type { Route } from "./+types/orders";
import { useTranslation } from "react-i18next";
import { InBundle } from "~/components/bundles/BundleBits";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { requireLang } from "~/lib/lang.server";
import { formatPiastres } from "~/lib/money";
import { Button } from "~/components/ui/Button";
import { ChevronDownIcon } from "~/components/ui/icons";
import { ORDER_TONE } from "~/features/vendor/order-tones";
import { EmptyState } from "~/components/ui/EmptyState";
import { Pagination } from "~/components/ui/Pagination";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { VendorOrdersSkeleton } from "~/skeletons/vendor/orders";


/**
 * Vendor orders (VO-01..VO-06, VO-19, VO-20) — ONLY the vendor's own groups
 * (definer list), filters + search, fulfillment transitions via
 * fn_vendor_set_fulfillment (through fn_update_group_status's vendor ladder),
 * vendor-shipping request via fn_request_vendor_shipping, own print links,
 * per-order print history (order_documents). No admin-only fields leak: the
 * snapshot RPC returns SAFE columns only.
 */
const GROUP_STATUSES = ["pending", "preparing", "on_hold", "handed_to_carrier", "out_for_delivery", "delivered", "cancelled"] as const;

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  await requirePanelAccess(client, lang, "vendor", request);

  // ONE call: filter + search + pagination run in SQL and the page's lines
  // and print history come back embedded (before: own_vendor_id → the store's
  // ENTIRE order list filtered in Node → items → documents, in sequence)
  const url = new URL(request.url);
  const status = url.searchParams.get("status") ?? "";
  const q = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const page = Math.max(1, Math.trunc(Number(url.searchParams.get("page"))) || 1);
  const [{ data: res, error }, { data: countRes }] = await Promise.all([
    client.rpc("fn_vendor_orders_page", {
      p_status: status || null, p_q: q || null, p_page: page, p_per_page: PER_PAGE,
    }),
    client.rpc("fn_vendor_order_counts"),
  ]);
  if (error) throw new Error(error.message);
  type ItemLine = { id: string; group_id: string; product_name_ar: string; product_name_en: string; option_key: string; option_label_ar?: string | null; option_label_en?: string | null; bundle_name_ar?: string | null; bundle_name_en?: string | null; qty: number; line_total_piastres: number; coupon_discount_piastres: number };
  type DocRow = { id: string; order_id: string; doc_type: string; copies: number; created_at: string };
  const out = res as { ok: boolean; total?: number; groups?: VendorGroup[]; items?: ItemLine[]; docs?: DocRow[] } | null;
  if (!out?.ok) throw new Response("Forbidden", { status: 403 });
  const list = out.groups ?? [];
  const items = out.items ?? [];
  const docs = out.docs ?? [];

  return {
    lang,
    groups: JSON.parse(JSON.stringify(list)),
    items,
    docs,
    filters: { status, q },
    page, perPage: PER_PAGE, total: out.total ?? list.length,
    counts: (countRes as { counts?: Record<string, number> } | null)?.counts ?? {},
    allCount: (countRes as { all?: number } | null)?.all ?? 0,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) return data({ ok: false, reason: "db" }, { status: 503 });
  await requirePanelAccess(client, lang, "vendor", request);
  const form = await request.formData();
  const intent = String(form.get("intent") ?? "");

  if (intent === "status") {
    const groupId = String(form.get("group_id") ?? "");
    const status = String(form.get("status") ?? "");
    const note = String(form.get("note") ?? "");
    // handing to the carrier charges the merchant a pickup fee (the database refuses too)
    if (clientSwitch(client) && status === "handed_to_carrier") throw redirect(`/${lang}/vendor/orders?switch=blocked`);
    // 'delivered' is only open to a vendor that ships its own approved group,
    // and fn_update_group_status is the function that enforces that rule
    const { data: res, error } = status === "delivered"
      ? await client.rpc("fn_update_group_status", { p_group_id: groupId, p_status: status, p_note: note })
      : await client.rpc("fn_vendor_set_fulfillment", { p_group_id: groupId, p_status: status, p_note: note || null });
    if (error) return data({ ok: false, reason: "server_error" }, { status: 500 });
    const r = res as { ok: boolean; reason?: string };
    return r.ok ? { ok: true as const } : data({ ok: false, reason: r.reason }, { status: 400 });
  }

  if (intent === "request_shipping") {
    const groupId = String(form.get("group_id") ?? "");
    const { data: res, error } = await client.rpc("fn_request_vendor_shipping", { p_group_id: groupId });
    if (error) return data({ ok: false, reason: "server_error" }, { status: 500 });
    const r = res as { ok: boolean; reason?: string };
    return r.ok ? { ok: true as const } : data({ ok: false, reason: r.reason }, { status: 400 });
  }

  return data({ ok: false, reason: "bad_intent" }, { status: 400 });
}

interface VendorGroup {
  id: string;
  status: string;
  shipping_mode: "platform" | "vendor";
  vendor_ship_status: "not_required" | "pending_admin" | "approved" | "rejected";
  items_subtotal_piastres: number;
  discount_piastres: number;
  cancel_reason: string | null;
  order: {
    id: string; number: string; status: string; payment_method: string;
    payment_status: string; ship_name: string; total_piastres: number; created_at: string;
  };
}

// the one button on each order moves it to the next step
const NEXT_STEP: Record<string, { to: string; key: string }> = {
  pending: { to: "preparing", key: "vorders.next.preparing" },
  preparing: { to: "handed_to_carrier", key: "vorders.next.handed_to_carrier" },
  handed_to_carrier: { to: "out_for_delivery", key: "vorders.next.out_for_delivery" },
  out_for_delivery: { to: "delivered", key: "vorders.next.delivered" },
};

const PER_PAGE = 30;

export default function VendorOrdersPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const setFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value); else next.delete(key);
    next.delete("page"); // a new filter starts at page 1
    setSearchParams(next, { preventScrollReset: true });
  };
  // search: typed locally, sent once typing pauses (was one reload per keystroke)
  const [text, setText] = useState(loaderData.filters.q);
  useEffect(() => {
    if (text.trim() === loaderData.filters.q) return;
    const timer = window.setTimeout(() => setFilter("q", text.trim()), 350);
    return () => window.clearTimeout(timer);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const hrefFor = (p: number) => {
    const next = new URLSearchParams(searchParams);
    if (p > 1) next.set("page", String(p)); else next.delete("page");
    return `?${next.toString()}`;
  };

  const counts = loaderData.counts;
  // tabs: every status that has orders, plus the main ones always
  const tabs = [
    { key: "", label: t("vorders.all"), n: loaderData.allCount },
    ...GROUP_STATUSES
      .filter((s) => ALWAYS_TABS.includes(s) || (counts[s] ?? 0) > 0 || loaderData.filters.status === s)
      .map((s) => ({ key: s, label: t(`order.status_${s}`), n: counts[s] ?? 0 })),
  ];

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-text">{t("vendorOrders.title")}</h1>
          <p className="mt-1 text-xs text-text-muted">{t("vendorOrders.subtitle")}</p>
        </div>
        <input
          type="search"
          placeholder={t("vendorOrders.search")}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="h-11 w-full rounded-xl border border-border bg-surface px-3.5 text-sm text-text focus:border-primary focus:outline-none sm:w-80"
          aria-label={t("vendorOrders.search")}
        />
      </div>

      {/* status tabs with counts (scroll sideways on phones) */}
      <nav aria-label={t("vendorOrders.allStatuses")} className="-mx-3 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:px-0">
        <ul className="flex w-max gap-1 border-b border-border">
          {tabs.map((tab) => {
            const on = loaderData.filters.status === tab.key;
            return (
              <li key={tab.key || "all"}>
                <button
                  type="button"
                  onClick={() => setFilter("status", tab.key)}
                  aria-current={on ? "page" : undefined}
                  className={`-mb-px flex h-11 cursor-pointer items-center gap-2 border-b-2 px-3.5 text-sm font-extrabold whitespace-nowrap transition-colors ${
                    on ? "border-action text-text" : "border-transparent text-text-muted hover:text-text"
                  }`}
                >
                  {tab.label}
                  <span className={`num rounded-full px-2 py-px text-2xs font-extrabold ${
                    on ? "bg-action text-on-action" : tab.key === "pending" && tab.n > 0 ? "bg-surface-tint text-action" : "bg-surface-alt text-text-muted"
                  }`}>{tab.n}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      {loaderData.groups.length === 0 ? (
        <EmptyState title={t("vendorOrders.empty")} body={t("vendorOrders.pickupFeeNote")} />
      ) : (
        <div className="flex flex-col gap-2">
          <div className="hidden grid-cols-[130px_minmax(0,1.3fr)_80px_120px_150px_210px] gap-3 px-4 text-xs font-extrabold text-text-muted lg:grid">
            <span>{t("vorders.col.number")}</span>
            <span>{t("vorders.col.customer")}</span>
            <span>{t("order.pieces")}</span>
            <span>{t("order.vendorNet")}</span>
            <span>{t("vorders.col.status")}</span>
            <span />
          </div>
          <ul className="flex flex-col gap-2">
            {loaderData.groups.map((g: VendorGroup) => (
              <OrderRow
                key={g.id}
                group={g}
                items={loaderData.items.filter((it: ItemLine) => it.group_id === g.id)}
                docs={(loaderData.docs as DocLine[]).filter((d) => d.order_id === g.order.id)}
              />
            ))}
          </ul>
        </div>
      )}
      <p className="text-2xs text-text-faint">{t("vendorOrders.pickupFeeNote")}</p>
      <Pagination page={loaderData.page} total={loaderData.total} perPage={loaderData.perPage} hrefFor={hrefFor} />
    </div>
  );
}

type ItemLine = { id: string; group_id: string; product_name_ar: string; product_name_en: string; option_key: string; option_label_ar?: string | null; option_label_en?: string | null; bundle_name_ar?: string | null; bundle_name_en?: string | null; qty: number; line_total_piastres: number; coupon_discount_piastres: number };
type DocLine = { order_id: string; doc_type: string; copies: number; created_at: string };

const ALWAYS_TABS: readonly string[] = ["pending", "preparing", "handed_to_carrier", "delivered"];

/** One order: a compact row (or card on phones) that opens to its details. */
function OrderRow({ group: g, items, docs }: { group: VendorGroup; items: ItemLine[]; docs: DocLine[] }) {
  const { t, i18n } = useTranslation();
  const en = i18n.language?.startsWith("en");
  const money = (p: number) => formatPiastres(p, en ? "en" : "ar");
  const fetcher = useFetcher<typeof action>();
  const busy = fetcher.state !== "idle";
  const [open, setOpen] = useState(false);
  const pieces = items.reduce((s, it) => s + it.qty, 0);
  // 'delivered' is the vendor's step only when it ships the group itself (approved);
  // in platform-shipped groups the platform confirms delivery
  const vendorFinishes = g.shipping_mode === "vendor" && g.vendor_ship_status === "approved";
  const next = g.status === "cancelled" || (g.status === "out_for_delivery" && !vendorFinishes) ? undefined : NEXT_STEP[g.status];
  const shipBlocked = g.shipping_mode === "vendor" && g.vendor_ship_status !== "approved";
  const printQ = `?lang=${en ? "en" : "ar"}`;
  const date = new Date(g.order.created_at).toLocaleDateString(en ? "en-GB" : "ar-EG-u-nu-latn", { day: "numeric", month: "short" });
  const net = money(g.items_subtotal_piastres - g.discount_piastres);
  const pill = (
    <span className={`w-fit rounded-full px-2.5 py-0.5 text-xs font-extrabold ${ORDER_TONE[g.status] ?? "bg-surface-alt text-text-muted"}`}>
      {t(`order.status_${g.status}`)}
    </span>
  );
  const step = next ? (
    <fetcher.Form method="post" preventScrollReset className="contents">
      <input type="hidden" name="intent" value="status" />
      <input type="hidden" name="group_id" value={g.id} />
      <input type="hidden" name="status" value={next.to} />
      <button
        type="submit"
        disabled={busy || shipBlocked}
        title={shipBlocked ? t("vendorOrders.awaitingAdmin") : undefined}
        className="flex h-10 cursor-pointer items-center justify-center rounded-xl bg-action px-3.5 text-sm font-extrabold text-on-action hover:bg-action-hover disabled:cursor-not-allowed disabled:opacity-50 max-lg:w-full"
      >
        {t(next.key)}
      </button>
    </fetcher.Form>
  ) : null;
  const toggle = (
    <button
      type="button"
      onClick={() => setOpen((v) => !v)}
      aria-expanded={open}
      aria-label={t("vorders.details")}
      className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border text-text-muted hover:bg-surface-alt hover:text-text"
    >
      <ChevronDownIcon aria-hidden="true" className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
    </button>
  );

  return (
    <li className={`rounded-xl border bg-surface ${g.status === "pending" ? "border-action/30" : "border-border"}`}>
      {/* desktop row */}
      <div className="hidden grid-cols-[130px_minmax(0,1.3fr)_80px_120px_150px_210px] items-center gap-3 px-4 py-3 lg:grid">
        <div className="flex flex-col">
          <b className="num text-sm" dir="ltr">{g.order.number}</b>
          <span className="text-xs text-text-muted">{date}</span>
        </div>
        <span className="truncate text-sm text-text">{g.order.ship_name}</span>
        <span className="num text-sm">{pieces}</span>
        <b className="num text-sm">{net}</b>
        {pill}
        <div className="flex items-center justify-end gap-2">{step}{toggle}</div>
      </div>
      {/* phone card */}
      <div className="flex flex-col gap-2.5 p-3.5 lg:hidden">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col">
            <b className="num text-base" dir="ltr">{g.order.number}</b>
            <span className="truncate text-xs text-text-muted">{date} · {g.order.ship_name}</span>
          </div>
          {pill}
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-text-muted">{t("order.pieces")}: <b className="num text-text">{pieces}</b></span>
          <span className="text-text-muted">{t("order.vendorNet")}: <b className="num text-text">{net}</b></span>
        </div>
        <div className="flex items-center gap-2">{step ? <div className="flex-1">{step}</div> : <span className="flex-1" />}{toggle}</div>
      </div>

      {open ? (
        <div className="flex flex-col gap-3 border-t border-border bg-surface-alt/60 px-4 py-3.5">
          {g.shipping_mode === "vendor" ? (
            g.vendor_ship_status === "pending_admin" ? (
              <p role="status" className="rounded-lg bg-warning-soft px-3 py-2 text-xs font-bold text-warning-strong">{t("vendorOrders.awaitingAdmin")}</p>
            ) : g.vendor_ship_status === "rejected" ? (
              <p role="status" className="rounded-lg bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{t("vendorOrders.shipRejected")}</p>
            ) : g.vendor_ship_status === "approved" ? (
              <p role="status" className="rounded-lg bg-success-soft px-3 py-2 text-xs font-bold text-success-strong">{t("vendorOrders.shipApproved")}</p>
            ) : (
              <fetcher.Form method="post" preventScrollReset>
                <input type="hidden" name="intent" value="request_shipping" />
                <input type="hidden" name="group_id" value={g.id} />
                <Button type="submit" variant="outline" size="sm" disabled={busy}>{t("vendorOrders.requestShip")}</Button>
              </fetcher.Form>
            )
          ) : null}

          <ul className="flex flex-col divide-y divide-border text-sm">
            {items.map((it) => (
              <li key={it.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-bold text-text">
                  {en ? it.product_name_en : it.product_name_ar}
                  {(en ? it.option_label_en : it.option_label_ar) ? <span className="font-normal text-text-muted"> ({en ? it.option_label_en : it.option_label_ar})</span> : null}
                  <span className="ms-1 text-action">× {it.qty}</span>
                  <InBundle item={it} lang={en ? "en" : "ar"} />
                </span>
                <span className="num font-bold text-text-muted">
                  {money(it.line_total_piastres)}
                  {it.coupon_discount_piastres > 0 ? ` · −${money(it.coupon_discount_piastres)}` : ""}
                </span>
              </li>
            ))}
          </ul>

          {g.status === "cancelled" && g.cancel_reason ? (
            <p className="text-xs font-bold text-danger">{t("order.cancelReason")}: {g.cancel_reason}</p>
          ) : null}

          {next ? (
            <fetcher.Form method="post" preventScrollReset className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="intent" value="status" />
              <input type="hidden" name="group_id" value={g.id} />
              <input type="hidden" name="status" value={next.to} />
              <input
                name="note"
                placeholder={t("order.notePlaceholder")}
                className="h-10 min-w-48 flex-1 rounded-lg border border-border bg-surface px-3 text-sm text-text focus:border-primary focus:outline-none"
              />
              <Button type="submit" variant="outline" size="sm" disabled={busy || shipBlocked}>{t("vorders.withNote", { step: t(next.key) })}</Button>
            </fetcher.Form>
          ) : null}

          <div className="flex flex-wrap items-center gap-2">
            <a href={`/order/${encodeURIComponent(g.order.number)}/print/invoice_vendor${printQ}`} target="_blank" rel="noreferrer"
              className="flex h-9 items-center rounded-lg border border-border bg-surface px-3 text-xs font-extrabold text-text hover:border-action/40">
              {t("order.printInvoiceVendor")}
            </a>
            <a href={`/order/${encodeURIComponent(g.order.number)}/print/label_vendor${printQ}`} target="_blank" rel="noreferrer"
              className="flex h-9 items-center rounded-lg border border-border bg-surface px-3 text-xs font-extrabold text-text hover:border-action/40">
              {t("order.printLabelVendor")}
            </a>
          </div>
          {docs.length > 0 ? (
            <details>
              <summary className="cursor-pointer text-xs font-bold text-text">{t("vendorOrders.printHistory")} ({docs.length})</summary>
              <ul className="mt-1.5 flex flex-col gap-1 text-xs text-text-muted">
                {docs.slice(0, 8).map((d, i) => (
                  <li key={`${d.created_at}-${i}`} className="flex flex-wrap justify-between gap-2">
                    <span>{t(`order.doc_${d.doc_type}`)} × <span className="num">{d.copies}</span></span>
                    <span className="num">{new Date(d.created_at).toLocaleString(en ? "en-EG" : "ar-EG-u-nu-latn")}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}


/** H-06: friendly route error page (500s log a CORERR id; 403/404 keep their message) */
export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <VendorOrdersSkeleton />;
}
