import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Route } from "./+types/dashboard";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { fetchVendorRow } from "~/features/vendor/api";
import { graceDaysLeft, isGraceActive } from "~/features/vendor/config";
import { formatPiastres } from "~/lib/money";
import { ChevronLeftIcon, PlusIcon, StoreIcon } from "~/components/ui/icons";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { MediaImg } from "~/components/catalog/MediaImg";
import { ViewableImage } from "~/components/catalog/ViewableImage";
import { AchievementIcon } from "~/components/achievements/AchievementIcon";
import { SellerAchievements, type MyAchievements } from "~/components/achievements/SellerAchievements";
import { LiveEventNotice, type DashboardCards, type LiveEvent } from "~/features/vendor/components/DashboardInsights";
import type { VendorAnalyticsData } from "~/features/vendor/components/VendorAnalytics";
import { checkStoreImage, useImageSize } from "~/features/vendor/components/StoreImageSize";
import { VendorDashboardSkeleton } from "~/skeletons/vendor/dashboard";
import { ORDER_TONE } from "~/features/vendor/order-tones";

/**
 * Seller home: the store as buyers see it (cover, logo, level beside the
 * name), a calm verification notice, the tasks waiting for the seller, one
 * sales block, product status in one bar, latest orders and best sellers.
 * Full analytics and stock insights live on the reports page.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) {
    throw Response.redirect(new URL(`/${lang}/auth/login?error=db`, request.url).toString(), 302);
  }
  const viewer = await requirePanelAccess(client, lang, "vendor", request);
  const vendor = await fetchVendorRow(client, viewer.user.id);
  if (!vendor) {
    throw Response.redirect(new URL(`/${lang}/vendor/onboarding`, request.url).toString(), 302);
  }

  const asked = Number(new URL(request.url).searchParams.get("days"));
  const days = [7, 30, 90].includes(asked) ? asked : 30;
  const [{ data: statusRows }, { data: achievements }, { data: cards }, { data: events }, { data: analytics }, { data: orderCounts }, { data: recentPage }] = await Promise.all([
    client.from("products").select("status").eq("vendor_id", vendor.id).is("deleted_at", null),
    client.rpc("fn_my_achievements"),
    client.rpc("fn_vendor_dashboard_cards", { p_low_stock: 5, p_unsold_days: 10 }),
    client.rpc("fn_vendor_event_overview"),
    client.rpc("fn_vendor_analytics", { p_days: days }),
    client.rpc("fn_vendor_order_counts"),
    client.rpc("fn_vendor_orders_page", { p_status: null, p_q: null, p_page: 1, p_per_page: 5 }),
  ]);

  const counts = { draft: 0, pending: 0, approved: 0, rejected: 0 };
  for (const row of statusRows ?? []) {
    if (row.status in counts) counts[row.status as keyof typeof counts] += 1;
  }

  const ach = achievements as MyAchievements | null;
  const insights = cards as DashboardCards | null;
  const liveEvent = ((events ?? []) as Array<LiveEvent & { phase: string }>).find((e) => e.phase === "live") ?? null;
  const oc = orderCounts as { ok?: boolean; counts?: Record<string, number>; oldest_pending?: string | null } | null;
  type RecentGroup = { id: string; status: string; items_subtotal_piastres: number; discount_piastres: number; order: { number: string; ship_name: string; created_at: string } };
  const recent = ((recentPage as { ok?: boolean; groups?: RecentGroup[] } | null)?.groups ?? []).map((g) => ({
    id: g.id, status: g.status, number: g.order.number, name: g.order.ship_name,
    net: g.items_subtotal_piastres - g.discount_piastres,
  }));
  return {
    lang, vendor, counts, total: (statusRows ?? []).length, days,
    achievements: ach?.ok ? ach : null,
    insights: insights?.ok ? insights : null, liveEvent,
    analytics: (analytics as VendorAnalyticsData | null)?.ok ? (analytics as VendorAnalyticsData) : null,
    pendingOrders: oc?.counts?.pending ?? 0, oldestPending: oc?.oldest_pending ?? null,
    recent,
  };
}

type Data = Route.ComponentProps["loaderData"];

const card = "rounded-2xl border border-border bg-surface";

export default function VendorDashboard({ loaderData }: Route.ComponentProps) {
  const { lang } = loaderData;

  return (
    <div className="mx-auto flex w-full max-w-[1120px] flex-col gap-5">
      <StoreHeader data={loaderData} />
      {loaderData.liveEvent ? <LiveEventNotice event={loaderData.liveEvent} lang={lang === "en" ? "en" : "ar"} /> : null}
      <div className="grid gap-5 lg:grid-cols-12">
        <Tasks data={loaderData} className="lg:col-span-5" />
        <Sales data={loaderData} className="lg:col-span-7" />
      </div>
      <ProductsBar data={loaderData} />
      <div className="grid gap-5 lg:grid-cols-12">
        <RecentOrders data={loaderData} className="lg:col-span-7" />
        <BestSellers data={loaderData} className="lg:col-span-5" />
      </div>
    </div>
  );
}

/* ---------- store header: cover, logo, name + level, verification ---------- */

function StoreHeader({ data }: { data: Data }) {
  const { t } = useTranslation();
  const { lang, vendor } = data;
  const name = (lang === "en" ? vendor.store_name_en : vendor.store_name_ar) || vendor.store_name_ar;
  const coverSize = useImageSize(vendor.banner_path);
  const coverOff = coverSize ? checkStoreImage("cover", coverSize.w, coverSize.h) !== "ok" : false;
  const statusTone: Record<string, string> = {
    active: "bg-success", pending: "bg-featured", draft: "bg-border-strong",
    rejected: "bg-danger", declined: "bg-danger", suspended: "bg-danger",
  };

  return (
    <section className={card}>
      <div className="relative aspect-[4/1] overflow-hidden rounded-t-2xl bg-surface-tint">
        {vendor.banner_path ? (
          <ViewableImage path={vendor.banner_path} alt={name} label={t("storeImg.cover")} className="block size-full">
            <MediaImg path={vendor.banner_path} alt="" width={1600} height={400} eager sizes="(min-width: 1024px) 1120px, 100vw" className="size-full" />
          </ViewableImage>
        ) : (
          <Link to={`/${lang}/vendor/store`} className="flex size-full items-center justify-center text-sm font-extrabold text-action hover:underline">
            {t("vhome.addCover")}
          </Link>
        )}
        {coverOff ? (
          <Link to={`/${lang}/vendor/store`} className="absolute start-3 top-3 z-[2] flex items-center gap-1.5 rounded-full border border-warning/40 bg-warning-soft px-3 py-1 text-xs font-extrabold text-warning-strong">
            <span aria-hidden="true" className="size-2 rounded-full bg-featured" />
            {t("vhome.coverOff")}
          </Link>
        ) : null}
        {vendor.banner_path ? (
          <Link to={`/${lang}/vendor/store`} className="absolute end-3 top-3 z-[2] rounded-full bg-white/90 px-3 py-1 text-xs font-extrabold text-text hover:bg-white">
            {t("vhome.changeCover")}
          </Link>
        ) : null}
      </div>

      <div className="flex flex-wrap items-end gap-4 px-4 pb-4 sm:px-6">
        <ViewableImage path={vendor.logo_path} alt={name} label={t("storeImg.logo")} className="relative z-[3] -mt-10 shrink-0 rounded-[22px] sm:-mt-12">
          {vendor.logo_path ? (
            <MediaImg path={vendor.logo_path} alt={t("storeImg.logo")} width={96} height={96} className="size-20 rounded-[22px] border-4 border-surface bg-surface shadow-2 sm:size-24" />
          ) : (
            <span className="relative z-[3] -mt-10 flex size-20 items-center justify-center rounded-[22px] border-4 border-surface bg-surface-tint text-action shadow-2 sm:-mt-12 sm:size-24">
              <StoreIcon aria-hidden="true" className="size-8" />
            </span>
          )}
        </ViewableImage>
        <div className="flex min-w-60 flex-1 flex-col gap-1 pt-3">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-black text-text sm:text-2xl">{name}</h1>
            {data.achievements?.level ? <LevelChip data={data.achievements} lang={lang} /> : null}
            <span className="flex items-center gap-1.5 text-xs font-extrabold text-text-muted">
              <span aria-hidden="true" className={`size-2 rounded-full ${statusTone[vendor.status] ?? "bg-border-strong"}`} />
              {t(`vendorStates.status.${vendor.status}`)}
            </span>
          </div>
          <Link to={`/${lang}/store/${encodeURIComponent(vendor.slug)}`} className="w-fit text-sm text-text-muted hover:text-action">
<bdi dir="ltr">etsawaa.com/store/{vendor.slug}</bdi>
          </Link>
        </div>
        <div className="flex flex-wrap gap-2 pt-3">
          <Link to={`/${lang}/store/${encodeURIComponent(vendor.slug)}`} className="flex h-11 items-center rounded-xl border border-border-strong px-4 text-sm font-extrabold text-text hover:bg-surface-alt">
            {t("vhome.viewStore")}
          </Link>
          {vendor.status === "pending" ? (
            <span title={t("vendor.products.underReviewNote")} className="flex h-11 cursor-not-allowed items-center gap-1.5 rounded-xl bg-action/40 px-4 text-sm font-extrabold text-on-action">
              <PlusIcon aria-hidden="true" className="size-4" />{t("vendor.products.new")}
            </span>
          ) : (
            <Link to={`/${lang}/vendor/products/new`} className="flex h-11 items-center gap-1.5 rounded-xl bg-action px-4 text-sm font-extrabold text-on-action hover:bg-action-hover">
              <PlusIcon aria-hidden="true" className="size-4" />{t("vendor.products.new")}
            </Link>
          )}
        </div>
      </div>

      <VerificationStrip data={data} />
    </section>
  );
}

/** Level beside the store name; a click shows the level, rewards and next goals. */
function LevelChip({ data, lang }: { data: MyAchievements; lang: string }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);
  const level = data.level!;
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-action/25 bg-surface-tint pe-3 ps-1 text-xs font-extrabold text-ink hover:border-action/50"
      >
        <AchievementIcon icon={level.icon} color={level.color} size="xs" />
        {lang === "en" ? level.name_en : level.name_ar}
      </button>
      {open ? (
        <div className="absolute start-0 top-10 z-20 flex w-[min(360px,85vw)] flex-col gap-2 rounded-2xl border border-border bg-surface p-1.5 shadow-[0_12px_32px_rgba(38,33,31,0.16)]">
          <SellerAchievements data={data} />
          <Link to={`/${lang}/vendor/levels`} className="px-3 pb-2 text-xs font-extrabold text-action hover:underline">
            {t("vhome.allLevels")}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/** Calm notice while the grace period runs; turns red in the last 7 days. */
function VerificationStrip({ data }: { data: Data }) {
  const { t, i18n } = useTranslation();
  const v = data.vendor;
  if (v.status !== "active" || v.verification_status === "verified" || !isGraceActive(v)) return null;
  const days = graceDaysLeft(v);
  const urgent = days <= 7;
  const pct = Math.min(100, Math.round((days / 90) * 100));
  const date = v.grace_until
    ? new Date(v.grace_until).toLocaleDateString(i18n.language?.startsWith("en") ? "en-GB" : "ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" })
    : "";
  const ring = urgent ? "var(--color-danger)" : "var(--color-featured)";
  return (
    <div className={`mx-4 mb-4 flex flex-wrap items-center gap-3.5 rounded-xl border px-3.5 py-3 sm:mx-6 ${urgent ? "border-danger/30 bg-danger-soft" : "border-warning/40 bg-warning-soft"}`}>
      <span
        aria-hidden="true"
        className="flex size-12 shrink-0 items-center justify-center rounded-full"
        style={{ background: `conic-gradient(${ring} 0 ${pct}%, color-mix(in srgb, ${ring} 22%, transparent) ${pct}% 100%)` }}
      >
        <span className={`num flex size-9 items-center justify-center rounded-full text-sm font-black ${urgent ? "bg-danger-soft text-danger" : "bg-warning-soft text-warning-strong"}`}>{days}</span>
      </span>
      <div className="flex min-w-52 flex-1 flex-col gap-0.5">
        <b className="text-sm font-black text-text">{t("vhome.verifyBy", { date })}</b>
        <span className="text-xs text-text-muted">{t("vhome.verifyBody", { days })}</span>
      </div>
      <Link to={`/${data.lang}/vendor/verification`} className={`flex h-10 items-center rounded-xl px-4 text-sm font-extrabold text-white ${urgent ? "bg-danger hover:opacity-90" : "bg-ink hover:opacity-90"}`}>
        {t("vhome.startVerify")}
      </Link>
    </div>
  );
}

/* ---------- tasks ---------- */

function since(iso: string, lang: string) {
  const ms = Date.now() - new Date(iso).getTime();
  const rtf = new Intl.RelativeTimeFormat(lang === "en" ? "en" : "ar", { numeric: "auto" });
  const h = Math.round(ms / 3_600_000);
  if (h < 1) return rtf.format(-Math.max(1, Math.round(ms / 60_000)), "minute");
  if (h < 24) return rtf.format(-h, "hour");
  return rtf.format(-Math.round(h / 24), "day");
}

function Tasks({ data, className = "" }: { data: Data; className?: string }) {
  const { t } = useTranslation();
  const { lang } = data;
  const base = `/${lang}/vendor`;
  const rows: Array<{ n: number; tone: string; title: string; sub?: string; to: string }> = [];
  if (data.pendingOrders > 0) rows.push({
    n: data.pendingOrders, tone: "text-action", title: t("vhome.task.orders"),
    sub: data.oldestPending ? t("vhome.task.ordersOldest", { time: since(data.oldestPending, lang) }) : undefined,
    to: `${base}/orders?status=pending`,
  });
  if (data.counts.rejected > 0) rows.push({ n: data.counts.rejected, tone: "text-warning-strong", title: t("vhome.task.changes"), to: `${base}/products?status=rejected` });
  if ((data.insights?.low_stock_total ?? 0) > 0) rows.push({
    n: data.insights!.low_stock_total, tone: "text-text", title: t("vhome.task.lowStock"),
    sub: t("vhome.task.lowStockSub", { n: data.insights!.low_threshold }), to: `${base}/reports?tab=stock`,
  });
  if ((data.insights?.unsold_total ?? 0) > 0) rows.push({
    n: data.insights!.unsold_total, tone: "text-text", title: t("vhome.task.unsold", { days: data.insights!.unsold_days }), to: `${base}/reports?tab=stock`,
  });
  if (data.total === 0 && data.vendor.status !== "pending") rows.push({ n: 0, tone: "text-action", title: t("vendor.dash.emptyTitle"), sub: t("vendor.dash.emptyBody"), to: `${base}/products/new` });

  return (
    <section className={`${card} flex flex-col p-4 sm:p-5 ${className}`}>
      <h2 className="text-base font-black text-text">{t("vhome.tasks")}</h2>
      {rows.length ? (
        <>
          <p className="mb-2 text-xs text-text-muted">{t("vhome.tasksHint")}</p>
          <ul className="flex flex-col">
            {rows.map((r) => (
              <li key={r.title}>
                <Link to={r.to} className="flex items-center gap-3 rounded-lg border-t border-border/70 px-2 py-3 hover:bg-surface-tint">
                  <b className={`num w-10 shrink-0 text-center text-2xl font-black ${r.tone}`}>{r.n > 0 ? r.n : <PlusIcon aria-hidden="true" className="mx-auto size-6" />}</b>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <b className="text-sm font-extrabold text-text">{r.title}</b>
                    {r.sub ? <span className="text-xs text-text-muted">{r.sub}</span> : null}
                  </span>
                  <ChevronLeftIcon aria-hidden="true" className="size-4 shrink-0 text-text-faint ltr:rotate-180" />
                </Link>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p className="mt-2 rounded-xl bg-surface-alt px-4 py-6 text-center text-sm font-bold text-text-muted">{t("vhome.noTasks")}</p>
      )}
    </section>
  );
}

/* ---------- sales ---------- */

function Sales({ data, className = "" }: { data: Data; className?: string }) {
  const { t } = useTranslation();
  const { lang } = data;
  const a = data.analytics;
  const money = (p: number) => formatPiastres(p, lang === "en" ? "en" : "ar");
  const series = a?.series ?? [];
  const max = Math.max(1, ...series.map((s) => s.revenue));
  const delta = a ? (a.kpi.revenue_prev > 0 ? Math.round(((a.kpi.revenue - a.kpi.revenue_prev) / a.kpi.revenue_prev) * 100) : null) : null;
  return (
    <section className={`${card} flex flex-col gap-3.5 p-4 sm:p-5 ${className}`}>
      <div className="flex items-center gap-2">
        <h2 className="text-base font-black text-text">{t("vhome.sales")}</h2>
        <div role="group" aria-label={t("vhome.period")} className="ms-auto flex rounded-xl bg-surface-alt p-1">
          {[7, 30, 90].map((d) => (
            <Link
              key={d}
              to={`?days=${d}`}
              preventScrollReset
              replace
              aria-current={data.days === d ? "true" : undefined}
              className={`num rounded-lg px-3 py-1 text-xs font-extrabold ${data.days === d ? "bg-surface text-text shadow-1" : "text-text-muted hover:text-text"}`}
            >
              {t(`vhome.d${d}`)}
            </Link>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-end gap-x-2.5 gap-y-1">
        <b className="num text-3xl font-black leading-none text-text sm:text-4xl">{money(a?.kpi.revenue ?? 0)}</b>
        <span className="pb-0.5 text-sm font-bold text-text-muted">{t("vhome.salesLabel")}</span>
        {delta !== null ? (
          <span className={`num ms-auto rounded-full px-2.5 py-0.5 text-xs font-extrabold ${delta >= 0 ? "bg-success-soft text-success-strong" : "bg-danger-soft text-danger"}`}>
            <bdi dir="ltr">{delta >= 0 ? "+" : ""}{delta}%</bdi> {t("vhome.vsPrev")}
          </span>
        ) : null}
      </div>
      <div aria-hidden="true" className="flex h-28 items-end gap-[3px] border-b border-border pb-0.5">
        {series.length ? series.map((s, i) => (
          <span
            key={s.day}
            className={`flex-1 rounded-t-[3px] ${i === series.length - 1 ? "bg-action" : "bg-action/25"}`}
            style={{ height: `${Math.max(2, Math.round((s.revenue / max) * 100))}%` }}
          />
        )) : null}
      </div>
      <div className="grid grid-cols-3 gap-2.5">
        <Stat label={t("vhome.orders")} value={a?.kpi.orders ?? 0} />
        <Stat label={t("vhome.units")} value={a?.kpi.units ?? 0} />
        <Stat label={t("vhome.views")} value={a?.kpi.views ?? 0} />
      </div>
      <Link to={`/${lang}/vendor/reports`} className="w-fit text-sm font-extrabold text-action hover:underline">{t("vhome.fullReports")}</Link>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <span className="text-xs text-text-muted">{label}</span>
      <b className="num block text-xl font-black text-text">{value.toLocaleString("en")}</b>
    </div>
  );
}

/* ---------- products in one bar ---------- */

function ProductsBar({ data }: { data: Data }) {
  const { t } = useTranslation();
  const base = `/${data.lang}/vendor/products`;
  const parts = [
    { key: "approved", n: data.counts.approved, color: "bg-success", label: t("vendor.dash.published") },
    { key: "pending", n: data.counts.pending, color: "bg-featured", label: t("vendor.dash.inReview") },
    { key: "draft", n: data.counts.draft, color: "bg-border-strong", label: t("vendor.dash.drafts") },
    { key: "rejected", n: data.counts.rejected, color: "bg-danger", label: t("vhome.needsChanges") },
  ];
  return (
    <section className={`${card} flex flex-col gap-3 p-4 sm:p-5`}>
      <div className="flex items-center gap-2.5">
        <h2 className="text-base font-black text-text">{t("vhome.products")}</h2>
        <span className="num text-sm text-text-muted">{t("vhome.productCount", { n: data.total })}</span>
        <Link to={base} className="ms-auto text-sm font-extrabold text-action hover:underline">{t("vhome.allProducts")}</Link>
      </div>
      <div aria-hidden="true" className="flex h-3 gap-0.5 overflow-hidden rounded-full bg-surface-alt">
        {parts.filter((p) => p.n > 0).map((p) => <span key={p.key} className={p.color} style={{ flex: p.n }} />)}
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {parts.map((p) => (
          <Link key={p.key} to={`${base}?status=${p.key}`} className="flex items-center gap-1.5 text-text hover:text-action">
            <span aria-hidden="true" className={`size-2.5 rounded-[3px] ${p.color}`} />
            {p.label} <b className="num">{p.n}</b>
          </Link>
        ))}
      </div>
    </section>
  );
}

/* ---------- latest orders + best sellers ---------- */


function RecentOrders({ data, className = "" }: { data: Data; className?: string }) {
  const { t } = useTranslation();
  const money = (p: number) => formatPiastres(p, data.lang === "en" ? "en" : "ar");
  return (
    <Panel title={t("vhome.recentOrders")} link={{ to: `/${data.lang}/vendor/orders`, label: t("vhome.allOrders") }} className={className}>
      {data.recent.length ? data.recent.map((o) => (
        <Link key={o.id} to={`/${data.lang}/vendor/orders?q=${encodeURIComponent(o.number)}`} className="flex items-center gap-3 border-t border-border/70 py-2.5 text-sm hover:bg-surface-tint">
          <b className="num w-24 shrink-0" dir="ltr">{o.number}</b>
          <span className="min-w-0 flex-1 truncate text-text-muted">{o.name}</span>
          <b className="num shrink-0 max-sm:hidden">{money(o.net)}</b>
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-extrabold ${ORDER_TONE[o.status] ?? "bg-surface-alt text-text-muted"}`}>{t(`order.status_${o.status}`)}</span>
        </Link>
      )) : <p className="py-6 text-center text-sm font-bold text-text-muted">{t("vhome.noOrders")}</p>}
    </Panel>
  );
}

function BestSellers({ data, className = "" }: { data: Data; className?: string }) {
  const { t } = useTranslation();
  const best = data.insights?.best ?? [];
  return (
    <Panel title={t("vhome.best")} className={className}>
      {best.length ? best.slice(0, 5).map((b, i) => (
        <Link key={b.product_id} to={`/${data.lang}/vendor/products/${b.product_id}/edit`} className="flex items-center gap-2.5 border-t border-border/70 py-2.5 text-sm hover:bg-surface-tint">
          <span className="num flex size-6 shrink-0 items-center justify-center rounded-md bg-surface-alt text-xs font-extrabold">{i + 1}</span>
          <span className="min-w-0 flex-1 truncate">{data.lang === "en" ? b.name_en : b.name_ar}</span>
          <b className="num shrink-0">{t("vhome.unitsSold", { n: b.units })}</b>
        </Link>
      )) : <p className="py-6 text-center text-sm font-bold text-text-muted">{t("vhome.noBest")}</p>}
    </Panel>
  );
}

function Panel({ title, link, className = "", children }: { title: string; link?: { to: string; label: string }; className?: string; children: ReactNode }) {
  return (
    <section className={`${card} p-4 sm:p-5 ${className}`}>
      <div className="mb-1.5 flex items-center">
        <h2 className="text-base font-black text-text">{title}</h2>
        {link ? <Link to={link.to} className="ms-auto text-sm font-extrabold text-action hover:underline">{link.label}</Link> : null}
      </div>
      {children}
    </section>
  );
}

/** H-06: friendly route error page (500s log a CORERR id; 403/404 keep their message) */
export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <VendorDashboardSkeleton />;
}
