import type { ReactNode } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Badge, EmptyState } from "~/components/ui";
import { Rating } from "~/components/ui/Rating";
import { Pagination } from "~/components/ui/Pagination";
import { BadgeStrip } from "~/components/achievements/BadgeStrip";
import { VendorCommissionEditor } from "~/components/admin/VendorCommissionEditor";
import type { StoreTab, StoreTabData } from "~/features/admin/vendor-store-tabs.server";
import { formatPiastres } from "~/lib/money";

const card = "min-w-0 rounded-2xl border border-border bg-surface p-4 shadow-1 sm:p-5";
const WITHDRAW_METHOD: Record<string, string> = { wallet: "wallet.methodWallet", bank: "wallet.methodBank", instapay: "wallet.methodInstapay" };
const WITHDRAW_STATUS: Record<string, string> = { pending: "wd.tabPending", approved: "wd.tabApproved", cancelled: "wd.tabCancelled" };

type Overview = Record<string, unknown> & {
  orders?: { total: number; completed: number; cancelled: number; pending: number };
  wallet?: { available?: number; pending?: number } | null;
  products?: Record<string, number>;
  rating?: { avg: number | null; count: number };
};

function useFormat(lang: string) {
  const money = (p: unknown) => formatPiastres(Number(p ?? 0), lang === "en" ? "en" : "ar");
  const date = (v: unknown) => (v ? new Date(String(v)).toLocaleDateString(lang === "en" ? "en-GB" : "ar-EG-u-nu-latn", { year: "numeric", month: "short", day: "numeric" }) : "—");
  return { money, date };
}

/** Tab bar under the store header. Keeps the page in one place; each tab is a link (?tab=). */
export function StoreTabNav({ tabs, active, base }: { tabs: StoreTab[]; active: StoreTab; base: string }) {
  const { t } = useTranslation();
  return (
    <nav className="sticky top-0 z-10 -mx-1 flex gap-1 overflow-x-auto rounded-xl border border-border bg-surface/95 p-1.5 shadow-1 backdrop-blur" aria-label={t("storeTabs.label")}>
      {tabs.map((key) => (
        <Link key={key} to={key === "overview" ? base : `${base}?tab=${key}`} preventScrollReset aria-current={active === key ? "page" : undefined}
          className={`shrink-0 rounded-lg px-3.5 py-2 text-sm font-bold transition-colors ${active === key ? "bg-action text-on-action" : "text-text-muted hover:bg-surface-tint hover:text-text"}`}>
          {t(`storeTabs.${key}`)}
        </Link>
      ))}
    </nav>
  );
}

function Row({ label, value, strong }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5 text-sm">
      <dt className="text-text-muted">{label}</dt>
      <dd className={`num ${strong ? "text-base font-black" : "font-bold"} text-text`} dir="ltr">{value}</dd>
    </div>
  );
}

function Block({ title, children, tone }: { title: string; children: ReactNode; tone?: "success" | "warning" | "danger" | "brand" }) {
  const bar = { success: "bg-success", warning: "bg-warning", danger: "bg-danger", brand: "bg-action" }[tone ?? "brand"];
  return (
    <section className={card}>
      <h2 className="mb-1 flex items-center gap-2 text-base font-extrabold text-text"><span aria-hidden="true" className={`h-4 w-1 rounded-full ${bar}`} />{title}</h2>
      <dl className="divide-y divide-border">{children}</dl>
    </section>
  );
}

/** Big money card used at the top of the finance tab. */
function Hero({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone: "success" | "warning" | "brand" }) {
  const styles = {
    success: "border-success/30 bg-success-soft text-success-strong",
    warning: "border-warning/40 bg-warning-soft text-warning-strong",
    brand: "border-action/25 bg-surface-tint text-action",
  }[tone];
  return (
    <div className={`min-w-0 rounded-2xl border p-4 sm:p-5 ${styles}`}>
      <dt className="text-sm font-extrabold">{label}</dt>
      <dd className="num mt-1 break-words text-2xl font-black sm:text-3xl" dir="ltr">{value}</dd>
      {hint ? <dd className="mt-1 text-xs font-semibold opacity-80">{hint}</dd> : null}
    </div>
  );
}

export function StoreFinanceTab({ data, lang, base, penalties }: {
  data: StoreTabData; lang: string; base: string;
  penalties: Array<{ id: string; amount_piastres: number; reason: string; status: string; created_at: string }>;
}) {
  const { t } = useTranslation();
  const { money, date } = useFormat(lang);
  const ov = (data.overview ?? {}) as Overview;
  const reduction = Number(ov.commission_reduction ?? 0);
  return (
    <div className="grid min-w-0 gap-4">
      <dl className="grid gap-3 sm:grid-cols-3">
        <Hero tone="success" label={t("users.fAvailable")} value={money(ov.wallet?.available)} hint={t("storeTabs.availableHint")} />
        <Hero tone="warning" label={t("users.fPending")} value={money(ov.wallet?.pending)} hint={t("users.fPendingHint")} />
        <Hero tone="brand" label={t("storeTabs.ourCommission")} value={money(ov.commission_piastres)} hint={t("storeTabs.ourCommissionHint")} />
      </dl>
      <div className="grid gap-4 lg:grid-cols-2">
        <Block title={t("storeTabs.salesBlock")} tone="success">
          <Row label={t("storeTabs.deliveredSales")} value={money(ov.gross_sales_piastres)} strong />
          <Row label={t("users.fEarnings")} value={money(ov.earnings_piastres)} />
          <Row label={t("users.fCommission")} value={money(ov.commission_piastres)} />
          <Row label={t("users.fRateNow")} value={`${Number(ov.commission_now ?? 0)}%`} />
          {reduction ? <Row label={t("storeTabs.rateReduction")} value={`-${reduction}%`} /> : null}
        </Block>
        <Block title={t("storeTabs.outBlock")} tone="danger">
          <Row label={t("users.fWithdrawn")} value={money(ov.withdrawn_piastres)} strong />
          <Row label={t("users.fWithdrawPending")} value={money(ov.withdrawals_pending_piastres)} />
          <Row label={t("users.fPenalties")} value={money(ov.penalties_piastres)} />
        </Block>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <section className={card}>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="text-base font-extrabold">{t("storeTabs.recentWithdrawals")}</h2>
            <Link to={`${base}?tab=withdrawals`} className="text-xs font-bold text-action hover:underline">{t("storeTabs.seeAll")}</Link>
          </div>
          <WithdrawalList rows={data.withdrawals} lang={lang} />
        </section>
        <section className={card}>
          <h2 className="mb-2 text-base font-extrabold">{t("vd.penalties")}</h2>
          {penalties.length ? <ul className="divide-y divide-border">
            {penalties.map((p) => <li key={p.id} className="grid gap-1 py-2 text-sm">
              <div className="flex flex-wrap justify-between gap-2"><strong className="num">{money(p.amount_piastres)}</strong><Badge tone="neutral">{t(`pen.status_${p.status}`)}</Badge></div>
              <p className="break-words text-xs text-text-muted">{p.reason} · {date(p.created_at)}</p>
            </li>)}
          </ul> : <p className="text-sm text-text-muted">{t("vd.none")}</p>}
        </section>
      </div>
    </div>
  );
}

function WithdrawalList({ rows, lang }: { rows: Array<Record<string, unknown>>; lang: string }) {
  const { t } = useTranslation();
  const { money, date } = useFormat(lang);
  if (!rows.length) return <p className="text-sm text-text-muted">{t("users.noWithdrawals")}</p>;
  return (
    <ul className="divide-y divide-border">
      {rows.map((w) => (
        <li key={String(w.id)} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
          <span className="num font-black" dir="ltr">{money(w.amount_piastres)}</span>
          <span className="text-xs text-text-muted">{t(WITHDRAW_METHOD[String(w.method)] ?? "wallet.method")}</span>
          <Badge tone={w.status === "approved" ? "success" : w.status === "cancelled" ? "neutral" : "warning"}>{t(WITHDRAW_STATUS[String(w.status)] ?? "wd.status")}</Badge>
          <span className="text-xs text-text-faint">{date(w.created_at)}</span>
        </li>
      ))}
    </ul>
  );
}

export function StoreWithdrawalsTab({ data, lang }: { data: StoreTabData; lang: string }) {
  const { t } = useTranslation();
  const { money, date } = useFormat(lang);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className={card}>
        <h2 className="mb-2 text-base font-extrabold">{t("users.withdrawalRequests")}</h2>
        <WithdrawalList rows={data.withdrawals} lang={lang} />
      </section>
      <section className={card}>
        <h2 className="mb-2 text-base font-extrabold">{t("users.ledger")}</h2>
        {data.transactions.length === 0 ? <p className="text-sm text-text-muted">{t("users.noTransactions")}</p> : (
          <ul className="divide-y divide-border">
            {data.transactions.map((x) => (
              <li key={String(x.id)} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block font-bold text-text">{t(`users.tx_${String(x.type)}`)}</span>
                  <span className="block truncate text-xs text-text-muted" dir="ltr">{String(x.reference ?? "")}</span>
                </span>
                <span className={`num font-black ${Number(x.amount_piastres) < 0 ? "text-danger" : "text-success-strong"}`} dir="ltr">{money(x.amount_piastres)}</span>
                <span className="text-xs text-text-faint">{date(x.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function StoreOrdersTab({ data, lang, base }: { data: StoreTabData; lang: string; base: string }) {
  const { t } = useTranslation();
  const { money, date } = useFormat(lang);
  if (!data.orders.length) return <section className={card}><EmptyState title={t("users.noOrders")} body="" /></section>;
  return (
    <section className={card}>
      <ul className="divide-y divide-border">
        {data.orders.map((o) => {
          const ord = o.orders as { number: string } | null;
          return (
            <li key={String(o.id)} className="grid grid-cols-2 items-center gap-2 py-3 text-sm sm:grid-cols-5">
              {ord ? <Link to={`/${lang}/admin/orders/${ord.number}`} className="num font-extrabold text-action hover:underline" dir="ltr">{ord.number}</Link> : <span>—</span>}
              <Badge className="w-fit" tone={o.status === "delivered" ? "success" : o.status === "cancelled" ? "danger" : "warning"}>{t(`order.status_${String(o.status)}`)}</Badge>
              <span><span className="text-xs text-text-muted">{t("users.netItems")} · </span><bdi className="num font-bold">{money(Number(o.items_subtotal_piastres) - Number(o.discount_piastres))}</bdi></span>
              <span><span className="text-xs text-text-muted">{t("users.commission")} · </span><bdi className="num">{money(o.commission_piastres)}</bdi></span>
              <time className="text-xs text-text-muted" dateTime={String(o.created_at)}>{date(o.created_at)}</time>
            </li>
          );
        })}
      </ul>
      <Pagination page={data.page} total={data.ordersTotal} perPage={data.perPage} hrefFor={(p) => `${base}?tab=orders${p > 1 ? `&page=${p}` : ""}`} />
    </section>
  );
}

export function StoreStatsTab({ data, lang, finance }: { data: StoreTabData; lang: string; finance: boolean }) {
  const { t } = useTranslation();
  const { money } = useFormat(lang);
  const ov = (data.overview ?? {}) as Overview;
  const p = ov.products ?? {};
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {finance && ov.orders ? <Block title={t("users.ordersBlock")} tone="success">
        <Row label={t("users.kpiOrders")} value={ov.orders.total} strong />
        <Row label={t("users.kpiCompleted")} value={ov.orders.completed} />
        <Row label={t("users.kpiPending")} value={ov.orders.pending} />
        <Row label={t("users.kpiCancelled")} value={ov.orders.cancelled} />
        <Row label={t("users.kpiDelivery")} value={ov.delivery_rate == null ? "—" : `${String(ov.delivery_rate)}%`} />
        <Row label={t("users.returns")} value={Number(ov.returns ?? 0)} />
        <Row label={t("users.kpiSales")} value={money(ov.gross_sales_piastres)} />
      </Block> : null}
      <Block title={t("users.catalogBlock")}>
        <Row label={t("vendorStates.status.approved")} value={p.approved ?? 0} strong />
        <Row label={t("vendorStates.status.pending")} value={p.pending ?? 0} />
        <Row label={t("vendorStates.status.draft")} value={p.draft ?? 0} />
        <Row label={t("vendorStates.status.rejected")} value={p.rejected ?? 0} />
        <Row label={t("users.rating")} value={ov.rating?.count ? (
          <span className="inline-flex items-center gap-1.5"><Rating value={ov.rating.avg ?? 0} size="sm" /><span className="num">{ov.rating.avg}</span><span className="text-text-muted">({ov.rating.count})</span></span>
        ) : "—"} />
      </Block>
    </div>
  );
}

/** The store's chosen categories as chips. */
export function StoreCategories({ names }: { names: string[] }) {
  const { t } = useTranslation();
  return (
    <section className={card}>
      <h2 className="mb-2 text-base font-extrabold">{t("storeTabs.categories")}</h2>
      {names.length ? <ul className="flex flex-wrap gap-2">
        {names.map((n) => <li key={n} className="rounded-full border border-action/25 bg-surface-tint px-3 py-1.5 text-sm font-bold text-action">{n}</li>)}
      </ul> : <p className="text-sm text-text-muted">{t("storeTabs.noCategories")}</p>}
    </section>
  );
}

/** Per-category commission (the original editor's fields), in the store page's card style. */
export function StoreCommission({ data, canEdit, collected, lang }: { data: StoreTabData; canEdit: boolean; collected: number | null; lang: string }) {
  const { t } = useTranslation();
  const { money } = useFormat(lang);
  if (!data.commissions) return null;
  return (
    <section className={card}>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <h2 className="text-base font-extrabold">{t("storeTabs.commissionByCategory")}</h2>
        {collected !== null ? <div className="rounded-xl border border-success/30 bg-success-soft px-3 py-2 text-success-strong">
          <span className="block text-xs font-bold">{t("storeTabs.collectedSoFar")}</span>
          <strong className="num text-lg font-black" dir="ltr">{money(collected)}</strong>
        </div> : null}
      </div>
      <VendorCommissionEditor data={data.commissions} canEdit={canEdit} bare />
    </section>
  );
}

export function StoreBadges({ data }: { data: StoreTabData }) {
  const { t } = useTranslation();
  return (
    <section className={card}>
      <h2 className="mb-2 text-base font-extrabold">{t("bd.title")}</h2>
      {data.badges.length ? <BadgeStrip badges={data.badges} max={10} /> : <p className="text-sm text-text-muted">{t("users.noBadges")}</p>}
    </section>
  );
}

export function StoreHistory({ rows, lang }: { rows: StoreTabData["history"]; lang: string }) {
  const { t } = useTranslation();
  const { date } = useFormat(lang);
  return (
    <section className={card}>
      <h2 className="mb-2 text-base font-extrabold">{t("storeTabs.history")}</h2>
      {rows.length ? <ul className="divide-y divide-border">
        {rows.map((r) => (
          <li key={r.id} className="grid gap-0.5 py-2.5 text-sm">
            <span className="font-bold">{t(r.field === "verification" ? "storeTabs.historyVerification" : "storeTabs.historyStatus")}:{" "}
              {r.from_value ? <>{t(`stores.historyValue.${r.from_value}`, { defaultValue: r.from_value })} ← </> : null}
              {t(`stores.historyValue.${r.to_value}`, { defaultValue: r.to_value })}</span>
            {r.reason ? <span className="break-words text-xs text-text-muted">{r.reason}</span> : null}
            <span className="text-xs text-text-faint">{date(r.created_at)}{r.actor_name ? ` · ${r.actor_name}` : ""}</span>
          </li>
        ))}
      </ul> : <p className="text-sm text-text-muted">{t("vd.none")}</p>}
    </section>
  );
}
