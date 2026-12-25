import { useState, type MouseEvent } from "react";
import { Form, Link, redirect, useFetcher, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import type { Route } from "./+types/vendors";
import { Badge, Button, EmptyState, Pagination } from "~/components/ui";
import { AlertIcon, DownloadIcon, FilterIcon, PlusIcon } from "~/components/ui/icons";
import { CreateUserDialog } from "~/components/admin/CreateUserDialog";
import {
  GraceMeter, ProductNote, ReminderButtons, ResultMessage, SensitiveStoreActions, StageBadge, StoreAvatar,
  StoreManagementLinks, storeCard, storeInput, storeLink, storePrimary,
} from "~/components/admin/StoreReviewUI";
import { PageHeader } from "~/components/layout/PageHeader";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { requirePanelAccess, requirePermission } from "~/lib/auth/guards";
import { requireLang } from "~/lib/lang.server";
import { formatPiastres } from "~/lib/money";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";
import { loadVendorStaff, syncStaffAttributionQuickly } from "~/lib/portal-link.server";
import { StaffTrail } from "~/components/admin/StaffTrail";
import { HugMatchLine } from "~/components/admin/HugMatchLine";
import { DayActivity, type DayActivityData } from "~/components/admin/DayActivity";
import { cairoToday } from "~/lib/cairo-day";
import { canSwitchInto, SwitchAccountButton } from "~/components/admin/SwitchAccountButton";
import { getI18n } from "~/lib/i18n/config";
import { createUserFromAdmin } from "~/features/admin/create-user.server";
import { handleStoreAction, storeAccess, vendorDirectory, type StoreActionResult } from "~/features/admin/vendor-stores.server";
import {
  MAX_VENDOR_SELECTION, REGISTRATION_STEPS, STORE_ACTIVITIES, STORE_PAGE_SIZE, STORE_SORTS, STORE_STAGES, STORE_VERIFICATION,
  directoryFilters, redactDirectory, registrationStep, reminderKind, storeDate, storeName, storeStage, vendorCsv, vendorSelection,
  type StoreDirectoryRow, type StoreLang,
} from "~/features/admin/vendor-stores";
import { AdminVendorsSkeleton } from "~/skeletons/admin/vendors";

const responseHeaders = { "Cache-Control": "private, no-store" };

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw redirect(`/${lang}/auth/login?error=db`);
  const viewer = await requirePanelAccess(client, lang, "admin", request);
  const url = new URL(request.url);
  const search = url.searchParams;
  const access = storeAccess(viewer);
  const exportMode = search.get("export");

  if (exportMode === "all" || exportMode === "selected") {
    const selected = vendorSelection(search.getAll("id"));
    if (exportMode === "selected" && selected.length === 0) throw new Response("Invalid selection", { status: 400 });
    const [report, i18n] = await Promise.all([
      vendorDirectory(client, { p_export: true, ...(exportMode === "selected" ? { p_ids: selected } : {}) }),
      getI18n(lang),
    ]);
    const listing = redactDirectory(report, access.finance);
    const keys = ["adminVendors.col.store", "vd.slug", "stores.governorate", "vd.phone", "vd.email",
      "stores.stageLabel", "stores.legacy", "stores.phaseTwoShort", "stores.graceEnd", "stores.published", "stores.registered"];
    if (listing.finance) keys.push("stores.orders", "stores.sales", "stores.commission");
    const rows = listing.rows.map((row) => [
      storeName(row, lang), row.slug, lang === "ar" ? row.governorate_ar : row.governorate_en, row.owner_phone, row.owner_email,
      i18n.t(row.status === "active" && !row.legacy_id && !row.selling ? "stores.stage.salesPaused" : `stores.stage.${storeStage(row)}`),
      row.legacy_id ? i18n.t("stores.legacy") : "",
      i18n.t(`stores.verification.${row.verification_status}`), row.grace_until?.slice(0, 10), row.published, row.created_at.slice(0, 10),
      ...(listing.finance ? [row.orders, (row.sales ?? 0) / 100, (row.commission ?? 0) / 100] : []),
    ]);
    return new Response(vendorCsv(keys.map((key) => i18n.t(key)), rows), { headers: {
      ...responseHeaders, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=stores.csv",
    } });
  }

  const n = Number(search.get("page"));
  const page = Number.isSafeInteger(n) ? Math.max(1, Math.min(n, 2_000_000_000)) : 1;
  // first, so the day's numbers and the employee filter already know a store that was just added
  await syncStaffAttributionQuickly(getSupabaseAdminClient());
  const today = cairoToday();
  const [report, { data: governorates, error }, activity] = await Promise.all([
    vendorDirectory(client, { p_filters: directoryFilters(search), p_page: page }),
    client.from("governorates").select("id, name_ar, name_en").order("sort"),
    client.rpc("fn_admin_day_activity", { p_kind: "vendors", p_day: directoryFilters(search).day || today }),
  ]);
  const ids = report.rows.map((r) => r.id);
  const [staff, extrasRes] = await Promise.all([
    loadVendorStaff(client, ids),
    // specialty + our commission per store (Private 2, item 33); a failure only hides them
    ids.length ? client.rpc("fn_admin_vendor_list_extras", { p_ids: ids }) : Promise.resolve({ data: [], error: null }),
  ]);
  const extras: Record<string, StoreExtras> = {};
  for (const e of ((extrasRes.error ? [] : extrasRes.data) ?? []) as Array<StoreExtras & { vendor_id: string }>) extras[e.vendor_id] = e;
  const listing = redactDirectory(report, access.finance);
  if (error) throw new Error(error.message);
  if (activity.error) throw new Error(activity.error.message);
  if (page > 1 && !listing.rows.length) {
    search.delete("page");
    throw redirect(url.pathname + url.search);
  }
  return {
    lang, listing, access, staff, extras, governorates: (governorates ?? []) as Array<{ id: number; name_ar: string; name_en: string }>,
    activity: activity.data as DayActivityData, today,
    filters: directoryFilters(search, listing.finance), page, now: Date.now(), supabaseUrl: process.env.SUPABASE_URL ?? "",
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw new Response("Service unavailable", { status: 503 });
  const viewer = await requirePanelAccess(client, lang, "admin", request);
  const form = await request.clone().formData();
  if (form.get("intent") === "create") {
    requirePermission(viewer, ["vendors.create", "users.create"]);
    form.set("role", "vendor");
    const siteUrl = (process.env.SITE_URL ?? new URL(request.url).origin).replace(/\/$/, "");
    return createUserFromAdmin(client, viewer, form, { lang, siteUrl });
  }
  return handleStoreAction(client, viewer, request);
}

interface StoreExtras {
  specialties: Array<{ name_ar: string; name_en: string }>;
  commission_min: number | null;
  commission_max: number | null;
}

/** Specialty chips + our commission (one rate, or the lowest-highest over its categories). */
function StoreFacts({ extras, lang }: { extras?: StoreExtras; lang: StoreLang }) {
  const { t } = useTranslation();
  if (!extras) return null;
  const pct = (n: number) => `${Number(n).toLocaleString(lang === "ar" ? "ar-EG-u-nu-latn" : "en-US", { maximumFractionDigits: 2 })}%`;
  const lo = extras.commission_min, hi = extras.commission_max;
  const rate = lo == null || hi == null ? null : Number(lo) === Number(hi) ? pct(lo) : `${pct(lo)} – ${pct(hi)}`;
  const names = extras.specialties.map((c) => (lang === "ar" ? c.name_ar : c.name_en) || c.name_ar);
  if (!names.length && !rate) return null;
  return <div className="mt-1 flex flex-wrap items-center gap-1">
    {names.slice(0, 3).map((n) => <span key={n} className="rounded-full bg-surface-tint px-2 py-0.5 text-2xs font-bold text-ink">{n}</span>)}
    {names.length > 3 ? <span className="text-2xs text-text-muted" title={names.slice(3).join("، ")}>+{names.length - 3}</span> : null}
    {rate ? <span className="num rounded-full bg-success-soft px-2 py-0.5 text-2xs font-bold text-success-strong" title={t("stores.commissionHint")}>{t("stores.commissionShort", { rate })}</span> : null}
  </div>;
}

function PhaseTwoLine({ row, now, lang }: { row: StoreDirectoryRow; now: number; lang: StoreLang }) {
  const { t } = useTranslation();
  const verified = row.verification_status === "verified";
  const expired = row.grace_until && Date.parse(row.grace_until) <= now;
  const documents = row.uploaded === 0 ? "noDocuments" : row.pending_documents ? "documentsPending" : row.uploaded === 1 ? "someDocuments" : "documentsUploaded";
  return <div className="flex min-w-0 flex-col gap-1">
    <strong className={verified ? "text-success-strong" : expired ? "text-danger" : "text-text"}>{t(`stores.verification.${row.verification_status}`)}</strong>
    {!verified ? <>
      <span className="text-xs text-text-muted">{t(`stores.${documents}`)}</span>
      {row.grace_until ? <GraceMeter start={row.grace_started_at} end={row.grace_until} now={now} lang={lang} />
        : <span className="text-xs text-text-muted">{t(row.status === "active" ? "stores.graceUnavailable" : "stores.graceWaiting")}</span>}
    </> : null}
  </div>;
}

export default function AdminVendors({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { lang, listing, filters, page, governorates, now, supabaseUrl, access, staff, extras, activity, today } = loaderData;
  const navigate = useNavigate();
  // the whole card opens the store; clicks on its own controls (checkbox, buttons, links) keep their job
  const openRow = (e: MouseEvent<HTMLElement>, to: string) => {
    if ((e.target as HTMLElement).closest("a, button, input, select, textarea, label, summary, [role=button]")) return;
    if (window.getSelection()?.toString()) return;
    if (e.ctrlKey || e.metaKey) { window.open(to, "_blank"); return; }
    navigate(to);
  };
  const { totals, rows, finance } = listing;
  const base = `/${lang}/admin/vendors`;
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [create, setCreate] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(Boolean(filters.q || filters.gov || filters.verify || filters.activity || filters.sort !== "new"));
  const bulk = useFetcher<StoreActionResult>();
  const money = (amount: number | undefined) => formatPiastres(amount ?? 0, lang);
  const filterKey = JSON.stringify(filters);
  function href(patch: Record<string, string | number>, reset = false) {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries({ ...(reset ? {} : filters), ...patch })) {
      if (value && !(key === "sort" && value === "new") && !(key === "page" && String(value) === "1")) search.set(key, String(value));
    }
    return search.size ? `${base}?${search}` : base;
  }
  function select(id: string) {
    setPicked((old) => old.includes(id) ? old.filter((entry) => entry !== id) : [...old, id]);
  }
  // light tinted cards like Hug: title and number centered, always one row (scrolls sideways on narrow screens)
  const kpis: Array<{ label: string; value: string | number; note?: string; tone: string }> = [
    { label: "all", value: totals.all, note: t("stores.recent", { count: totals.recent }), tone: "bg-surface-tint text-ink" },
    { label: "reviewQueue", value: totals.review, note: totals.legacy ? t("stores.reviewLegacyShort", { count: totals.legacy }) : undefined, tone: "bg-warning-soft text-warning-strong" },
    { label: "stage.active", value: totals.active, note: t("stores.activeNote"), tone: "bg-success-soft text-success-strong" },
    { label: "stage.draft", value: totals.draft, tone: "bg-surface-alt text-text" },
    { label: "published", value: totals.published, tone: "bg-info-soft text-info" },
    ...(finance ? [
      { label: "sales", value: money(totals.sales), tone: "bg-accent-soft/60 text-action" },
      { label: "commission", value: money(totals.commission), tone: "bg-success-soft text-success-strong" },
    ] : []),
  ];
  const kpiLinks: Record<string, string> = {
    all: base, reviewQueue: href({ stage: "review" }, true), "stage.active": href({ stage: "active" }, true), "stage.draft": href({ stage: "draft" }, true),
    published: href({ activity: "published", sort: "products" }, true), sales: href({ activity: "sales", sort: "sales" }, true), commission: href({ sort: "commission" }, true),
  };
  // Private 2 item 30: the cards overlap (old stores waiting for an ID review also sell),
  // so spell out how the total is made
  const otherStages = (["rejected", "suspended", "declined"] as const).filter((k) => totals[k] > 0);
  const columns = finance
    ? "min-[90rem]:grid-cols-[1.35fr_1.15fr_1.4fr_0.9fr_0.55fr_0.8fr_0.8fr_0.75fr_1fr]"
    : "min-[90rem]:grid-cols-[1.4fr_1.15fr_1.45fr_1fr_0.8fr_1fr]";
  const cells = finance
    ? ["store", "stageLabel", "phaseTwoShort", "products", "orders", "sales", "commission", "registered", "actions"]
    : ["store", "stageLabel", "phaseTwoShort", "products", "registered", "actions"];
  const chip = "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold sm:text-sm";
  const selection = new URLSearchParams({ export: "selected" });
  picked.forEach((id) => selection.append("id", id));

  return <div className="mx-auto flex w-full min-w-0 max-w-[1480px] flex-col gap-5">
    <PageHeader title={t("stores.title")} subtitle={t("stores.subtitle")} actions={
      <div className="flex flex-wrap gap-2">
        <a href={`${base}?export=all`} className={storeLink}><DownloadIcon />{t("stores.export")}</a>
        {access.create ? <Button className="min-h-10" onClick={() => setCreate(true)}><PlusIcon />{t("stores.add")}</Button> : null}
      </div>
    } />

    {totals.review > 0 ? <div className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-warning bg-warning-soft/45 p-4 text-warning-strong">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-warning text-ink"><AlertIcon className="size-5" /></span>
      <div className="min-w-0 flex-1 basis-46">
        <strong className="block text-lg font-extrabold">{t("stores.reviewCount", { count: totals.review })}</strong>
        <p className="text-sm">{t("stores.reviewIntro")}</p>
      </div>
      <Link className={storePrimary} to={href({ stage: "review" }, true)}>{t("stores.startReview")}</Link>
    </div> : null}

    <div className="flex flex-col gap-1.5">
      <div className="-mx-1 grid auto-cols-[minmax(7.25rem,1fr)] grid-flow-col gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
        {kpis.map((kpi) => <Link key={kpi.label} to={kpiLinks[kpi.label]!}
          className={`flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border border-black/5 px-2 py-2 text-center transition-shadow hover:shadow-2 ${kpi.tone}`}>
          <span className="w-full truncate text-2xs font-bold opacity-80 sm:text-xs">{t(`stores.${kpi.label}`)}</span>
          <strong className="num whitespace-nowrap text-lg font-black leading-tight sm:text-xl">{kpi.value}</strong>
          {kpi.note ? <span className="w-full truncate text-2xs opacity-75" title={kpi.note}>{kpi.note}</span> : null}
        </Link>)}
      </div>
      <p className="text-center text-xs text-text-muted">
        {t("stores.totalsExplain", { all: totals.all, active: totals.active, waiting: totals.review - (totals.legacy ?? 0), draft: totals.draft })}
        {otherStages.map((k) => ` + ${totals[k]} ${t(`stores.stage.${k}`)}`).join("")}
        {totals.legacy ? ` ${t("stores.totalsLegacy", { count: totals.legacy })}` : ""}
      </p>
    </div>

    <DayActivity kind="vendors" lang={lang} activity={activity} today={today} applied={Boolean(filters.day)} staff={filters.staff}
      hrefFor={(day, person) => href({ day, staff: person }, true)} clearHref={href({ day: "", staff: "" })} />

    <section className={`${storeCard} flex flex-col gap-3`} aria-label={t("stores.filters")}>
      <nav className="flex flex-wrap items-center gap-2" aria-label={t("stores.stageLabel")}>
        {STORE_STAGES.map((stage) => <Link key={stage} to={href({ stage })} aria-current={filters.stage === stage ? "true" : undefined}
          className={`${chip} ${filters.stage === stage ? "border-ink bg-ink text-white" : stage === "review" && totals.review ? "border-warning bg-warning-soft/60 text-warning-strong" : "border-border bg-surface text-text hover:border-action"}`}>
          {stage ? t(`stores.stage.${stage}`) : t("common.all")}
          <span className="rounded-full bg-text-faint/20 px-2 text-xs font-extrabold">{totals[stage || "all"]}</span>
        </Link>)}
      </nav>
      <button type="button" aria-expanded={filtersOpen} aria-controls="store-filter-fields" onClick={() => setFiltersOpen(!filtersOpen)}
        className="flex min-h-10 w-fit items-center gap-2 rounded-lg text-sm font-bold text-action lg:hidden"><FilterIcon />{t("stores.filters")}</button>
      <Form id="store-filter-fields" method="get" key={filterKey}
        className={`${filtersOpen ? "flex" : "hidden"} flex-wrap items-end gap-2 lg:flex [&>label]:min-w-[9rem] [&>label]:flex-[1_1_9rem] [&>label:first-of-type]:flex-[2_1_14rem]`}>
          <input type="hidden" name="stage" value={filters.stage} />
          {filters.day ? <input type="hidden" name="day" value={filters.day} /> : null}
          {filters.staff ? <input type="hidden" name="staff" value={filters.staff} /> : null}
          <label className="grid min-w-0 gap-1 text-xs font-bold text-text-muted">{t("common.search")}
            <input type="search" name="q" defaultValue={filters.q} placeholder={t("stores.search")} className={storeInput} maxLength={160} />
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-bold text-text-muted">{t("stores.phaseTwoShort")}
            <select name="verify" defaultValue={filters.verify} className={storeInput}>
              <option value="">{t("common.all")}</option>
              {STORE_VERIFICATION.map((key) => <option key={key} value={key}>{t(`stores.verification.${key}`)}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-bold text-text-muted">{t("stores.governorate")}
            <select name="gov" defaultValue={filters.gov} className={storeInput}><option value="">{t("common.all")}</option>
              {governorates.map((g) => <option key={g.id} value={g.id}>{lang === "ar" ? g.name_ar : g.name_en}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-bold text-text-muted">{t("stores.activity")}
            <select name="activity" defaultValue={filters.activity} className={storeInput}><option value="">{t("common.all")}</option>
              {STORE_ACTIVITIES.filter((key) => finance || key !== "sales").map((key) => <option key={key} value={key}>{t(`stores.activity.${key}`)}</option>)}
            </select>
          </label>
          <label className="grid min-w-0 gap-1 text-xs font-bold text-text-muted">{t("stores.sort")}
            <select name="sort" defaultValue={filters.sort} className={storeInput}>
              {STORE_SORTS.filter((key) => finance || !["sales", "commission", "orders"].includes(key)).map((key) =>
                <option key={key} value={key}>{t(`stores.sort.${key}`)}</option>)}
            </select>
          </label>
          <Button type="submit" className="min-h-10">{t("stores.apply")}</Button>
      </Form>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
        <span>{t("stores.showing", { shown: rows.length, total: listing.total })}</span>
        {Object.entries(filters).some(([key, val]) => key === "sort" ? val !== "new" : val) ? <Link className={storeLink} to={base}>{t("stores.clear")}</Link> : null}
      </div>
    </section>

    {picked.length ? <section className="flex min-w-0 flex-wrap items-center gap-3 rounded-xl bg-ink p-3 text-white" aria-label={t("stores.selected", { count: picked.length })}>
      <strong className="text-sm">{t("stores.selected", { count: picked.length })}</strong>
      {access.review || access.verify ? <ReminderButtons vendorIds={picked} /> : null}
      {access.verify ? <bulk.Form method="post" className="flex flex-wrap gap-2">
        <input type="hidden" name="intent" value="bulk_grace" />
        {picked.map((id) => <input key={id} type="hidden" name="vendorIds" value={id} />)}
        <span className="self-center text-sm">{t("stores.bulkGrace")}</span>
        <Button type="submit" name="days" value="30" variant="outline" size="sm" disabled={bulk.state !== "idle"}>{t("stores.extend30")}</Button>
        <Button type="submit" name="days" value="90" variant="outline" size="sm" disabled={bulk.state !== "idle"}>{t("stores.extend90")}</Button>
      </bulk.Form> : null}
      <a href={`${base}?${selection}`} className={storeLink}>{t("stores.exportSelected")}</a>
      <button type="button" onClick={() => setPicked([])} className="min-h-10 px-2 text-sm font-bold underline">{t("stores.clearSelected")}</button>
      <ResultMessage result={bulk.state === "idle" ? bulk.data : undefined} mode="bulk" />
    </section> : null}

    <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-surface" aria-label={t("stores.title")}>
      <div aria-hidden="true" className={`hidden gap-2 border-b border-border bg-surface-alt px-4 py-3 text-xs font-bold text-text-muted min-[90rem]:grid ${columns}`}>
        {cells.map((key) => <span key={key}>{t(key === "store" ? "adminVendors.col.store" : `stores.${key}`)}</span>)}
      </div>
      {!rows.length ? <div className="p-5"><EmptyState title={t("adminVendors.emptySearch")} body={t("adminVendors.emptySearchBody")} /></div> : null}
      {rows.map((row) => {
        const checked = picked.includes(row.id);
        const name = storeName(row, lang);
        const stage = storeStage(row);
        const step = registrationStep(row.onboarding_step);
        const detail = `${base}/${row.id}`;
        const reminder = reminderKind(row);
        const canRemind = reminder === "completion" ? access.review : reminder === "verification" && access.verify;
        const activeManagement = row.status === "active" || row.status === "suspended";
        const geo = lang === "ar" ? row.governorate_ar : row.governorate_en;
        const actionLabel = stage === "review" ? "reviewId" : reminder === "completion" ? "remindCompletion" : reminder === "verification" ? "remindVerification" : "details";
        const anchor = stage === "review" ? "#id-review" : reminder === "completion" ? "?tab=registration#registration" : reminder === "verification" ? "?tab=registration#verification" : "";
        return <article key={row.id} className="border-b border-border last:border-b-0">
          <div onClick={(e) => openRow(e, detail)} className={`cursor-pointer transition-colors hover:bg-surface-alt grid min-w-0 grid-cols-2 items-start gap-x-3 gap-y-3 px-3 py-4 text-sm sm:grid-cols-3 sm:px-4 min-[90rem]:items-center min-[90rem]:gap-2 ${columns} ${checked ? "bg-surface-tint" : ""}`}>
            <div className="col-span-full flex min-w-0 items-center gap-2 min-[90rem]:col-span-1">
              <input type="checkbox" className="size-4 shrink-0 accent-action" checked={checked}
                disabled={!checked && picked.length >= MAX_VENDOR_SELECTION} onChange={() => select(row.id)}
                aria-label={t("stores.selectStore", { name })} />
              <StoreAvatar name={name} path={row.logo_path} supabaseUrl={supabaseUrl} />
              <div className="flex min-w-0 flex-col">
                <Link to={detail} className="break-words text-[1.0625rem] font-extrabold leading-snug text-text hover:text-action hover:underline">{name}</Link>
                {geo ? <span className="text-xs text-text-muted">{geo}</span> : null}
                <StoreFacts extras={extras[row.id]} lang={lang} />
                <div className="mt-1 flex flex-col gap-1.5">
                  <HugMatchLine hug={staff[row.id]?.hug} approved={(row.status === "active" || row.status === "suspended") && row.id_status === "verified"} />
                  <StaffTrail staff={staff[row.id]} lang={lang} />
                </div>
              </div>
            </div>
            <div className="col-span-full flex min-w-0 flex-col items-start gap-1 sm:col-span-1">
              <StageBadge stage={stage} salesPaused={stage === "active" && !row.selling} />
              {row.hidden_from_listings ? <Badge tone="warning">{t("adminVendors.productsHidden")}</Badge> : null}
              {row.legacy_id ? <strong className="text-xs text-warning-strong">{t("stores.legacy")}</strong> :
                stage === "draft" ? <span className="text-xs text-text-muted">{t("stores.draftNote", { current: step, step: t(`vendorOnboarding.steps.${REGISTRATION_STEPS[step - 1]}`) })}</span> :
                stage === "review" ? <span className="text-xs text-text-muted">{t("stores.reviewNote")}</span> : null}
            </div>
            <div className="col-span-full min-w-0 sm:col-span-1"><PhaseTwoLine row={row} now={now} lang={lang} /></div>
            <div className="min-w-0">
              <strong>{t("stores.publishedCount", { count: row.published })}</strong>
              <ProductNote drafts={row.drafts} pending={row.pending_products} />
            </div>
            {finance ? [["orders", row.orders], ["sales", money(row.sales)], ["commission", money(row.commission)]].map(([key, value]) =>
              <div key={key} className="min-w-0">
                <span className="block text-xs text-text-muted min-[90rem]:hidden">{t(`stores.${key}`)}</span>
                <strong className="num break-words">{value}</strong>
              </div>) : null}
            <div className="text-xs text-text-muted"><span className="block min-[90rem]:hidden">{t("stores.registered")}</span>
              <time dateTime={row.created_at}>{storeDate(row.created_at, lang)}</time>
            </div>
            <div className="col-span-full flex flex-wrap gap-1.5 min-[90rem]:col-span-1">
              <button type="button" aria-expanded={open === row.id} aria-controls={`peek-${row.id}`} className={storeLink}
                onClick={() => setOpen(open === row.id ? null : row.id)}>{t(open === row.id ? "stores.hidePeek" : "stores.peek")}</button>
              <Link to={detail + anchor} className={stage === "review" ? storePrimary : storeLink}>{t(`stores.${actionLabel}`)}</Link>
              {access.switchInto && canSwitchInto(row.status) ? <SwitchAccountButton lang={lang} vendorId={row.id} name={name} logo={row.logo_path} supabaseUrl={supabaseUrl} /> : null}
            </div>
          </div>
          <div id={`peek-${row.id}`} hidden={open !== row.id}>
            {open === row.id ? <div className="grid gap-3 border-t border-border bg-surface-alt p-3 sm:p-4">
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
                {[
                  [t("stores.registrationSteps"), t("stores.stepCount", { count: row.submitted_at ? 5 : step - 1 })],
                  [t("stores.idPanel"), t(`stores.id.${row.id_status}`)],
                  [t("stores.graceEnd"), row.grace_until ? storeDate(row.grace_until, lang) : "—"],
                  [t("stores.products"), <>{t("stores.publishedCount", { count: row.published })}
                    <ProductNote drafts={row.drafts} pending={row.pending_products} /></>],
                  ...(finance ? [[t("stores.sales") + " · " + t("stores.commission"), `${money(row.sales)} · ${money(row.commission)}`]] : []),
                  [t("vd.level"), (lang === "ar" ? row.level_ar : row.level_en) ?? "—"],
                  [t("vd.email"), row.owner_email ?? "—"], [t("vd.phone"), row.owner_phone ?? "—"],
                ].map(([label, value]) => <div key={String(label)} className="min-w-0 rounded-lg border border-border bg-surface p-2.5">
                  <dt className="text-xs text-text-muted">{label}</dt><dd className="break-all text-sm font-bold">{value}</dd>
                </div>)}
              </dl>
              <HugMatchLine hug={staff[row.id]?.hug} approved={(row.status === "active" || row.status === "suspended") && row.id_status === "verified"} full />
              <StaffTrail staff={staff[row.id]} lang={lang} full />
              {canRemind ? <ReminderButtons vendorIds={[row.id]} title={t(reminder === "completion" ? "stores.remindCompletion" : "stores.remindVerification")} /> : null}
              <div className="flex flex-wrap gap-2">
                <StoreManagementLinks lang={lang} id={row.id} ownerId={row.owner_id} edit={access.edit} users={access.users} />
                {activeManagement ? <SensitiveStoreActions id={row.id} name={name} suspended={row.status === "suspended"}
                  hidden={row.hidden_from_listings} canSuspend={access.suspend} canPenalty={access.penalty} /> : null}
              </div>
            </div> : null}
          </div>
        </article>;
      })}
    </section>
    <Pagination page={page} total={listing.total} perPage={STORE_PAGE_SIZE} hrefFor={(next) => href({ page: next })} />
    {access.create ? <CreateUserDialog open={create} onClose={() => setCreate(false)} lang={lang} roles={["vendor"]}
      staffDefaults={[]} actionUrl={base} /> : null}
  </div>;
}

export function ErrorBoundary() { return <RouteErrorBoundary />; }
export function HydrateFallback() { return <AdminVendorsSkeleton />; }
