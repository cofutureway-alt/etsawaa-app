import { useEffect, useRef, useState } from "react";
import type { Route } from "./+types/store";
import { data, redirect, useFetcher } from "react-router";
import { useTranslation } from "react-i18next";
import {
  Button,
  Card,
  CardBody,
  useToast,
  CheckIcon,
} from "~/components/ui";
import { MediaImage } from "~/features/media/components/media-ui";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { fetchVendorRow, type VendorDocumentRow } from "~/features/vendor/api";
import { parseMediaSettings } from "~/lib/media.shared";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";
import { ChangeDiff, type ChangeRequest } from "~/features/vendor/components/ChangeDiff";
import { VendorStoreSkeleton } from "~/skeletons/vendor/store";
import { StoreFormFields } from "~/features/vendor/components/StoreFormFields";
import { readStoreForm, type AreaRow, type CatRow, type GovRow } from "~/features/vendor/store-form";


/**
 * /vendor/store — store settings (V-10): edit the store profile the vendor
 * filled during onboarding. RLS-protected owner columns; status/verification
 * stay server-managed. Once the store is active, changes are not applied
 * directly: they become a change request an admin approves or rejects
 * (fn_vendor_request_store_change; a DB trigger refuses direct writes). The
 * form shows the pending values, the banner the old → new diff.
 */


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
  const update = readStoreForm(form);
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
  const lastToast = useRef<string | null>(null);
  const [tab, setTab] = useState<"front" | "contact" | "team" | "history">("front");
  const [shown, setShown] = useState({
    name: (isAr ? vendor.store_name_ar : vendor.store_name_en) || vendor.store_name_ar,
    desc: (isAr ? vendor.short_desc_ar : vendor.short_desc_en) ?? "",
    logo: vendor.logo_path ?? "",
    banner: vendor.banner_path ?? "",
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
        <StoreFormFields vendor={vendor} categories={loaderData.categories} governorates={loaderData.governorates} areas={loaderData.areas}
          media={loaderData.media} uid={loaderData.uid} supabaseUrl={loaderData.supabaseUrl} lang={lang}
          section={tab === "contact" ? "contact" : "front"} onPreview={(patch) => setShown((v) => ({ ...v, ...patch }))} />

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
            {shown.banner ? <MediaImage path={shown.banner} alt="" width={480} height={120} supabaseUrl={loaderData.supabaseUrl} className="size-full object-cover" /> : null}
          </div>
          <div className="flex items-end gap-3 px-4 pb-4">
            <span className="relative z-[1] -mt-7 flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border-[3px] border-surface bg-surface-tint">
              {shown.logo ? <MediaImage path={shown.logo} alt="" width={64} height={64} supabaseUrl={loaderData.supabaseUrl} className="size-full object-cover" /> : null}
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
