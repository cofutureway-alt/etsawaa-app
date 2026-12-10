import { useState } from "react";
import { data, Link } from "react-router";
import type { Route } from "./+types/reports";
import { useTranslation } from "react-i18next";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { requireLang } from "~/lib/lang.server";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { VendorReportsSkeleton } from "~/skeletons/vendor/reports";
import { VendorAnalytics, type VendorAnalyticsData } from "~/features/vendor/components/VendorAnalytics";
import { DashboardInsights, type DashboardCards } from "~/features/vendor/components/DashboardInsights";

/**
 * Seller → Reports and performance: how the store sells (fn_vendor_analytics:
 * sales vs the previous period, daily chart, best products, buyers' places,
 * service quality) and what needs attention (fn_vendor_dashboard_cards:
 * categories + commission, low stock, unsold items). The money statement for
 * a period lives in the wallet ("كشف حساب").
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  await requirePanelAccess(client, lang, "vendor", request);

  const url = new URL(request.url);
  const asked = Number(url.searchParams.get("days"));
  const days = [7, 30, 90].includes(asked) ? asked : 30;
  const [{ data: analytics }, { data: cards }] = await Promise.all([
    client.rpc("fn_vendor_analytics", { p_days: days }),
    client.rpc("fn_vendor_dashboard_cards", { p_low_stock: 5, p_unsold_days: 10 }),
  ]);
  return {
    lang,
    tab: url.searchParams.get("tab") === "stock" ? "stock" : "sales",
    analytics: (analytics as VendorAnalyticsData | null)?.ok ? (analytics as VendorAnalyticsData) : null,
    insights: (cards as DashboardCards | null)?.ok ? (cards as DashboardCards) : null,
    supabaseUrl: process.env.SUPABASE_URL ?? "",
  };
}

export default function ReportPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const lang = loaderData.lang === "en" ? "en" : "ar";
  const [tab, setTab] = useState<"sales" | "stock">(loaderData.tab as "sales" | "stock");
  const attention = (loaderData.insights?.low_stock_total ?? 0) + (loaderData.insights?.unsold_total ?? 0);

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-text">{t("vendorNav.reports")}</h1>
          <p className="mt-1 text-xs text-text-muted">{t("vreport.subtitle")}</p>
        </div>
        <Link to={`/${loaderData.lang}/vendor/wallet?tab=statement`} className="text-sm font-extrabold text-action hover:underline">
          {t("vreport.statementLink")}
        </Link>
      </div>

      <nav className="-mx-3 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:px-0" aria-label={t("vendorNav.reports")}>
        <ul className="flex w-max gap-1 border-b border-border">
          {([["sales", t("vreport.tab.sales"), 0], ["stock", t("vreport.tab.stock"), attention]] as const).map(([key, label, n]) => (
            <li key={key}>
              <button type="button" aria-current={tab === key ? "page" : undefined} onClick={() => setTab(key)}
                className={`-mb-px flex h-11 cursor-pointer items-center gap-2 whitespace-nowrap border-b-2 px-3.5 text-sm font-extrabold ${tab === key ? "border-action text-text" : "border-transparent text-text-muted hover:text-text"}`}>
                {label}
                {n > 0 ? <span className="num rounded-full bg-warning-soft px-2 text-2xs text-warning-strong">{n}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {tab === "sales" ? (
        loaderData.analytics
          ? <VendorAnalytics data={loaderData.analytics} lang={lang} supabaseUrl={loaderData.supabaseUrl} />
          : <p className="rounded-2xl border border-border bg-surface px-4 py-10 text-center text-sm font-bold text-text-muted">{t("report.empty")}</p>
      ) : (
        loaderData.insights
          ? <DashboardInsights cards={loaderData.insights} lang={lang} supabaseUrl={loaderData.supabaseUrl} />
          : <p className="rounded-2xl border border-border bg-surface px-4 py-10 text-center text-sm font-bold text-text-muted">{t("report.empty")}</p>
      )}
    </div>
  );
}

/** H-06: friendly route error page (500s log a CORERR id; 403/404 keep their message) */
export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <VendorReportsSkeleton />;
}
