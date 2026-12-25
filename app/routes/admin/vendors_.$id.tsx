import { canSwitchInto, SwitchAccountButton } from "~/components/admin/SwitchAccountButton";
import { data, Link, useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import type { Route } from "./+types/vendors_.$id";
import { Badge, Button, Rating } from "~/components/ui";
import { CheckIcon, ChevronLeftIcon, CopyIcon, MessageCircleIcon, PhoneIcon } from "~/components/ui/icons";
import { useState } from "react";
import {
  ProductNote, ResultMessage, SensitiveStoreActions, StageBadge, StoreAvatar, StoreManagementLinks, storeCard, storeInput, storeLink, storePrimary,
} from "~/components/admin/StoreReviewUI";
import { NationalIdPanel, RegistrationPanel, VerificationPanel, type StoreDocument } from "~/components/admin/VendorStorePanels";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { getSupabaseAdminClient } from "~/lib/supabase/admin";
import { loadVendorStaff, syncStaffAttributionQuickly } from "~/lib/portal-link.server";
import { StaffTrail } from "~/components/admin/StaffTrail";
import { HugMatchLine } from "~/components/admin/HugMatchLine";
import { loadStoreTab, storeTabs } from "~/features/admin/vendor-store-tabs.server";
import { saveVendorCommission } from "~/features/admin/commission.server";
import { StoreBadges, StoreCategories, StoreCommission, StoreFinanceTab, StoreHistory, StoreOrdersTab, StoreStatsTab, StoreTabNav, StoreWithdrawalsTab } from "~/components/admin/StoreTabs";
import { requirePanelAccess, requirePermission } from "~/lib/auth/guards";
import { requireLang } from "~/lib/lang.server";
import { formatPiastres } from "~/lib/money";
import { normalizeEgyptianPhone } from "~/lib/phone";
import { handleStoreAction, storeAccess, storeDatabaseError, type StoreActionResult } from "~/features/admin/vendor-stores.server";
import { registrationStep, reminderKind, selectCurrentId, storeDate, storeName, storeStage, uuid } from "~/features/admin/vendor-stores";
import type { VendorStatus } from "~/features/vendor/config";
import { MediaImage } from "~/features/media/components/media-ui";
import { ViewableImage } from "~/components/catalog/ViewableImage";
import { AdminVendorDetailSkeleton } from "~/skeletons/admin/vendor-detail";

type Bilingual = { name_ar: string; name_en: string };
type Level = Bilingual & { id: string; rewards: { commission_percent?: number } | null };
type Penalty = { id: string; amount_piastres: number; reason: string; status: string; created_at: string };
type Ad = { id: string; source: string; status: string; started_at: string; ends_at: string; impressions: number; clicks: number; ad_packages: Bilingual | null };
type TimelineEntry = { id: string; action: string; created_at: string; status?: VendorStatus; reason?: string; grace_until?: string };
interface Summary {
  finance: boolean;
  id_verified: boolean;
  products: Record<string, number>;
  rating_avg: number | null;
  rating_count: number;
  owner: { email: string | null; phone: string | null; full_name: string | null } | null;
  timeline: TimelineEntry[];
  orders?: Record<string, number>;
  sales?: number;
  commission?: number;
  first_order?: string;
  wallet?: { available_piastres: number; pending_piastres: number } | null;
  recent_orders?: Array<{ id: string; status: string; sales: number; commission_piastres: number; created_at: string; number: string }>;
}
interface Vendor {
  id: string; owner_id: string; slug: string; store_name_ar: string; store_name_en: string;
  short_desc_ar: string; short_desc_en: string;
  logo_path: string | null; banner_path: string | null; category_ids: string[];
  first_name: string; last_name: string; phone: string | null; address1: string; address2: string; postal_code: string;
  status: VendorStatus; verification_status: string; verification_note: string | null; rejection_reason: string | null;
  grace_started_at: string | null; grace_until: string | null; level_id: string | null; hidden_from_listings: boolean;
  socials: Record<string, string> | null; created_at: string; updated_at: string; submitted_at: string | null; reviewed_at: string | null;
  terms_signature: string | null; terms_accepted_at: string | null; onboarding_step: number;
  vendor_levels: Level | null; areas: Bilingual | null; governorates: Bilingual | null;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  const id = params.id;
  if (!uuid(id)) throw new Response("Store not found", { status: 404 });
  const viewer = await requirePanelAccess(client, lang, "admin", request);
  const access = storeAccess(viewer);
  const [store, stats, docs, penalties, ads, levels] = await Promise.all([
    client.from("vendors").select(`id, owner_id, slug, store_name_ar, store_name_en, short_desc_ar, short_desc_en,
      logo_path, banner_path, category_ids, first_name, last_name, phone, address1, address2, postal_code,
      status, verification_status, verification_note, rejection_reason, grace_started_at, grace_until, level_id, hidden_from_listings,
      socials, created_at, updated_at, submitted_at, reviewed_at, terms_signature, terms_accepted_at, onboarding_step,
      vendor_levels(id, name_ar, name_en, rewards), areas(name_ar, name_en), governorates(name_ar, name_en)`).eq("id", id).maybeSingle(),
    client.rpc("fn_admin_vendor_summary", { p_vendor: id }),
    client.from("vendor_documents").select("id,type,status,path,mime,position,created_at,review_note").eq("vendor_id", id)
      .order("created_at", { ascending: false }).order("id", { ascending: false }),
    client.from("vendor_penalties").select("id,amount_piastres,reason,status,created_at").eq("vendor_id", id)
      .order("created_at", { ascending: false }).limit(10),
    client.from("ad_campaigns").select("id,source,status,started_at,ends_at,impressions,clicks,ad_packages(name_ar,name_en)")
      .eq("vendor_id", id).order("started_at", { ascending: false }).limit(10),
    access.levels ? client.from("vendor_levels").select("id,name_ar,name_en,rewards").order("sort") : Promise.resolve({ data: [] }),
    syncStaffAttributionQuickly(getSupabaseAdminClient()),
  ]);
  const staff = (await loadVendorStaff(client, [id]))[id];
  if (store.error || stats.error || docs.error) throw new Error(store.error?.message ?? stats.error?.message ?? docs.error?.message);
  if (!store.data) throw new Response("Store not found", { status: 404 });
  const vendor = store.data as unknown as Vendor;
  const cats = vendor.category_ids.length > 0
    ? await client.from("categories").select("name_ar,name_en").in("id", vendor.category_ids)
    : { data: [] };
  const summary = stats.data as Summary;
  const canFinance = Boolean(summary.finance && access.finance);
  const tabData = await loadStoreTab(client, id, new URL(request.url), canFinance);
  const { sales, orders, commission, first_order, wallet, recent_orders, ...publicStats } = summary;
  return data({
    lang, vendor, access, staff, tabData, tabs: storeTabs(canFinance), commissionAdmin: viewer.profile.role === "admin", stats: publicStats,
    finance: summary.finance && access.finance ? { sales, orders, commission, firstOrder: first_order, wallet, recentOrders: recent_orders ?? [] } : null,
    docs: (docs.data ?? []) as StoreDocument[], categories: (cats.data ?? []) as Bilingual[],
    penalties: (penalties.data ?? []) as Penalty[], ads: (ads.data ?? []) as unknown as Ad[],
    levels: (levels.data ?? []) as Level[], now: Date.now(), supabaseUrl: process.env.SUPABASE_URL ?? "",
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  const viewer = await requirePanelAccess(client, lang, "admin", request);
  const form = await request.clone().formData();
  if (form.get("intent") === "commission") {
    requirePermission(viewer, "vendors.finance");
    if (!uuid(params.id)) return data({ ok: false, reason: "not_found" }, { status: 404 });
    const result = await saveVendorCommission(client, params.id, form, viewer.profile.role === "admin");
    return data(result, { status: result.ok ? 200 : 400 });
  }
  if (form.get("intent") === "level") {
    requirePermission(viewer, "levels.manage");
    const level = String(form.get("level") ?? "");
    const reason = String(form.get("reason") ?? "").trim();
    if (!uuid(params.id) || !uuid(level) || !reason) return data<StoreActionResult>({ ok: false, error: "bad_input" }, { status: 400 });
    const result = await client.rpc("fn_promote_vendor_level", { p_vendor_id: params.id, p_to_level: level, p_reason: reason.slice(0, 2000) });
    if (result.error) return data<StoreActionResult>({ ok: false, error: await storeDatabaseError(result.error, request) }, { status: 400 });
    if (!result.data?.ok) return data<StoreActionResult>({ ok: false, error: result.data?.reason }, { status: 400 });
    return data<StoreActionResult>({ ok: true });
  }
  return handleStoreAction(client, viewer, request, params.id);
}

function CardTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="text-lg font-extrabold text-text">{children}</h2>;
}

const PRODUCT_STATUSES = ["approved", "draft", "pending", "rejected"] as const;
const ORDER_STATUSES = ["pending", "preparing", "handed_to_carrier", "out_for_delivery", "delivered", "cancelled"] as const;

export default function AdminVendorDetail({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { vendor: v, stats, finance, access, docs, categories, lang, penalties, ads, levels, supabaseUrl, now, staff, tabData, tabs, commissionAdmin } = loaderData;
  const levelFetcher = useFetcher<StoreActionResult>();
  const money = (p?: number) => formatPiastres(p ?? 0, lang);
  const name = storeName(v, lang);
  const localized = (item: Bilingual | null) => item ? item[lang === "ar" ? "name_ar" : "name_en"] : null;
  const governorate = localized(v.governorates);
  const base = `/${lang}/admin`;
  const phone = normalizeEgyptianPhone(v.phone || stats.owner?.phone || "");
  const ids = selectCurrentId(docs);
  const legacy = v.status === "active" && !stats.id_verified;
  const stage = storeStage({ status: v.status, legacy_id: legacy });
  const verified = v.verification_status === "verified";
  const products = stats.products;
  const step = registrationStep(v.onboarding_step);
  const submitted = Boolean(v.submitted_at) && v.status !== "rejected";
  const reminder = reminderKind(v);
  const safeSocials = Object.entries(v.socials ?? {}).filter(([, url]) => /^https?:\/\//i.test(url));
  const levelRate = v.vendor_levels?.rewards?.commission_percent;
  const field = (key: string, value: React.ReactNode) => ({ label: t(key), value });
  const docField = (type: string) => ({ label: t(`verify.doc.${type}`), complete: docs.some((doc) => doc.type === type) });
  const displayMedia = (path: string | null, height: number, label: string) => path
    ? <ViewableImage path={path} alt={name} label={label} className="block max-w-full">
      <MediaImage path={path} supabaseUrl={supabaseUrl} alt="" width={128} height={height} className="max-h-16 max-w-full rounded-md object-contain object-start" />
    </ViewableImage>
    : null;
  const registration = [
    [field("vendorOnboarding.step1.nameAr", v.store_name_ar), field("vendorOnboarding.step1.nameEn", v.store_name_en),
      field("stores.field.slug", v.slug ? <bdi>{v.slug}</bdi> : null), field("stores.field.categories", categories.map(localized).join(" · ")),
      field("stores.field.logo", displayMedia(v.logo_path, 64, t("storeImg.logo"))), field("stores.field.banner", displayMedia(v.banner_path, 48, t("storeImg.cover"))),
      field("vendorOnboarding.step1.shortDescAr", v.short_desc_ar), field("vendorOnboarding.step1.shortDescEn", v.short_desc_en)],
    [field("stores.field.first_name", v.first_name), field("stores.field.last_name", v.last_name),
      field("stores.field.phone", v.phone ? <bdi dir="ltr">{v.phone}</bdi> : null), field("stores.field.governorate", governorate),
      field("stores.field.area", localized(v.areas)), field("stores.field.address", v.address1),
      field("stores.field.address2", v.address2), field("stores.field.postal", v.postal_code),
      ...["facebook", "instagram", "x", "tiktok", "whatsapp"].map((platform) => field(
        `vendorOnboarding.socials.${platform}`, v.socials?.[platform] ? <bdi dir="ltr">{v.socials[platform]}</bdi> : null,
      ))],
    ids.map((doc, i) => ({ label: t(i === 0 ? "vendorDocs.side.front" : "vendorDocs.side.back"), complete: Boolean(doc),
      value: doc ? <a className="text-action underline" href="#id-review">{t("stores.idPanel")}</a> : null })),
    [docField("commercial_register"), docField("tax_card")],
    [field("stores.field.contract", v.terms_signature),
      field("stores.field.consent", v.terms_accepted_at ? storeDate(v.terms_accepted_at, lang, true) : null),
      field("stores.field.submit", v.submitted_at ? storeDate(v.submitted_at, lang, true) : null)],
  ];
  const overview = [
    { label: t("stores.published"), value: products.approved ?? 0, note: <ProductNote drafts={products.draft ?? 0} pending={products.pending ?? 0} /> },
    ...(finance ? [
      { label: t("stores.completedOrders"), value: finance.orders?.delivered ?? 0 },
      { label: t("stores.sales"), value: money(finance.sales), note: t("stores.salesBasis") },
      { label: t("stores.commission"), value: money(finance.commission), note: finance.sales ? t("stores.share", { percent: ((finance.commission ?? 0) / finance.sales * 100).toFixed(1) }) : undefined },
    ] : []),
    { label: t("stores.registrationSteps"), value: t("stores.stepCount", { count: submitted ? 5 : step - 1 }) },
    { label: t("vd.statRating"), value: stats.rating_avg ?? "—", note: stats.rating_count ? <>
      <Rating value={stats.rating_avg ?? 0} size="sm" />{t("vd.ratingCount", { count: stats.rating_count })}
    </> : null },
  ];
  const timeline: TimelineEntry[] = [...stats.timeline, { id: "created", action: "created", created_at: v.created_at }];
  if (v.submitted_at && !timeline.some((event) => event.action === "vendor.onboard" && event.created_at === v.submitted_at)) {
    timeline.push({ id: "submitted", action: "submitted", created_at: v.submitted_at });
  }
  if (v.grace_started_at) timeline.push({ id: "grace", action: "grace", created_at: v.grace_started_at });
  const upload = docs.find((doc) => doc.type === "national_id");
  if (upload) timeline.push({ id: "id_upload", action: "id_upload", created_at: upload.created_at });
  if (finance?.firstOrder) timeline.push({ id: "first_order", action: "first_order", created_at: finance.firstOrder });
  timeline.sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  return <div className="mx-auto flex w-full min-w-0 max-w-[1360px] flex-col gap-4">
    <Link to={`${base}/vendors`} className="flex w-fit items-center gap-1 text-sm font-extrabold text-action hover:underline">
      <ChevronLeftIcon className="size-4 rtl:rotate-180" />{t("stores.all")}
    </Link>
    {v.banner_path ? (
      <ViewableImage path={v.banner_path} alt={name} label={t("storeImg.cover")} className="block aspect-[4/1] w-full overflow-hidden rounded-xl border border-border bg-surface-tint">
        <MediaImage path={v.banner_path} supabaseUrl={supabaseUrl} alt="" width={1600} height={400} className="size-full object-cover" />
      </ViewableImage>
    ) : null}
    <header className={`${storeCard} flex flex-wrap items-center gap-4`}>
      <ViewableImage path={v.logo_path} alt={name} label={t("storeImg.logo")} className="shrink-0 rounded-xl">
        <StoreAvatar name={name} path={v.logo_path} supabaseUrl={supabaseUrl} large />
      </ViewableImage>
      <div className="min-w-0 flex-1 basis-48">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 break-words text-2xl font-black sm:text-3xl">{name}</h1>
          <StageBadge stage={stage} salesPaused={stage === "active" && v.verification_status === "grace_expired"} />
          {verified ? <Badge tone="success">{t("stores.verification.verified")}</Badge> : null}
          {v.hidden_from_listings ? <Badge tone="warning">{t("vd.hidden")}</Badge> : null}
        </div>
        <p className="mt-1 text-sm text-text-muted">
          {governorate ? <>{governorate} · </> : null}{storeDate(v.created_at, lang)}
          {v.phone ? <> · <bdi dir="ltr">{v.phone}</bdi></> : null}
        </p>
        {v.slug ? <StoreLinkLine lang={lang} slug={v.slug} /> : null}
        {legacy ? <p className="mt-1 text-sm font-extrabold text-warning-strong">{t("stores.legacy")}</p> : null}
        {categories.length ? <ul className="mt-2 flex flex-wrap gap-1.5" aria-label={t("storeTabs.categories")}>
          {categories.map(localized).filter(Boolean).map((n) => <li key={String(n)} className="rounded-full border border-action/25 bg-surface-tint px-2.5 py-0.5 text-xs font-bold text-action">{n}</li>)}
        </ul> : null}
      </div>
      <div className="flex flex-wrap gap-2">
        {phone.ok ? <>
          <a className={storeLink} href={`tel:${phone.e164}`}><PhoneIcon />{t("stores.call")}</a>
          <a className={storeLink} href={`https://wa.me/${phone.e164.slice(1)}`} target="_blank" rel="noreferrer"><MessageCircleIcon />{t("stores.whatsapp")}</a>
        </> : null}
        {access.switchInto && canSwitchInto(v.status) ? <SwitchAccountButton lang={lang} vendorId={v.id} name={name} logo={v.logo_path} supabaseUrl={supabaseUrl} /> : null}
        <StoreManagementLinks lang={lang} id={v.id} ownerId={v.owner_id} edit={access.edit} users={access.users} />
        {v.slug ? <a className={storePrimary} href={`/${lang}/store/${encodeURIComponent(v.slug)}`} target="_blank" rel="noreferrer">{t("stores.openStore")}</a> : null}
      </div>
      <div className="flex basis-full flex-col gap-2">
        <HugMatchLine hug={staff?.hug} approved={(v.status === "active" || v.status === "suspended") && Boolean(stats.id_verified)} full />
        <StaffTrail staff={staff} lang={lang} full />
      </div>
    </header>

    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(144px,1fr))]">
      {overview.map((item) => <div key={item.label} className="min-w-0 rounded-xl border border-border bg-surface p-3">
        <dt className="text-xs font-bold text-text-muted">{item.label}</dt>
        <dd className="num break-words text-xl font-black sm:text-2xl">{item.value}</dd>
        {item.note ? <dd className="text-xs text-text-muted">{item.note}</dd> : null}
      </div>)}
    </dl>

    <StoreTabNav tabs={tabs} active={tabData.tab} base={`${base}/vendors/${v.id}`} />

    {tabData.tab === "overview" ? <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
      <div className="grid min-w-0 gap-4">
        {stage === "review" || legacy ? <>
        <NationalIdPanel docs={ids} lang={lang} waiting={stage === "review"} legacy={legacy} canReview={access.review} reason={v.rejection_reason}
          owner={[v.first_name, v.last_name].filter(Boolean).join(" ") || stats.owner?.full_name || null} />
        </> : null}
        {finance ? <dl className="grid gap-3 sm:grid-cols-3">
          {[["users.fAvailable", finance.wallet?.available_piastres, "border-success/30 bg-success-soft text-success-strong"],
            ["users.fPending", finance.wallet?.pending_piastres, "border-warning/40 bg-warning-soft text-warning-strong"],
            ["storeTabs.ourCommission", finance.commission, "border-action/25 bg-surface-tint text-action"]].map(([key, value, tone]) =>
            <Link key={String(key)} to={`${base}/vendors/${v.id}?tab=finance`} className={`min-w-0 rounded-2xl border p-4 hover:shadow-2 ${String(tone)}`}>
              <dt className="text-sm font-extrabold">{t(String(key))}</dt>
              <dd className="num mt-1 text-2xl font-black" dir="ltr">{money(Number(value ?? 0))}</dd>
            </Link>)}
        </dl> : null}
        <section className={`${storeCard} grid gap-3`}>
          <CardTitle>{t(finance ? "stores.productsOrders" : "stores.products")}</CardTitle>
          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {PRODUCT_STATUSES.map((status) => <div key={status} className="rounded-lg border border-border bg-surface-alt p-2.5">
              <dt className="text-xs font-bold text-text-muted">{access.products ? <Link className="hover:text-action hover:underline" to={`${base}/products?vendor=${v.id}&status=${status}`}>{t(`vendorStates.status.${status}`)}</Link> : t(`vendorStates.status.${status}`)}</dt>
              <dd className="num text-lg font-extrabold">{products[status] ?? 0}</dd>
            </div>)}
          </dl>
          {finance ? <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ORDER_STATUSES.map((status) => <div key={status} className="rounded-lg border border-border bg-surface-alt p-2.5">
              <dt className="text-xs font-bold text-text-muted">{access.orders ? <Link className="hover:text-action hover:underline" to={`${base}/orders?vendor=${v.id}&group=${status}`}>{t(`order.status_${status}`)}</Link> : t(`order.status_${status}`)}</dt>
              <dd className="num text-lg font-extrabold">{finance.orders?.[status] ?? 0}</dd>
            </div>)}
          </dl> : null}
          <div className="flex flex-wrap gap-2">
            {access.products ? <Link className={storeLink} to={`${base}/products?vendor=${v.id}`}>{t("stores.productsLink")}</Link> : null}
            {access.orders && finance ? <Link className={storeLink} to={`${base}/orders?vendor=${v.id}`}>{t("stores.ordersLink")}</Link> : null}
          </div>
        </section>
      </div>
      <aside className="grid min-w-0 gap-4">
        <section className={`${storeCard} grid gap-3`}>
          <CardTitle>{t("stores.timeline")}</CardTitle>
          <ol className="grid gap-3">
            {timeline.map((event) => <li key={event.id} className="grid grid-cols-[10px_minmax(0,1fr)] gap-2">
              <span aria-hidden="true" className={`mt-1.5 size-2 rounded-full ${event.action === "vendor.review" ? "bg-action" : "bg-text-faint"}`} />
              <div className="min-w-0">
                <strong className="block text-sm">{t(`stores.event.${event.action}`, { defaultValue: t("stores.timeline") })}</strong>
                {event.status ? <p className="text-xs text-text-muted">{t(`vendorStates.status.${event.status}`)}</p> : null}
                {event.grace_until ? <p className="text-xs text-text-muted">{storeDate(event.grace_until, lang)}</p> : null}
                {event.reason ? <p className="break-words text-xs text-text-muted">{event.reason}</p> : null}
                <time className="text-xs text-text-muted" dateTime={event.created_at}>{storeDate(event.created_at, lang, true)}</time>
              </div>
            </li>)}
          </ol>
        </section>
        {["active", "suspended"].includes(v.status) && (access.suspend || access.penalty) ? <section className={`${storeCard} grid gap-3 border-danger/35`}>
          <h2 className="text-lg font-extrabold text-danger">{t("stores.sensitive")}</h2>
          <SensitiveStoreActions id={v.id} name={name} suspended={v.status === "suspended"} hidden={v.hidden_from_listings}
            canSuspend={access.suspend} canPenalty={access.penalty} />
        </section> : null}
      </aside>
    </div> : null}

    {tabData.tab === "registration" ? <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(260px,1fr)]">
      <div className="grid min-w-0 gap-4">
        <RegistrationPanel fields={registration} step={step} submitted={submitted} lastSaved={v.updated_at} lang={lang}
          reminderId={reminder === "completion" && access.review ? v.id : undefined} />
        <NationalIdPanel docs={ids} lang={lang} waiting={stage === "review"} legacy={legacy} canReview={access.review} reason={v.rejection_reason}
          owner={[v.first_name, v.last_name].filter(Boolean).join(" ") || stats.owner?.full_name || null} />
        <VerificationPanel id={v.id} documents={docs} start={v.grace_started_at} end={v.grace_until} verification={v.verification_status}
          note={v.verification_note} lang={lang} now={now} canVerify={access.verify} canSetGrace={access.verify && ["active","suspended"].includes(v.status)}
          canRemind={reminder === "verification" && access.verify} />
      </div>
      <aside className="grid min-w-0 gap-4"><StoreHistory rows={tabData.history} lang={lang} /></aside>
    </div> : null}

    {tabData.tab === "store" ? <div className="grid min-w-0 gap-4">
      <StoreCategories names={categories.map(localized).filter((x): x is string => Boolean(x))} />
      <StoreCommission data={tabData} canEdit={commissionAdmin} collected={finance ? finance.commission ?? 0 : null} lang={lang} />
    <section className={`${storeCard} grid gap-3`}>
      <CardTitle>{t("vd.infoTitle")}</CardTitle>
      <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
        {[[t("vd.email"), stats.owner?.email], [t("vd.ownerName"), stats.owner?.full_name], [t("vd.phone"), v.phone ?? stats.owner?.phone],
          [t("vd.area"), localized(v.areas)], [t("vd.slug"), v.slug], [t("vd.level"), localized(v.vendor_levels)],
          [t("vd.submittedAt"), v.submitted_at ? storeDate(v.submitted_at, lang) : null],
          [t("vd.reviewedAt"), v.reviewed_at ? storeDate(v.reviewed_at, lang) : null]].map(([label, value]) =>
          <div key={label} className="flex min-w-0 flex-wrap justify-between gap-1 border-b border-border py-2 text-sm">
            <dt className="font-bold text-text-muted">{label}</dt><dd className="min-w-0 break-all">{value ?? "—"}</dd>
          </div>)}
      </dl>
      <div className="flex flex-wrap gap-2">
        {safeSocials.map(([channel, url]) => <a key={channel} className={storeLink} href={url} target="_blank" rel="noreferrer">{channel}</a>)}
        {access.changes ? <Link to={`${base}/store-changes?vendor=${v.id}`} className={storeLink}>{t("storeChange.adminTitle")}</Link> : null}
      </div>
    </section>
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
        <section className={`${storeCard} grid gap-3`}>
          <CardTitle>{t("storeTabs.levelTitle")}</CardTitle>
          <p className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="text-text-muted">{t("storeTabs.currentLevel")}</span><strong className="text-base">{localized(v.vendor_levels) ?? "—"}</strong></p>
          {levelRate != null ? <p className="text-xs text-text-muted">{t("storeTabs.levelRateNote", { rate: levelRate })}</p> : null}
          {access.levels && levels.length ? <levelFetcher.Form method="post" className="grid gap-2 border-t border-border pt-3">
            <input type="hidden" name="intent" value="level" />
            <label className="grid gap-1 text-xs font-bold">{t("storeTabs.changeLevel")}<select name="level" defaultValue={v.level_id ?? ""} className={storeInput} required>
              <option value="">—</option>
              {levels.map((level) => <option key={level.id} value={level.id}>{localized(level)}</option>)}
            </select></label>
            <label className="grid gap-1 text-xs font-bold">{t("adminProducts.reason")}<input name="reason" className={storeInput} required maxLength={2000} /></label>
            <Button size="sm" type="submit" loading={levelFetcher.state !== "idle"}>{t("ve.save")}</Button>
            <ResultMessage result={levelFetcher.state === "idle" ? levelFetcher.data : undefined} />
          </levelFetcher.Form> : null}
        </section>
        <StoreBadges data={tabData} />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
      <section className={storeCard}>
        <CardTitle>{t("vd.ads")}</CardTitle>
        {ads.length ? <ul className="mt-2 divide-y divide-border">
          {ads.map((ad) => <li key={ad.id} className="grid gap-1 py-2 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><strong>{localized(ad.ad_packages) ?? "—"}</strong><Badge tone="neutral">{t(`ads.source_${ad.source}`)}</Badge></div>
            <p className="text-text-muted">{t("adStats.totals", { views: ad.impressions, clicks: ad.clicks })}</p>
            <p className="text-xs text-text-muted">{ad.started_at?.slice(0, 10)} · {t(`va.status_${ad.status}`, { defaultValue: t("va.status_expired") })}</p>
          </li>)}
        </ul> : <p className="mt-2 text-sm text-text-muted">{t("vd.none")}</p>}
      </section>
        {!finance ? <>
      <section className={storeCard}>
        <CardTitle>{t("vd.penalties")}</CardTitle>
        {penalties.length ? <ul className="mt-2 divide-y divide-border">
          {penalties.map((item) => <li key={item.id} className="grid gap-1 py-2 text-sm">
            <div className="flex flex-wrap justify-between gap-2"><strong className="num">{money(item.amount_piastres)}</strong><Badge tone="neutral">{t(`pen.status_${item.status}`)}</Badge></div>
            <p className="break-words text-xs text-text-muted">{item.reason}</p>
          </li>)}
        </ul> : <p className="mt-2 text-sm text-text-muted">{t("vd.none")}</p>}
      </section>
        </> : null}
      </div>
    </div> : null}

    {tabData.tab === "stats" ? <StoreStatsTab data={tabData} lang={lang} finance={Boolean(finance)} /> : null}
    {tabData.tab === "orders" && finance ? <StoreOrdersTab data={tabData} lang={lang} base={`${base}/vendors/${v.id}`} /> : null}
    {tabData.tab === "withdrawals" && finance ? <StoreWithdrawalsTab data={tabData} lang={lang} /> : null}
    {tabData.tab === "finance" && finance ? <StoreFinanceTab data={tabData} lang={lang} base={`${base}/vendors/${v.id}`} penalties={penalties} /> : null}
  </div>;
}

export function ErrorBoundary() { return <RouteErrorBoundary />; }
export function HydrateFallback() { return <AdminVendorDetailSkeleton />; }

function StoreLinkLine({ lang, slug }: { lang: string; slug: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const path = `/${lang}/store/${encodeURIComponent(slug)}`;
  const copy = () => {
    void navigator.clipboard?.writeText(`${window.location.origin}${path}`).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); });
  };
  return <p className="mt-1 flex min-w-0 flex-wrap items-center gap-2 text-sm text-text-muted">
    <span>{t("stores.username")}</span>
    <a href={path} target="_blank" rel="noreferrer" className="min-w-0 break-all font-bold text-action hover:underline"><bdi dir="ltr">@{slug}</bdi></a>
    <button type="button" onClick={copy} className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-0.5 text-xs font-bold text-text hover:bg-surface-tint">
      {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}{t(copied ? "stores.linkCopied" : "stores.copyLink")}
    </button>
  </p>;
}
