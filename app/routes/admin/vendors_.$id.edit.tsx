import { recordAppAudit } from "~/lib/audit-log.server";
import { errorText } from "~/lib/errors";
import { databaseError } from "~/lib/error-log.server";
import { VendorCommissionEditor } from "~/components/admin/VendorCommissionEditor";
import { loadVendorCommission, saveVendorCommission } from "~/features/admin/commission.server";
import { data } from "react-router";
import type { Route } from "./+types/vendors_.$id.edit";
import { useState } from "react";
import { Link, useFetcher, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { requireLang } from "~/lib/lang.server";
import { formatPiastres, signedEgpToPiastres } from "~/lib/money";
import { Button } from "~/components/ui/Button";
import { Card, CardBody, CardHeader } from "~/components/ui";
import { Badge } from "~/components/ui/Badge";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { AdminVendorEditSkeleton } from "~/skeletons/admin/vendor-edit";
import { idSideOf } from "~/features/vendor/id-sides";
import { StoreFormFields, type StoreFormVendor } from "~/features/vendor/components/StoreFormFields";
import { readStoreForm, storeSlug, type AreaRow, type CatRow, type GovRow } from "~/features/vendor/store-form";
import { parseMediaSettings } from "~/lib/media.shared";
import { normalizeEgyptianPhone } from "~/lib/phone";
import { Input } from "~/components/ui";


/**
 * A-05/A-06/A-07 — Vendor edit · independent tabs, for administrators and
 * the sales manager (vendors.edit; the built-in staff role does not have it):
 *   Store (every store detail and the store link, applied at once),
 *   General (featured, store data read-out),
 *   Commissions (store-specific category rates and applied rates),
 *   Verification + penalties + wallet + ads history.
 * Each tab saves independently (form-per-tab → its own fetcher call).
 */

type TabKey = "store" | "general" | "commissions" | "details";

interface EditorVendor extends StoreFormVendor {
  id: string; slug: string;
  status: string; verification_status: string;
  featured_permanent: boolean; featured_until: string | null;
  level_name: string | null;
  area_name: string | null;
}

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw data({ reason: "db" }, { status: 503 });
  const viewerForTabs = await requirePanelAccess(client, lang, "admin", request);
  const id = String(params.id ?? "");
  const { data: v, error } = await client.from("vendors").select(
    `id, slug, store_name_ar, store_name_en, status, verification_status, logo_path, banner_path, socials,
     short_desc_ar, short_desc_en, category_ids, first_name, last_name, phone, governorate_id, address1, address2, postal_code,
     featured_permanent, featured_until, level_id, area_id,
     vendor_levels(name_ar, name_en), areas(name_ar, name_en)`
  ).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!v) throw new Response("Not found", { status: 404 });

  const canCommission = viewerForTabs.profile.role === "admin";
  const finance = await client.rpc("fn_can_view_vendor_finance");
  const canFinance = finance.data === true && !finance.error;
  const commissions = canCommission ? await loadVendorCommission(client, id) : null;
  const pen = await client.from("vendor_penalties")
    .select("id, amount_piastres, reason, status, created_at").eq("vendor_id", id)
    .order("created_at", { ascending: false }).limit(20);
  const wallet = canFinance ? await client.from("wallets").select("available_piastres, pending_piastres")
    .eq("vendor_id", id).maybeSingle() : null;
  const ads = await client.from("ad_campaigns")
    .select("id, source, status, started_at, ends_at, ad_packages(name_ar, name_en)")
    .eq("vendor_id", id).order("created_at", { ascending: false }).limit(10);
  const docs = await client.from("vendor_documents")
    .select("id, type, path, status, review_note, created_at, position").eq("vendor_id", id);

  const [govs, areaRows, cats, mediaRow, waiting] = await Promise.all([
    client.from("governorates").select("id, name_ar, name_en").eq("is_active", true).order("sort"),
    client.from("areas").select("id, governorate_id, name_ar, name_en").eq("is_active", true).order("sort"),
    client.from("categories").select("id, parent_id, name_ar, name_en").eq("is_active", true).is("deleted_at", null).lte("depth", 2).order("sort"),
    client.from("settings").select("value").eq("key", "media").maybeSingle(),
    client.from("vendor_change_requests").select("id").eq("vendor_id", id).eq("status", "pending").limit(1),
  ]);

  const row = v as unknown as Record<string, unknown>;
  const lvl = row.vendor_levels as { name_ar: string; name_en: string } | null;
  const area = row.areas as { name_ar: string; name_en: string } | null;
  const vendor: EditorVendor = {
    id: row.id as string, slug: row.slug as string,
    store_name_ar: row.store_name_ar as string, store_name_en: row.store_name_en as string,
    status: row.status as string, verification_status: row.verification_status as string,
    ...(Object.fromEntries(["short_desc_ar", "short_desc_en", "logo_path", "banner_path", "category_ids", "first_name", "last_name",
      "phone", "governorate_id", "area_id", "address1", "address2", "postal_code", "socials"].map((key) => [key, row[key]])) as unknown as
      Omit<StoreFormVendor, "store_name_ar" | "store_name_en">),
    featured_permanent: (row.featured_permanent as boolean) ?? false,
    featured_until: (row.featured_until as string | null) ?? null,
    level_name: lvl ? (lang === "en" ? lvl.name_en : lvl.name_ar) : null,
    area_name: area ? (lang === "en" ? area.name_en : area.name_ar) : null,
  };
  return {
    canCommission, canFinance,
    lang, vendor,
    uid: viewerForTabs.user.id,
    governorates: (govs.data ?? []) as GovRow[], areas: (areaRows.data ?? []) as AreaRow[], categories: (cats.data ?? []) as CatRow[],
    media: parseMediaSettings(mediaRow.data?.value), supabaseUrl: process.env.SUPABASE_URL ?? "",
    changeWaiting: Boolean(waiting.data?.length),
    commissions,
    penalties: JSON.parse(JSON.stringify(pen.data ?? [])) as Array<{ id: string; amount_piastres: number; reason: string; status: string; created_at: string }>,
    ...(wallet ? { wallet: wallet.data as { available_piastres: number; pending_piastres: number } | null } : {}),
    ads: JSON.parse(JSON.stringify(ads.data ?? [])) as Array<{ id: string; source: string; status: string; started_at: string; ends_at: string; ad_packages: { name_ar: string; name_en: string } | null }>,
    docs: JSON.parse(JSON.stringify(docs.data ?? [])) as Array<{ id: string; type: string; path: string; status: string; review_note: string | null; created_at: string }>,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) return data({ ok: false, reason: "db" }, { status: 503 });
  const viewer = await requirePanelAccess(client, lang, "admin", request);
  const form = await request.formData();
  const vendorId = String(params.id ?? "");
  const intent = String(form.get("intent") ?? "");

  if (intent === "general") {
    // featured (timed/permanent) only — seller permissions are not editable
    const featuredPermanent = form.get("featured_permanent") === "on";
    const featuredDays = Math.max(0, Math.trunc(Number(form.get("featured_days") ?? 0)) || 0);
    const featuredUntil = featuredPermanent
      ? null
      : featuredDays > 0 ? new Date(Date.now() + featuredDays * 86400000).toISOString() : null;
    const { data: result, error } = await client.rpc("fn_admin_edit_vendor", { p_id: vendorId, p_patch: {
      featured_permanent: featuredPermanent,
      featured_until: featuredUntil,
    } });
    if (!error && !result?.ok) return data({ ok: false, reason: result?.reason ?? "not_found" }, { status: 400 });
    if (error) return data({ ok: false, reason: await databaseError(error, { request, status: 400 }) }, { status: 400 });
    await recordAppAudit(viewer.user.id, {
      action: "vendor.general.updated", entity: "vendors", entity_id: vendorId,
      before: null,
      after: { featured_until: featuredUntil },
    });
    return { ok: true as const };
  }

  if (intent === "commission") {
    const result = await saveVendorCommission(client, vendorId, form, viewer.profile.role === "admin");
    return data(result, { status: result.ok ? 200 : 400 });
  }

  if (intent === "store") {
    const update = readStoreForm(form);
    const { data: now, error: readError } = await client.from("vendors").select("slug, phone, category_ids").eq("id", vendorId).maybeSingle();
    if (readError) return data({ ok: false, reason: await databaseError(readError, { request, status: 400 }) }, { status: 400 });
    if (!now) return data({ ok: false, reason: "not_found" }, { status: 404 });
    if (update.phone !== now.phone && update.phone) {
      const phone = normalizeEgyptianPhone(update.phone);
      if (!phone.ok) return data({ ok: false, reason: "bad_phone" }, { status: 400 });
      update.phone = phone.e164;
    }
    const typedSlug = String(form.get("slug") ?? "").trim();
    // categories the picker does not show (deeper or switched off) stay as they are
    const shown = new Set(form.getAll("shownCategoryIds").map(String));
    const kept = ((now.category_ids ?? []) as string[]).filter((id) => !shown.has(id));
    const { data: result, error } = await client.rpc("fn_admin_edit_vendor", { p_id: vendorId, p_patch: {
      ...update, category_ids: [...new Set([...update.category_ids, ...kept])], slug: typedSlug === now.slug ? now.slug : storeSlug(typedSlug),
    } });
    if (error) return data({ ok: false, reason: await databaseError(error, { request, status: 400 }) }, { status: 400 });
    if (!result?.ok) return data({ ok: false, reason: String(result?.reason ?? "not_found") }, { status: 400 });
    return { ok: true as const }; // every changed column is in the audit log (trg_audit_vendors)
  }

  if (intent === "adjust") {
    // A-29 — manual wallet adjustment (reason mandatory, audited, signed)
    const amount = signedEgpToPiastres(form.get("amount_egp"));
    if (!amount) return data({ ok: false, reason: "bad_amount" }, { status: 400 });
    const reason = String(form.get("reason") ?? "").trim();
    const res = await client.rpc("fn_admin_adjust_wallet", {
      p_vendor_id: vendorId, p_amount_piastres: amount, p_reason: reason,
      p_reference: String(form.get("reference") ?? "") || null,
    });
    if (res.error) return data({ ok: false, reason: await databaseError(res.error, { request, status: 500 }) }, { status: 500 });
    const r = res.data as { ok: boolean; reason?: string };
    return r.ok ? { ok: true as const } : data({ ok: false, reason: r.reason }, { status: 400 });
  }

  return data({ ok: false, reason: "bad_intent" }, { status: 400 });
}

function Toggle({ id, label, defaultChecked, name }: { id: string; label: string; defaultChecked: boolean; name: string }) {
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center gap-2.5 text-sm font-bold text-text">
      <input id={id} type="checkbox" name={name} defaultChecked={defaultChecked}
        className="size-4 accent-[var(--color-action)]" />
      {label}
    </label>
  );
}

export default function AdminVendorEdit({ loaderData }: Route.ComponentProps) {
  const { t, i18n } = useTranslation();
  const lang = loaderData.lang;
  const en = i18n.language?.startsWith("en");
  const v = loaderData.vendor;
  const [search] = useSearchParams();
  const [tab, setTab] = useState<TabKey>(search.get("tab") === "commissions" && loaderData.canCommission ? "commissions" : "store");
  const genFetcher = useFetcher<typeof action>();
  const storeFetcher = useFetcher<typeof action>();
  const adjFetcher = useFetcher<typeof action>();

  const tabs: Array<{ key: TabKey; label: string }> = [
    { key: "store", label: t("ve.tabStore") },
    { key: "general", label: t("ve.tabGeneral") },
    ...(loaderData.canCommission ? [{ key: "commissions" as TabKey, label: t("ve.tabCommissions") }] : []),
    { key: "details", label: t("ve.tabDetails") },
  ];

  return (
    <div className="min-w-0 max-w-full">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/${lang}/admin/vendors`} className="text-sm font-bold text-primary hover:underline">
          {t("ve.back")}
        </Link>
        <Link to={`/${lang}/admin/vendors/${v.id}`} className="text-sm font-bold text-primary hover:underline">{t("stores.details")}</Link>
      </div>
      <h1 className="mt-1 text-lg font-extrabold text-text">{en ? v.store_name_en : v.store_name_ar}</h1>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-text-muted">
        <Badge tone={v.status === "active" ? "success" : v.status === "suspended" ? "danger" : "neutral"}>
          {t(`vendorStates.status.${v.status}`)}
        </Badge>
        <Badge tone="neutral">{t(`vendorStates.verification.${v.verification_status}`)}</Badge>
        {v.level_name ? <Badge tone="neutral">{v.level_name}</Badge> : null}
        <span dir="ltr" className="num">{v.slug}</span>
      </div>

      {/* tabs (skill: active state clearly indicated) */}
      <div role="tablist" aria-label={t("ve.tabs")} className="mt-4 flex gap-1 border-b border-border">
        {tabs.map((x) => (
          <button key={x.key} type="button" role="tab" aria-selected={tab === x.key}
            onClick={() => setTab(x.key)}
            className={`cursor-pointer rounded-t-md px-4 py-2 text-sm font-bold ${
              tab === x.key ? "border-x border-t border-border bg-surface text-primary" : "text-text-muted hover:bg-surface-tint"
            }`}>
            {x.label}
          </button>
        ))}
      </div>

      {/* ── STORE DETAILS ──────────────────────────────────────────────── */}
      {tab === "store" ? (
        <storeFetcher.Form method="post" className="mt-3 flex max-w-4xl flex-col gap-3">
          <input type="hidden" name="intent" value="store" />
          {loaderData.categories.map((c) => <input key={c.id} type="hidden" name="shownCategoryIds" value={c.id} />)}
          {loaderData.changeWaiting ? (
            <p role="status" className="rounded-md border border-warning/40 bg-warning-soft px-3 py-2 text-sm text-text">
              {t("ve.changeWaiting")}{" "}
              <Link to={`/${lang}/admin/store-changes?vendor=${v.id}`} className="font-bold text-primary hover:underline">{t("storeChange.adminTitle")}</Link>
            </p>
          ) : null}
          <StoreFormFields vendor={v} categories={loaderData.categories} governorates={loaderData.governorates} areas={loaderData.areas}
            media={loaderData.media} uid={loaderData.uid} supabaseUrl={loaderData.supabaseUrl} lang={lang}
            frontExtra={<div className="flex flex-col gap-1.5">
              <Input id="slug" name="slug" label={t("ve.storeLink")} defaultValue={v.slug} dir="ltr" required inputClassName="text-start" />
              <p className="text-xs text-text-muted">{t("ve.storeLinkHint")} <bdi dir="ltr" className="break-all">{`etsawaa.com/${lang}/store/${v.slug}`}</bdi></p>
            </div>} />
          <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3">
            <p className="min-w-0 flex-1 text-sm text-text-muted">{t("ve.storeNow")}</p>
            {storeFetcher.state === "idle" && storeFetcher.data?.ok ? <span role="status" className="text-sm font-bold text-success-strong">{t("ve.saved")}</span> : null}
            {storeFetcher.state === "idle" && storeFetcher.data && !storeFetcher.data.ok ? (
              <p role="alert" className="text-sm font-bold text-danger">{t(`ve.err.${storeFetcher.data.reason}`, { defaultValue: errorText(storeFetcher.data.reason, t) })}</p>
            ) : null}
            <Button type="submit" loading={storeFetcher.state !== "idle"}>{t("vendorStore.save")}</Button>
          </div>
        </storeFetcher.Form>
      ) : null}

      {/* ── TAB 1: GENERAL ─────────────────────────────────────────────── */}
      {tab === "general" ? (
        <Card className="mt-3">
          <CardHeader title={t("ve.tabGeneral")} />
          <CardBody>
            <genFetcher.Form method="post" className="flex flex-col gap-3">
              <input type="hidden" name="intent" value="general" />
              <Toggle id="f-feat-perm" name="featured_permanent" label={t("ve.featuredPermanent")} defaultChecked={v.featured_permanent} />
              <label htmlFor="f-feat-days" className="flex flex-col gap-1.5 text-sm font-bold text-text">
                {t("ve.featuredDays")}
                <input id="f-feat-days" name="featured_days" type="number" min={0} dir="ltr"
                  className="w-28 rounded-md border border-border bg-surface p-2.5 text-sm text-text" />
              </label>
              <div className="flex items-center gap-3">
                <Button type="submit" disabled={genFetcher.state !== "idle"}>{t("ve.save")}</Button>
                {genFetcher.state === "idle" && genFetcher.data?.ok ? (
                  <span className="text-sm font-bold text-success">{t("ve.saved")}</span>
                ) : null}
              </div>
            </genFetcher.Form>

            <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-1 text-sm md:grid-cols-3">
              <dt className="text-text-muted">{t("ve.area")}</dt><dd className="font-bold text-text">{v.area_name ?? "—"}</dd>
              <dt className="text-text-muted">{t("ve.featuredUntil")}</dt>
              <dd className="font-bold text-text" dir="ltr">
                {v.featured_permanent ? t("ve.featuredPermanent") : v.featured_until ? v.featured_until.slice(0, 10) : "—"}
              </dd>
            </dl>
          </CardBody>
        </Card>
      ) : null}

      {/* ── TAB 2: COMMISSIONS ─────────────────────────────────────────── */}
      {tab === "commissions" && loaderData.commissions ? <div className="mt-3 min-w-0"><VendorCommissionEditor data={loaderData.commissions} canEdit={loaderData.canCommission} /></div> : null}

      {/* ── TAB 3: DETAILS (wallet + penalties + ads + docs) ──── */}
      {tab === "details" ? (
        <div className="mt-3 flex flex-col gap-3">
          {/* A-29 — manual wallet adjustment (credit + / debit −; reason mandatory) */}
          <Card>
            <CardHeader title={t("ve.adjust")} />
            <CardBody>
              <adjFetcher.Form method="post" className="flex flex-wrap items-end gap-2 text-sm">
                <input type="hidden" name="intent" value="adjust" />
                <label className="flex flex-col gap-1 text-xs font-bold text-text">
                  {t("ve.adjustAmount")}
                  <input name="amount_egp" type="number" step="0.01" inputMode="decimal" required dir="ltr" placeholder="+/−"
                    className="w-28 rounded-md border border-border bg-surface px-2 py-1.5" />
                </label>
                <label className="flex flex-1 flex-col gap-1 text-xs font-bold text-text">
                  {t("wd.reason")}
                  <input name="reason" required minLength={3} className="w-52 rounded-md border border-border bg-surface px-2 py-1.5" />
                </label>
                <label className="flex flex-col gap-1 text-xs font-bold text-text">
                  {t("ve.adjustRef")}
                  <input name="reference" dir="ltr" placeholder="—" className="w-36 rounded-md border border-border bg-surface px-2 py-1.5" />
                </label>
                <Button type="submit" size="sm" disabled={adjFetcher.state !== "idle"}>{t("lv.apply")}</Button>
                {adjFetcher.state === "idle" && adjFetcher.data?.ok ? (
                  <span className="text-sm font-bold text-success-strong">{t("ve.saved")}</span>
                ) : null}
                {adjFetcher.data && !adjFetcher.data.ok ? (
                  <p role="alert" className="text-xs font-bold text-danger">{errorText(adjFetcher.data.reason, t)}</p>
                ) : null}
              </adjFetcher.Form>
            </CardBody>
          </Card>

          {loaderData.canFinance ? <Card>
            <CardHeader title={t("ve.wallet")} />
            <CardBody className="grid grid-cols-2 gap-2">
              <div className="rounded-md border border-border bg-surface px-3 py-2.5">
                <p className="text-2xs font-bold text-text-muted">{t("ve.available")}</p>
                <p className="text-base font-extrabold tabular-nums text-text" dir="ltr">
                  {formatPiastres(loaderData.wallet?.available_piastres ?? 0, en ? "en" : "ar")}
                </p>
              </div>
              <div className="rounded-md border border-border bg-surface px-3 py-2.5">
                <p className="text-2xs font-bold text-text-muted">{t("ve.pending")}</p>
                <p className="text-base font-extrabold tabular-nums text-text" dir="ltr">
                  {formatPiastres(loaderData.wallet?.pending_piastres ?? 0, en ? "en" : "ar")}
                </p>
              </div>
            </CardBody>
          </Card> : null}

          <Card>
            <CardHeader title={t("ve.penalties")} />
            <CardBody>
              {loaderData.penalties.length === 0 ? (
                <p className="text-sm text-text-muted">{t("ve.none")}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-border text-sm">
                  {loaderData.penalties.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="truncate text-text">{p.reason}</span>
                      <span className="flex items-center gap-2">
                        <Badge tone={p.status === "waived" ? "neutral" : "danger"}>{t(`pen.status_${p.status}`)}</Badge>
                        <span className="tabular-nums text-text-muted" dir="ltr">{formatPiastres(p.amount_piastres, en ? "en" : "ar")}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t("ve.ads")} />
            <CardBody>
              {loaderData.ads.length === 0 ? (
                <p className="text-sm text-text-muted">{t("ve.none")}</p>
              ) : (
                <ul className="flex flex-col divide-y divide-border text-sm">
                  {loaderData.ads.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2 py-1.5">
                      <span className="text-text">{a.ad_packages ? (en ? a.ad_packages.name_en : a.ad_packages.name_ar) : "—"}</span>
                      <span className="flex items-center gap-2">
                        <Badge tone={a.source === "admin_grant" ? "neutral" : "success"}>{t(`ads.source_${a.source}`)}</Badge>
                        <span className="text-xs text-text-muted" dir="ltr">{a.ends_at.slice(0, 10)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title={t("ve.documents")} />
            <CardBody>
              {loaderData.docs.length === 0 ? (
                <p className="text-sm text-text-muted">{t("ve.none")}</p>
              ) : (
                <ul className="flex flex-col gap-1 text-sm text-text">
                  {loaderData.docs.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-2">
                      <span>{t(`verify.doc.${d.type === "residence" ? "national_id" : d.type}`)}{((side) => side ? ` — ${t(`vendorDocs.side.${side}`)}` : "")(idSideOf(d))}</span>
                      <span className="flex items-center gap-2">
                        <Badge tone={d.status === "verified" ? "success" : d.status === "rejected" ? "danger" : "warning"}>
                          {t(`ve.docStatus_${d.status}`)}
                        </Badge>
                        <span className="text-xs text-text-muted" dir="ltr">{d.created_at.slice(0, 10)}</span>
                      </span>
                      {/* never expose raw storage URLs — admin sees the reference only;
                          document bodies stream via the signed-URL flow (AGENT §12) */}
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
      ) : null}
    </div>
  );
}


/** H-06: friendly route error page (500s log a CORERR id; 403/404 keep their message) */
export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <AdminVendorEditSkeleton />;
}
