import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import type { Route } from "./+types/bundles";
import { PanelBundlesSkeleton } from "~/skeletons/bundles";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { foldSearch } from "~/lib/search-fold";
import { BUNDLE_TABS, bundleDate, bundleTab, money, pick, type Bundle, type BundleTab } from "~/features/bundles/api";
import { BundleChip, BundleTabs, BundleThumbs, panelField } from "~/components/bundles/BundleBits";
import { LayersIcon, SearchIcon } from "~/components/ui/icons";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw new Response("db", { status: 503 });
  await requirePanelAccess(client, lang, "admin", request);
  const { data, error } = await client.rpc("fn_admin_bundles");
  if (error) throw new Error(error.message);
  return { lang, rows: (data ?? []) as Bundle[] };
}

// drafts belong to the merchant and never reach this list
const TABS = BUNDLE_TABS.filter((k) => k !== "draft");

export default function AdminBundles({ loaderData }: Route.ComponentProps) {
  const { lang, rows } = loaderData;
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [store, setStore] = useState("");
  const count = (key: BundleTab) => (key === "all" ? rows.length : rows.filter((b) => bundleTab(b.state) === key).length);
  const tab: BundleTab = TABS.find((x) => x === params.get("tab")) ?? (count("pending") > 0 ? "pending" : "all");
  const stores = [...new Map(rows.map((b) => [b.vendor.id, pick(lang, b.vendor.name_ar, b.vendor.name_en)]))];
  const shown = useMemo(() => {
    const words = foldSearch(query).split(/\s+/).filter(Boolean);
    return rows.filter((b) => (tab === "all" || bundleTab(b.state) === tab) && (!store || b.vendor.id === store) && words.every((w) =>
      foldSearch([b.name_ar, b.name_en, b.vendor.name_ar, b.vendor.name_en, ...b.items.flatMap((i) => [i.name_ar, i.name_en])].join(" ")).includes(w)));
  }, [rows, tab, query, store]);
  const link = (b: Bundle) => (
    <Link to={`/${lang}/admin/bundles/${b.id}`} className={`inline-flex min-h-10 items-center rounded-md px-4 text-xs font-extrabold transition-colors duration-150 ${b.state === "pending" ? "bg-action text-on-action hover:bg-action-hover" : "border border-border-strong bg-surface text-text hover:bg-surface-tint"}`}>
      {t(b.state === "pending" ? "abundles.review" : "abundles.open")}
    </Link>
  );
  const info = (b: Bundle) => (
    <div className="min-w-0">
      <p className="max-w-[280px] text-sm font-extrabold leading-snug text-text">{pick(lang, b.name_ar, b.name_en)}</p>
      <p className="num mt-0.5 text-2xs text-text-muted">{t("vbundles.pieces", { count: b.pieces })}{b.submitted_at ? ` · ${t("abundles.sent", { date: bundleDate(b.submitted_at, lang) })}` : ""}</p>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-black text-text sm:text-2xl">{t("abundles.title")}</h1>
        <p className="mt-1 text-sm text-text-muted">{t("abundles.subtitle")}</p>
      </div>
      <BundleTabs label={t("vbundles.filter")} current={tab} tabs={TABS.map((key) => ({ key, label: t(`vbundles.tab.${key}`), n: count(key) }))}
        onPick={(key) => setParams({ tab: key }, { replace: true, preventScrollReset: true })} />
      <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
        <label className="relative">
          <span className="sr-only">{t("vbundles.search")}</span>
          <SearchIcon className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" />
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("abundles.searchPh")} className={`${panelField} ps-9`} />
        </label>
        <select value={store} onChange={(e) => setStore(e.target.value)} aria-label={t("abundles.store")} className={panelField}>
          <option value="">{t("abundles.store")}: {t("common.all")}</option>
          {stores.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
        </select>
      </div>

      {shown.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface px-4 py-14 text-center shadow-1">
          <LayersIcon className="mx-auto size-10 text-ink" />
          <p className="mt-3 text-base font-extrabold text-text">{t("abundles.none")}</p>
          <p className="mt-1 text-sm text-text-muted">{t("abundles.noneBody")}</p>
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto rounded-lg border border-border bg-surface shadow-1 md:block">
            <table className="w-full border-collapse text-sm">
              <thead><tr className="border-b border-border bg-[#faf7f7]">
                {[t("vbundles.col.bundle"), t("abundles.store"), t("vbundles.col.state"), t("vbundles.col.price"), t("vbundles.col.save"), t("vbundles.col.sold"), t("vbundles.col.actions")].map((c) => <th key={c} scope="col" className="whitespace-nowrap px-4 py-3 text-start text-xs font-extrabold text-text-muted">{c}</th>)}
              </tr></thead>
              <tbody>
                {shown.map((b) => (
                  <tr key={b.id} className="border-b border-border last:border-b-0 hover:bg-surface-tint">
                    <td className="px-4 py-3"><div className="flex items-center gap-3"><BundleThumbs bundle={b} />{info(b)}</div></td>
                    <td className="px-4 py-3 text-sm font-bold text-text">{pick(lang, b.vendor.name_ar, b.vendor.name_en)}</td>
                    <td className="px-4 py-3"><BundleChip state={b.state} /></td>
                    <td className="num whitespace-nowrap px-4 py-3"><strong className="block font-black text-text">{money(b.price ?? 0, lang)}</strong><span className="text-2xs text-text-muted">{t("vbundles.insteadOf", { amount: money(b.total, lang) })}</span></td>
                    <td className="num whitespace-nowrap px-4 py-3 font-extrabold text-success-strong">{b.save ? money(b.save, lang) : "—"}</td>
                    <td className="num px-4 py-3 font-bold text-text">{b.sold}</td>
                    <td className="px-4 py-3">{link(b)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="flex flex-col gap-3.5 md:hidden">
            {shown.map((b) => (
              <li key={b.id} className="rounded-lg border border-border bg-surface p-3 shadow-1">
                <div className="flex items-start gap-3"><BundleThumbs bundle={b} tile="h-[62px] w-[36px]" /><div className="min-w-0 flex-1">{info(b)}<p className="mt-1 text-xs font-bold text-text-muted">{pick(lang, b.vendor.name_ar, b.vendor.name_en)}</p></div></div>
                <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
                  <span><strong className="num block text-sm font-black text-text">{money(b.price ?? 0, lang)}</strong><BundleChip state={b.state} /></span>{link(b)}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

export function HydrateFallback() {
  return <PanelBundlesSkeleton />;
}
