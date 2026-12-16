import { useEffect, useRef, useState } from "react";
import type { Route } from "./+types/store";
import { data, redirect, useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import {
  Button,
  Card,
  CardBody,
  Input,
  Select,
  useToast,
  CheckIcon,
} from "~/components/ui";
import { MediaImage, MediaPickerDialog } from "~/features/media/components/media-ui";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { fetchVendorRow, type VendorDocumentRow } from "~/features/vendor/api";
import { parseMediaSettings } from "~/lib/media.shared";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { ChangeDiff, type ChangeRequest } from "~/features/vendor/components/ChangeDiff";
import { VendorStoreSkeleton } from "~/skeletons/vendor/store";
import { StoreImageSize } from "~/features/vendor/components/StoreImageSize";
import { FieldMark } from "~/components/ui/FieldMark";


/**
 * /vendor/store — store settings (V-10): edit the store profile the vendor
 * filled during onboarding. RLS-protected owner columns; status/verification
 * stay server-managed. Once the store is active, changes are not applied
 * directly: they become a change request an admin approves or rejects
 * (fn_vendor_request_store_change; a DB trigger refuses direct writes). The
 * form shows the pending values, the banner the old → new diff.
 */

interface GovRow { id: number; name_ar: string; name_en: string }
interface AreaRow { id: number; governorate_id: number; name_ar: string; name_en: string }
interface CatRow { id: string; parent_id: string | null; name_ar: string; name_en: string }

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) {
    throw redirect(`/${lang}/auth/login?error=db`);
  }
  const viewer = await requirePanelAccess(client, lang, "vendor", request);
  const vendor = await fetchVendorRow(client, viewer.user.id);
  if (!vendor) {
    throw redirect(`/${lang}/vendor/onboarding`);
  }
  const [govs, areas, cats, mediaRow, requests] = await Promise.all([
    client.from("governorates").select("id, name_ar, name_en").eq("is_active", true).order("sort"),
    client.from("areas").select("id, governorate_id, name_ar, name_en").eq("is_active", true).order("sort"),
    client
      .from("categories")
      .select("id, parent_id, name_ar, name_en")
      .eq("is_active", true)
      .is("deleted_at", null)
      .lte("depth", 2) // the store-category picker shows roots + their subs only
      .order("sort"),
    client.from("settings").select("value").eq("key", "media").maybeSingle(),
    client.from("vendor_change_requests").select("id, changes, previous, status, reason, created_at, reviewed_at")
      .eq("vendor_id", vendor.id).order("created_at", { ascending: false }).limit(10),
  ]);
  // stores of admins and staff stay off the home and stores pages until listed
  const team = viewer.profile.role === "admin" || viewer.profile.role === "staff";
  const teamRow = team
    ? (await client.from("vendors").select("team_listed, team_products_hidden").eq("id", vendor.id).maybeSingle()).data
    : null;
  const history = (requests.data ?? []) as ChangeRequest[];
  const pending = history.find((r) => r.status === "pending") ?? null;
  return data({
    lang,
    uid: viewer.user.id,
    team: team ? { listed: Boolean(teamRow?.team_listed), hideProducts: Boolean(teamRow?.team_products_hidden) } : null,
    // the form edits the pending values, so a new submission builds on them
    vendor: pending ? { ...vendor, ...(pending.changes as Partial<typeof vendor>) } : vendor,
    reviewed: vendor.status === "active",
    pending,
    history: history.filter((r) => r.status !== "pending" && r.status !== "cancelled"),
    documents: [] as VendorDocumentRow[],
    governorates: (govs.data ?? []) as GovRow[],
    areas: (areas.data ?? []) as AreaRow[],
    categories: (cats.data ?? []) as CatRow[],
    media: parseMediaSettings(mediaRow?.value),
    supabaseUrl: process.env.SUPABASE_URL ?? "",
  });
}

type ActionData = { ok: boolean; error?: string; pending?: boolean; unchanged?: boolean; team?: boolean };

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) return data<ActionData>({ ok: false, error: "db" }, { status: 503 });
  const viewer = await requirePanelAccess(client, lang, "vendor", request);
  const vendor = await fetchVendorRow(client, viewer.user.id);
  if (!vendor) return data<ActionData>({ ok: false, error: "no_store" }, { status: 400 });

  const form = await request.formData();
  if (form.get("intent") === "team_listing") {
    const { data: res, error } = await client.rpc("fn_vendor_set_team_listing", {
      p_listed: form.get("listed") === "on",
      p_hide_products: form.get("hide_products") === "on",
    });
    const r = res as { ok: boolean; reason?: string } | null;
    if (error || !r?.ok) return data<ActionData>({ ok: false, error: r?.reason ?? "server_error" }, { status: 400 });
    return { ok: true, team: true };
  }
  if (form.get("intent") === "cancel") {
    const { error } = await client.rpc("fn_vendor_cancel_store_change");
    return error ? data<ActionData>({ ok: false, error: error.message }, { status: 400 }) : { ok: true, unchanged: true };
  }
  const categoryIds = form.getAll("categoryIds").map(String).filter(Boolean);
  const update = {
    store_name_ar: String(form.get("store_name_ar") ?? "").trim(),
    store_name_en: String(form.get("store_name_en") ?? "").trim(),
    short_desc_ar: String(form.get("short_desc_ar") ?? "").trim(),
    short_desc_en: String(form.get("short_desc_en") ?? "").trim(),
    logo_path: String(form.get("logo_path") ?? "") || null,
    banner_path: String(form.get("banner_path") ?? "") || null,
    category_ids: categoryIds,
    first_name: String(form.get("first_name") ?? "").trim(),
    last_name: String(form.get("last_name") ?? "").trim(),
    phone: String(form.get("phone") ?? "").trim() || null,
    governorate_id: form.get("governorate_id") ? Number(form.get("governorate_id")) : null,
    area_id: form.get("area_id") ? Number(form.get("area_id")) : null,
    address1: String(form.get("address1") ?? "").trim(),
    address2: String(form.get("address2") ?? "").trim(),
    postal_code: String(form.get("postal_code") ?? "").trim(),
    socials: {
      facebook: String(form.get("social_facebook") ?? "").trim(),
      instagram: String(form.get("social_instagram") ?? "").trim(),
      x: String(form.get("social_x") ?? "").trim(),
      tiktok: String(form.get("social_tiktok") ?? "").trim(),
      whatsapp: String(form.get("social_whatsapp") ?? "").trim(),
    },
  };
  if (!update.store_name_ar || !update.store_name_en) {
    return data<ActionData>({ ok: false, error: "name_required" }, { status: 400 });
  }
  // area must belong to the chosen governorate (V-04 DoD, enforced again here)
  if (update.area_id && update.governorate_id) {
    const { data: area } = await client
      .from("areas")
      .select("id")
      .eq("id", update.area_id)
      .eq("governorate_id", update.governorate_id)
      .maybeSingle();
    if (!area) return data<ActionData>({ ok: false, error: "area_mismatch" }, { status: 400 });
  }
  if (vendor.status === "active") {
    const { data: res, error } = await client.rpc("fn_vendor_request_store_change", { p_changes: update });
    if (error?.message === "switch_blocked") throw redirect(`/${lang}/vendor/store?switch=blocked`);
    if (error) return data<ActionData>({ ok: false, error: error.message.includes("store_suspended") ? "store_suspended" : error.message }, { status: 400 });
    const r = res as { ok: boolean; reason?: string; unchanged?: boolean };
    if (!r.ok) return data<ActionData>({ ok: false, error: r.reason ?? "failed" }, { status: 400 });
    return { ok: true, pending: !r.unchanged, unchanged: Boolean(r.unchanged) };
  }
  const { error } = await client.from("vendors").update(update).eq("id", vendor.id);
  if (error?.message === "switch_blocked") throw redirect(`/${lang}/vendor/store?switch=blocked`);
  if (error) return data<ActionData>({ ok: false, error: error.message }, { status: 400 });
  return { ok: true };
}

export default function VendorStoreSettings({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const lang = loaderData.lang;
  const isAr = lang === "ar";
  const fetcher = useFetcher<ActionData>();
  const toast = useToast();
  const vendor = loaderData.vendor;
  const [logoPicker, setLogoPicker] = useState(false);
  const [bannerPicker, setBannerPicker] = useState(false);
  const [logoPath, setLogoPath] = useState(vendor.logo_path ?? "");
  const [bannerPath, setBannerPath] = useState(vendor.banner_path ?? "");
  const [govId, setGovId] = useState(vendor.governorate_id ? String(vendor.governorate_id) : "");
  const [areaId, setAreaId] = useState(vendor.area_id ? String(vendor.area_id) : "");
  const lastToast = useRef<string | null>(null);
  const [tab, setTab] = useState<"front" | "contact" | "team" | "history">("front");
  const [shown, setShown] = useState({
    name: (isAr ? vendor.store_name_ar : vendor.store_name_en) || vendor.store_name_ar,
    desc: (isAr ? vendor.short_desc_ar : vendor.short_desc_en) ?? "",
  });
  const [dirty, setDirty] = useState(false);
  useEffect(() => { if (fetcher.state === "idle" && fetcher.data?.ok) setDirty(false); }, [fetcher.state, fetcher.data]);

  /* one toast per completed action; the lastToast ref guard makes the
     extra dep-triggered runs (t/locale change) no-ops */
  useEffect(() => {
    if (fetcher.state !== "idle" || !fetcher.data) return;
    const stamp = fetcher.data.ok ? "ok" : (fetcher.data.error ?? "err");
    if (lastToast.current === stamp) return;
    lastToast.current = stamp;
    if (fetcher.data.ok && fetcher.data.team) toast.showToast("success", t("teamListing.saved"));
    else if (fetcher.data.ok) toast.showToast("success", t(fetcher.data.pending ? "storeChange.sent" : fetcher.data.unchanged ? "storeChange.nothing" : "vendorStore.saved"));
    else if (fetcher.data.error === "store_suspended") toast.showToast("error", t("verify.suspendedAction"));
    else if (fetcher.data.error === "area_mismatch") toast.showToast("error", t("vendorOnboarding.errors.area_required"));
    else toast.showToast("error", t("errors.generic"));
  }, [fetcher.state, fetcher.data, toast, t]);

  const areas = loaderData.areas.filter((a) => a.governorate_id === Number(govId));
  const [selectedCats, setSelectedCats] = useState<string[]>(vendor.category_ids ?? []);

  const roots = loaderData.categories.filter((c) => c.parent_id === null);
  const lookups = {
    categories: new Map(loaderData.categories.map((c) => [c.id, isAr ? c.name_ar : c.name_en])),
    governorates: new Map(loaderData.governorates.map((g) => [String(g.id), isAr ? g.name_ar : g.name_en])),
    areas: new Map(loaderData.areas.map((a) => [String(a.id), isAr ? a.name_ar : a.name_en])),
    supabaseUrl: loaderData.supabaseUrl,
  };

  const tabs = [
    { key: "front" as const, label: t("vendorStore.tab.front") },
    { key: "contact" as const, label: t("vendorStore.tab.contact") },
    ...(loaderData.team ? [{ key: "team" as const, label: t("teamListing.title") }] : []),
    ...(loaderData.history.length ? [{ key: "history" as const, label: t("storeChange.history"), n: loaderData.history.length }] : []),
  ];
  const formTab = tab === "front" || tab === "contact";

  return (
    <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-4">
      <div>
        <h1 className="text-xl font-black text-text">{t("vendorStore.title")}</h1>
        {loaderData.reviewed ? <p className="mt-1 text-sm text-text-muted">{t("storeChange.intro")}</p> : null}
      </div>

      {loaderData.pending ? (
        <details className="rounded-xl border border-info/30 bg-info-soft" role="status">
          <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2.5 px-4 py-2.5 text-sm">
            <span aria-hidden="true" className="size-2 rounded-full bg-info" />
            <span className="min-w-0 flex-1 text-text">
              <b>{t("storeChange.pendingTitle")}</b>{" "}
              <span className="num text-xs text-text-muted">· {new Date(loaderData.pending.created_at).toLocaleString(isAr ? "ar-EG-u-nu-latn" : "en-GB")}</span>
            </span>
            <span className="text-xs font-extrabold text-action">{t("storeChange.showChanges")}</span>
          </summary>
          <div className="flex flex-col gap-3 border-t border-info/20 px-4 py-3">
            <p className="text-xs text-text-muted">{t("storeChange.pendingHint")}</p>
            <div className="rounded-lg bg-surface p-3"><ChangeDiff changes={loaderData.pending.changes} previous={loaderData.pending.previous} lookups={lookups} /></div>
            <fetcher.Form method="post">
              <input type="hidden" name="intent" value="cancel" />
              <Button type="submit" size="sm" variant="ghost" className="text-danger">{t("storeChange.cancel")}</Button>
            </fetcher.Form>
          </div>
        </details>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="flex min-w-0 flex-col gap-4">
      <nav className="-mx-3 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:px-0" aria-label={t("vendorStore.title")}>
        <ul className="flex w-max gap-1 border-b border-border">
          {tabs.map((item) => (
            <li key={item.key}>
              <button type="button" onClick={() => setTab(item.key)} aria-current={tab === item.key ? "page" : undefined}
                className={`-mb-px flex h-11 cursor-pointer items-center gap-2 whitespace-nowrap border-b-2 px-3.5 text-sm font-extrabold ${tab === item.key ? "border-action text-text" : "border-transparent text-text-muted hover:text-text"}`}>
                {item.label}
                {"n" in item ? <span className="num rounded-full bg-surface-alt px-2 text-2xs text-text-muted">{item.n}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      {tab === "team" && loaderData.team ? (
        <Card>
          <CardBody className="p-5">
            <fetcher.Form method="post" className="flex flex-col gap-3" key={`${loaderData.team.listed}-${loaderData.team.hideProducts}`}>
              <input type="hidden" name="intent" value="team_listing" />
              <div>
                <h2 className="font-extrabold text-text">{t("teamListing.title")}</h2>
                <p className="text-sm text-text-muted">{t("teamListing.hint")}</p>
              </div>
              <label className="flex items-start gap-2 text-sm text-text">
                <input type="checkbox" name="listed" defaultChecked={loaderData.team.listed} className="mt-0.5 size-4 accent-[var(--color-action)]" />
                <span><b>{t("teamListing.listed")}</b><span className="block text-xs text-text-muted">{t("teamListing.listedHint")}</span></span>
              </label>
              <label className="flex items-start gap-2 text-sm text-text">
                <input type="checkbox" name="hide_products" defaultChecked={loaderData.team.hideProducts} className="mt-0.5 size-4 accent-[var(--color-action)]" />
                <span><b>{t("teamListing.hideProducts")}</b><span className="block text-xs text-text-muted">{t("teamListing.hideProductsHint")}</span></span>
              </label>
              <div className="flex justify-end">
                <Button type="submit" size="sm" loading={fetcher.state !== "idle" && fetcher.formData?.get("intent") === "team_listing"}>
                  <CheckIcon aria-hidden="true" className="size-4" />
                  {t("teamListing.save")}
                </Button>
              </div>
            </fetcher.Form>
          </CardBody>
        </Card>
      ) : null}

      <fetcher.Form method="post" className={`flex flex-col gap-4 ${formTab ? "" : "hidden"}`}
        onChange={() => setDirty(true)}>
        <Card className={tab === "front" ? "" : "hidden"}>
          <CardBody className="flex flex-col gap-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="store_name_ar" name="store_name_ar" label={t("vendorOnboarding.step1.nameAr")} defaultValue={vendor.store_name_ar} required
                onInput={(e) => { if (isAr) setShown((v) => ({ ...v, name: e.currentTarget.value })); }} />
              <Input id="store_name_en" name="store_name_en" label={t("vendorOnboarding.step1.nameEn")} defaultValue={vendor.store_name_en} dir="ltr" required
                onInput={(e) => { if (!isAr) setShown((v) => ({ ...v, name: e.currentTarget.value })); }} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="short_desc_ar" name="short_desc_ar" label={t("vendorOnboarding.step1.shortDescAr")} defaultValue={vendor.short_desc_ar} optional
                onInput={(e) => { if (isAr) setShown((v) => ({ ...v, desc: e.currentTarget.value })); }} />
              <Input id="short_desc_en" name="short_desc_en" label={t("vendorOnboarding.step1.shortDescEn")} defaultValue={vendor.short_desc_en} dir="ltr" optional
                onInput={(e) => { if (!isAr) setShown((v) => ({ ...v, desc: e.currentTarget.value })); }} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-sm font-bold text-text">{t("vendorOnboarding.step1.categories")}<FieldMark required /></p>
              <div className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-border bg-surface p-3 sm:grid-cols-2">
                {roots.map((root) => {
                  const subs = loaderData.categories.filter((c) => c.parent_id === root.id);
                  return (
                    <details key={root.id} className="rounded-md bg-surface-tint p-2">
                      <summary className="cursor-pointer list-none text-sm font-bold text-text">
                        {isAr ? root.name_ar : root.name_en}
                      </summary>
                      <div className="mt-1.5 flex flex-col gap-1 ps-4">
                        {[root, ...subs].map((cat) => (
                          <label key={cat.id} className="flex items-center gap-2 text-sm text-text">
                            <input
                              type="checkbox"
                              name="categoryIds"
                              value={cat.id}
                              className="size-4 accent-[var(--color-action)]"
                              checked={selectedCats.includes(cat.id)}
                              onChange={(e) =>
                                setSelectedCats((current) =>
                                  e.target.checked
                                    ? [...current, cat.id]
                                    : current.filter((id) => id !== cat.id),
                                )
                              }
                            />
                            {isAr ? cat.name_ar : cat.name_en}
                          </label>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-bold text-text">{t("vendorOnboarding.step1.logo")}<FieldMark optional /></span>
                <input type="hidden" name="logo_path" value={logoPath} />
                <div className="flex items-center gap-3">
                  <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-surface-tint">
                    {logoPath ? (
                      <MediaImage path={logoPath} alt="" width={64} height={64} supabaseUrl={loaderData.supabaseUrl} className="size-full object-cover" />
                    ) : (
                      <span className="text-2xs text-text-faint">—</span>
                    )}
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => setLogoPicker(true)}>
                    {t("media.picker.choose")}
                  </Button>
                </div>
                <MediaPickerDialog
                  open={logoPicker}
                  onClose={() => setLogoPicker(false)}
                  title={t("vendorOnboarding.step1.logo")}
                  settings={loaderData.media}
                  uid={loaderData.uid}
                  supabaseUrl={loaderData.supabaseUrl}
                  mode="single"
                  kinds={["image"]}
                  onConfirm={(files) => {
                    if (files[0]) setLogoPath(files[0].path);
                  }}
                />
                <StoreImageSize kind="logo" path={logoPath} />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-bold text-text">{t("vendorOnboarding.step1.banner")}<FieldMark optional /></span>
                <input type="hidden" name="banner_path" value={bannerPath} />
                <div className="flex items-center gap-3">
                  <div className="flex aspect-[4/1] w-48 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-surface-tint">
                    {bannerPath ? (
                      <MediaImage path={bannerPath} alt="" width={192} height={48} supabaseUrl={loaderData.supabaseUrl} className="size-full object-cover" />
                    ) : (
                      <span className="text-2xs text-text-faint">—</span>
                    )}
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => setBannerPicker(true)}>
                    {t("media.picker.choose")}
                  </Button>
                </div>
                <MediaPickerDialog
                  open={bannerPicker}
                  onClose={() => setBannerPicker(false)}
                  title={t("vendorOnboarding.step1.banner")}
                  settings={loaderData.media}
                  uid={loaderData.uid}
                  supabaseUrl={loaderData.supabaseUrl}
                  mode="single"
                  kinds={["image"]}
                  onConfirm={(files) => {
                    if (files[0]) setBannerPath(files[0].path);
                  }}
                />
                <StoreImageSize kind="cover" path={bannerPath} />
              </div>
            </div>
          </CardBody>
        </Card>

        <Card className={tab === "contact" ? "" : "hidden"}>
          <CardBody className="flex flex-col gap-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="first_name" name="first_name" label={<>{t("vendorOnboarding.step2.firstName")}<FieldMark required /></>} defaultValue={vendor.first_name} />
              <Input id="last_name" name="last_name" label={<>{t("vendorOnboarding.step2.lastName")}<FieldMark required /></>} defaultValue={vendor.last_name} />
            </div>
            <Input id="phone" name="phone" label={<>{t("vendorOnboarding.step2.phone")}<FieldMark required /></>} defaultValue={vendor.phone ?? ""} dir="ltr" inputClassName="text-start" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                id="governorate_id"
                name="governorate_id"
                label={<>{t("vendorOnboarding.step2.governorate")}<FieldMark required /></>}
                value={govId}
                onChange={(e) => {
                  setGovId(e.target.value);
                  setAreaId(""); // US-03 edge: an area from the old governorate is invalid
                }}
                options={[
                  { value: "", label: t("common.choose") },
                  ...loaderData.governorates.map((g) => ({ value: String(g.id), label: isAr ? g.name_ar : g.name_en })),
                ]}
              />
              <Select
                id="area_id"
                name="area_id"
                label={<>{t("vendorOnboarding.step2.area")}<FieldMark required /></>}
                value={areaId}
                disabled={!govId}
                options={[
                  { value: "", label: t("common.choose") },
                  ...areas.map((a) => ({ value: String(a.id), label: isAr ? a.name_ar : a.name_en })),
                ]}
                onChange={(e) => setAreaId(e.target.value)}
              />
            </div>
            <Input id="address1" name="address1" label={<>{t("vendorOnboarding.step2.address1")}<FieldMark required /></>} defaultValue={vendor.address1} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="address2" name="address2" label={t("vendorOnboarding.step2.address2")} defaultValue={vendor.address2} optional />
              <Input id="postal_code" name="postal_code" label={t("vendorOnboarding.step2.postal")} defaultValue={vendor.postal_code} optional />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {(["facebook", "instagram", "x", "tiktok", "whatsapp"] as const).map((platform) => (
                <Input
                  key={platform}
                  id={`social_${platform}`}
                  name={`social_${platform}`}
                  label={t(`vendorOnboarding.socials.${platform}`)}
                  defaultValue={vendor.socials?.[platform] ?? ""}
                  dir="ltr"
                  optional
                />
              ))}
            </div>
          </CardBody>
        </Card>

        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 shadow-[0_-4px_16px_rgba(38,33,31,0.08)] max-lg:bottom-16">
          <p className="min-w-0 flex-1 text-sm text-text-muted">
            {dirty ? <b className="text-text">{t("vendorStore.unsaved")} </b> : null}
            {loaderData.reviewed ? t("vendorStore.reviewNote") : null}
          </p>
          <Button type="submit" loading={fetcher.state !== "idle" && !fetcher.formData?.get("intent")}>
            <CheckIcon aria-hidden="true" className="size-4" />
            {t(loaderData.reviewed ? "storeChange.submit" : "vendorStore.save")}
          </Button>
        </div>
      </fetcher.Form>

      {tab === "history" && loaderData.history.length ? (
        <section className="rounded-xl border border-border bg-surface">
          <ol className="divide-y divide-border">
            {loaderData.history.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 px-4 py-3">
                <p className="flex flex-wrap items-center gap-2 text-sm">
                  <b className={r.status === "approved" ? "text-success-strong" : "text-danger"}>{t(`storeChange.status.${r.status}`)}</b>
                  <span className="num text-xs text-text-muted">{new Date(r.reviewed_at ?? r.created_at).toLocaleString(isAr ? "ar-EG-u-nu-latn" : "en-GB")}</span>
                </p>
                {r.reason ? <p className="text-xs text-text"><b>{t("storeChange.reason")}:</b> {r.reason}</p> : null}
                <ChangeDiff changes={r.changes} previous={r.previous} lookups={lookups} />
              </li>
            ))}
          </ol>
        </section>
      ) : null}
      </div>

      {/* how buyers will see the store, updated while typing */}
      <aside className="flex flex-col gap-2 lg:sticky lg:top-20">
        <p className="text-xs font-extrabold text-text-muted">{t("vendorStore.previewTitle")}</p>
        <div className="overflow-hidden rounded-2xl border border-border bg-surface">
          <div className="aspect-[4/1] bg-surface-tint">
            {bannerPath ? <MediaImage path={bannerPath} alt="" width={480} height={120} supabaseUrl={loaderData.supabaseUrl} className="size-full object-cover" /> : null}
          </div>
          <div className="flex items-end gap-3 px-4 pb-4">
            <span className="relative z-[1] -mt-7 flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-[3px] border-surface bg-surface-tint">
              {logoPath ? <MediaImage path={logoPath} alt="" width={64} height={64} supabaseUrl={loaderData.supabaseUrl} className="size-full object-cover" /> : null}
            </span>
            <div className="flex min-w-0 flex-col pt-2">
              <b className="truncate text-text">{shown.name}</b>
              {shown.desc ? <span className="line-clamp-2 text-xs text-text-muted">{shown.desc}</span> : null}
            </div>
          </div>
        </div>
      </aside>
      </div>
    </div>
  );
}


/** H-06: friendly route error page (500s log a CORERR id; 403/404 keep their message) */
export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

/** H-24: shown while the client hydrates / while the loader streams — stable shapes, CLS 0. */
export function HydrateFallback() {
  return <VendorStoreSkeleton />;
}
