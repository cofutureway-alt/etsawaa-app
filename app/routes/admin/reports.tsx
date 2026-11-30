import { data } from "react-router";
import type { Route } from "./+types/reports";
import { useTranslation } from "react-i18next";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { requireLang } from "~/lib/lang.server";
import { formatPiastres } from "~/lib/money";
import { Card, CardBody, CardHeader } from "~/components/ui";
import { DataTable } from "~/components/ui/DataTable";
import { Badge } from "~/components/ui/Badge";
import { ChartIcon, ReceiptIcon, UsersIcon } from "~/components/ui/icons";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { PageHeader } from "~/components/layout/PageHeader";
import { AdminReportsSkeleton } from "~/skeletons/admin/reports";


/**
 * A-03 — Reports (US §16.15): tab 1 period cards + charts; tab 2 all logs
 * (admin actions from audit_logs); tab 3 admin earnings. Totals reconcile
 * with wallet_transactions / payments by construction (same source queried).
 */

interface PeriodCards {
  net_sales: number; commission: number; vendors_signed: number;
  products_created: number; awaiting_withdrawals: number; orders_count: number;
}
interface DayPoint { day: string; sales: number; orders: number }
interface LogRow { id: number; action: string; entity: string; entity_id: string | null; actor_name: string | null; created_at: string }
interface Earn { commission: number; refund_clawback: number; penalties: number; adjustments: number }

const DAYS = 30;

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  const viewer = await requirePanelAccess(client, lang, "admin", request);
  // sales / earnings reports are the owner's eyes only
  if (viewer.profile.role !== "admin") throw new Response("Forbidden", { status: 403 });

  const [{ data: report, error: reportError }, logs] = await Promise.all([
    client.rpc("fn_admin_financial_report", { p_days: DAYS }),
    client.from("audit_logs").select("id, action, entity, entity_id, actor, created_at")
      .order("created_at", { ascending: false }).limit(200),
  ]);
  if (reportError || !report) throw new Error(reportError?.message ?? "Report unavailable");
  if (logs.error) throw new Error(logs.error.message);
  const cards = report.cards as PeriodCards;
  const earnAgg = report.earn as Earn;

  // actor names resolved separately (no embed — see root-cause note above)
  const logRaw = (logs.data ?? []) as unknown as Array<{
    id: number; action: string; entity: string; entity_id: string | null; actor: string | null; created_at: string;
  }>;
  const actorIds = [...new Set(logRaw.map((l) => l.actor).filter((a): a is string => !!a))];
  const { data: actorRows } = actorIds.length
    ? await client.from("profiles").select("id, full_name").in("id", actorIds)
    : { data: [] as Array<{ id: string; full_name: string }> | null };
  const actorName = new Map(((actorRows ?? []) as Array<{ id: string; full_name: string }>).map((p) => [p.id, p.full_name] as const));
  const logRows: LogRow[] = logRaw.map((l) => ({
    id: l.id,
    action: l.action,
    entity: l.entity,
    entity_id: l.entity_id,
    actor_name: l.actor ? actorName.get(l.actor) ?? null : null,
    created_at: l.created_at,
  }));

  return {
    lang,
    cards, earn: earnAgg,
    daily: report.daily as DayPoint[],
    logs: logRows,
  };
}

export default function AdminReports({ loaderData }: Route.ComponentProps) {
  const { t, i18n } = useTranslation();
  const en = i18n.language?.startsWith("en");
  const money = (p: number) => formatPiastres(p, en ? "en" : "ar");
  const c = loaderData.cards;
  const e = loaderData.earn;

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("rpt.title")}
        subtitle="مؤشرات الأداء التشغيلي والمالي لمنصة إتسوء مع سجل التدقيق والمطابقة الشاملة"
        actions={<Badge tone="featured" dot>{t("rpt.period30")}</Badge>}
      />

      <p className="text-sm text-text-muted">{t("rpt.periodHint")}</p>
      {/* Tab 1: 30-day Period KPI Cards */}
      <section aria-label={t("rpt.tabPeriod")} className="space-y-3">
        <h2 className="text-sm font-extrabold text-text flex items-center gap-2">
          <ChartIcon className="size-4 text-action" />
          <span>{t("rpt.period30")}</span>
        </h2>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {/* Net Sales */}
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1 transition-shadow hover:shadow-2">
            <p className="text-xs font-bold text-text-muted">{t("rpt.netSales")}</p>
            <p className="mt-1.5 text-lg font-black font-mono text-text tabular-nums" dir="ltr">
              {money(c.net_sales)}
            </p>
          </div>

          {/* Commission */}
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1 transition-shadow hover:shadow-2">
            <p className="text-xs font-bold text-text-muted">{t("rpt.commission")}</p>
            <p className="mt-1.5 text-lg font-black font-mono text-action tabular-nums" dir="ltr">
              {money(c.commission)}
            </p>
          </div>

          {/* Orders */}
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1 transition-shadow hover:shadow-2">
            <p className="text-xs font-bold text-text-muted">{t("rpt.orders")}</p>
            <p className="mt-1.5 text-lg font-black font-mono text-text tabular-nums" dir="ltr">
              {c.orders_count}
            </p>
          </div>

          {/* Vendors Signed */}
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1 transition-shadow hover:shadow-2">
            <p className="text-xs font-bold text-text-muted">{t("rpt.vendorsSigned")}</p>
            <p className="mt-1.5 text-lg font-black font-mono text-text tabular-nums" dir="ltr">
              {c.vendors_signed}
            </p>
          </div>

          {/* Products Created */}
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1 transition-shadow hover:shadow-2">
            <p className="text-xs font-bold text-text-muted">{t("rpt.productsCreated")}</p>
            <p className="mt-1.5 text-lg font-black font-mono text-text tabular-nums" dir="ltr">
              {c.products_created}
            </p>
          </div>

          {/* Awaiting Withdrawals */}
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1 transition-shadow hover:shadow-2">
            <p className="text-xs font-bold text-text-muted">{t("rpt.awaitingWd")}</p>
            <p className="mt-1.5 text-lg font-black font-mono text-danger tabular-nums" dir="ltr">
              {c.awaiting_withdrawals}
            </p>
          </div>
        </div>

        {/* Daily Sales Bar Chart */}
        <Card className="shadow-1">
          <CardHeader title={t("rpt.salesByDay")} />
          <CardBody>
            <div className="flex h-36 items-end gap-1 pt-4 pb-2 px-2" role="img" aria-label={t("rpt.salesByDay")}>
              {loaderData.daily.slice(-30).map((d) => {
                const max = Math.max(1, ...loaderData.daily.slice(-30).map((x) => x.sales));
                const heightPct = Math.max(4, Math.round((d.sales / max) * 100));
                return (
                  <div
                    key={d.day}
                    className="group relative flex-1 flex flex-col items-center justify-end h-full"
                  >
                    <div
                      className="w-full rounded-t bg-action/80 hover:bg-action transition-all cursor-pointer"
                      style={{ height: `${heightPct}%` }}
                    />
                    <div className="absolute -top-7 hidden group-hover:block z-10 whitespace-nowrap rounded bg-surface border border-border px-1.5 py-0.5 text-2xs font-mono font-bold shadow-2">
                      {d.day}: {money(d.sales)}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex justify-between border-t border-border/40 pt-2 text-2xs font-mono text-text-muted">
              <span>{loaderData.daily.slice(-30)[0]?.day ?? "—"}</span>
              <span>{loaderData.daily.slice(-30).slice(-1)[0]?.day ?? "—"}</span>
            </div>
          </CardBody>
        </Card>
      </section>

      {/* Tab 3: Admin Platform Earnings */}
      <section aria-label={t("rpt.tabEarnings")} className="space-y-3">
        <h2 className="text-sm font-extrabold text-text flex items-center gap-2">
          <ReceiptIcon className="size-4 text-action" />
          <span>{t("rpt.tabEarnings")}</span>
        </h2>

        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <p className="text-xs font-bold text-text-muted">{t("rpt.commission")}</p>
            <p className="mt-1 text-lg font-black font-mono text-action tabular-nums" dir="ltr">
              {money(e.commission)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <p className="text-xs font-bold text-text-muted">{t("rpt.clawbacks")}</p>
            <p className="mt-1 text-lg font-black font-mono text-warning tabular-nums" dir="ltr">
              {money(e.refund_clawback)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <p className="text-xs font-bold text-text-muted">{t("rpt.penalties")}</p>
            <p className="mt-1 text-lg font-black font-mono text-danger tabular-nums" dir="ltr">
              {money(e.penalties)}
            </p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-4 shadow-1">
            <p className="text-xs font-bold text-text-muted">{t("rpt.adjustments")}</p>
            <p className="mt-1 text-lg font-black font-mono text-info tabular-nums" dir="ltr">
              {money(e.adjustments)}
            </p>
          </div>
        </div>
      </section>

      {/* Tab 2: System Audit Logs */}
      <section aria-label={t("rpt.tabLogs")} className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-text flex items-center gap-2">
            <UsersIcon className="size-4 text-action" />
            <span>{t("rpt.tabLogs")}</span>
          </h2>
          <Badge tone="neutral">{loaderData.logs.length}</Badge>
        </div>

        <div className="rounded-lg border border-border bg-surface shadow-1 overflow-hidden p-2">
          <DataTable<LogRow>
            columns={[
              {
                key: "at",
                header: t("admin.logs.at"),
                render: (r) => (
                  <span dir="ltr" className="text-xs font-mono text-text-muted">
                    {new Date(r.created_at).toLocaleString(en ? "en-EG" : "ar-EG-u-nu-latn")}
                  </span>
                ),
                text: (r) => r.created_at,
              },
              {
                key: "actor",
                header: t("admin.logs.actor"),
                render: (r) => (
                  <span className="font-semibold text-text text-xs">
                    {r.actor_name ?? "—"}
                  </span>
                ),
                text: (r) => r.actor_name ?? "",
              },
              {
                key: "action",
                header: t("admin.logs.action"),
                render: (r) => (
                  <span
                    dir="ltr"
                    className="inline-block rounded-md bg-surface-tint px-2 py-0.5 font-mono text-xs font-bold text-text"
                  >
                    {r.action}
                  </span>
                ),
                text: (r) => r.action,
              },
              {
                key: "entity",
                header: t("admin.logs.entity"),
                render: (r) => (
                  <span dir="ltr" className="font-mono text-xs text-text-muted">
                    {r.entity}
                    {r.entity_id ? `#${r.entity_id.slice(0, 8)}` : ""}
                  </span>
                ),
                text: (r) => r.entity,
              },
            ]}
            rows={loaderData.logs}
            searchPlaceholder={t("admin.logs.search")}
            emptyTitle={t("admin.logs.empty")}
            emptyBody={t("admin.logs.hint")}
            rowKey={(r) => String(r.id)}
            cardTitle={(r) => <span dir="ltr">{r.action}</span>}
          />
        </div>
      </section>
    </div>
  );
}

/** H-06: friendly route error page (500s log a CORERR id; 403/404 keep their message) */
export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <AdminReportsSkeleton />;
}
