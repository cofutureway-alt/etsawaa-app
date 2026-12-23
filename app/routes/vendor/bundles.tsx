import { useEffect, useMemo, useState } from "react";
import { Link, data, useFetcher, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import type { Route } from "./+types/bundles";
import { PanelBundlesSkeleton } from "~/skeletons/bundles";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { fetchVendorRow } from "~/features/vendor/api";
import { foldSearch } from "~/lib/search-fold";
import { BUNDLE_TABS, bundleDate, bundleTab, money, pick, type Bundle, type BundleTab } from "~/features/bundles/api";
import { BundleChip, BundleTabs, BundleThumbs, panelField } from "~/components/bundles/BundleBits";
import { Button, Dialog, useToast } from "~/components/ui";
import { CopyIcon, EyeIcon, FilterIcon, LayersIcon, PauseIcon, PencilIcon, PlayIcon, PlusIcon, SearchIcon, TrashIcon } from "~/components/ui/icons";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw Response.redirect(new URL(`/${lang}/auth/login?error=db`, request.url).toString(), 302);
  const viewer = await requirePanelAccess(client, lang, "vendor", request);
  const vendor = await fetchVendorRow(client, viewer.user.id);
  if (!vendor) throw Response.redirect(new URL(`/${lang}/vendor/onboarding`, request.url).toString(), 302);
  const { data: rows, error } = await client.rpc("fn_vendor_bundles");
  if (error) throw new Error(error.message);
  return { lang, rows: (rows ?? []) as Bundle[], underReview: vendor.status === "pending" };
}

type ActionResult = { ok: boolean; reason?: string; action?: string; at: number };

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) return data<ActionResult>({ ok: false, at: Date.now() }, { status: 503 });
  await requirePanelAccess(client, lang, "vendor", request);
  const form = await request.formData();
  const act = String(form.get("action") ?? "");
  const { data: res, error } = await client.rpc("fn_vendor_bundle_action", { p_id: String(form.get("id") ?? ""), p_action: act });
  if (error) return data<ActionResult>({ ok: false, at: Date.now() }, { status: 400 });
  const r = res as { ok: boolean; reason?: string };
  return data<ActionResult>({ ...r, action: act, at: Date.now() });
}

const SORTS = ["new", "sold", "price", "save"] as const;

export default function VendorBundles({ loaderData }: Route.ComponentProps) {
  const { lang, rows, underReview } = loaderData;
  const { t } = useTranslation();
  const toast = useToast();
  const fetcher = useFetcher<ActionResult>();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [product, setProduct] = useState("");
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [sort, setSort] = useState<(typeof SORTS)[number]>("new");
  const [open, setOpen] = useState(false);
  const [doomed, setDoomed] = useState<Bundle | null>(null);

  const result = fetcher.data;
  useEffect(() => {
    if (!result) return;
    if (result.ok) toast.showToast("success", t(`vbundles.done.${result.action}`));
    else toast.showToast("error", t(result.reason ? `vbundles.err.${result.reason}` : "errors.generic", { defaultValue: t("errors.generic") }));
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  const tab = BUNDLE_TABS.find((x) => x === params.get("tab")) ?? "all";
  const setTab = (key: BundleTab) => setParams(key === "all" ? {} : { tab: key }, { replace: true, preventScrollReset: true });
  const products = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of rows) for (const i of b.items) map.set(i.product_id, pick(lang, i.name_ar, i.name_en));
    return [...map].sort((a, b) => a[1].localeCompare(b[1], lang));
  }, [rows, lang]);

  const shown = useMemo(() => {
    const words = foldSearch(query).split(/\s+/).filter(Boolean);
    const lo = min === "" ? null : Number(min) * 100, hi = max === "" ? null : Number(max) * 100;
    const list = rows.filter((b) => {
      if (tab !== "all" && bundleTab(b.state) !== tab) return false;
      if (product && !b.items.some((i) => i.product_id === product)) return false;
      if ((lo != null && (b.price ?? 0) < lo) || (hi != null && (b.price ?? 0) > hi)) return false;
      const hay = foldSearch([b.name_ar, b.name_en, ...b.items.flatMap((i) => [i.name_ar, i.name_en])].join(" "));
      return words.every((w) => hay.includes(w));
    });
    if (sort === "sold") list.sort((a, b) => b.sold - a.sold);
    if (sort === "price") list.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    if (sort === "save") list.sort((a, b) => (b.save ?? 0) - (a.save ?? 0));
    return list;
  }, [rows, tab, query, product, min, max, sort]);

  const act = (b: Bundle, action: string) => void fetcher.submit({ id: b.id, action }, { method: "post" });
  const clear = () => { setQuery(""); setProduct(""); setMin(""); setMax(""); setTab("all"); };
  const name = (b: Bundle) => pick(lang, b.name_ar, b.name_en) || t("vbundles.untitled");
  const newButton = underReview ? null : (
    <Link to={`/${lang}/vendor/bundles/new`} className="inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-md bg-action px-[18px] text-sm font-extrabold text-on-action transition-colors duration-150 hover:bg-action-hover">
      <PlusIcon className="size-4" />{t("vbundles.new")}
    </Link>
  );
  const note = (b: Bundle) => (
    <>
      {b.review_note && (b.state === "changes" || b.state === "rejected") ? <p className="mt-1 max-w-[260px] text-xs font-bold leading-relaxed text-danger"><bdi>{t(b.state === "rejected" ? "vbundles.rejectedWhy" : "vbundles.required", { note: b.review_note })}</bdi></p> : null}
      {b.state === "blocked" || b.state === "no_saving" ? <p className="mt-1 max-w-[260px] text-xs font-bold leading-relaxed text-warning-strong">{t(`vbundles.hint.${b.state}`)}</p> : null}
    </>
  );
  const subline = (b: Bundle) => [
    t("vbundles.pieces", { count: b.pieces }),
    b.state === "scheduled" && b.starts_at ? t("vbundles.startsOn", { date: bundleDate(b.starts_at, lang) }) : b.ends_at ? t("bundles.endsOn", { date: bundleDate(b.ends_at, lang) }) : "",
  ].filter(Boolean).join(lang === "en" ? ", " : "، ");
  const price = (b: Bundle) => (
    <>
      <strong className="num block text-sm font-black text-text">{b.price ? money(b.price, lang) : t("vbundles.noPrice")}</strong>
      <span className="num text-2xs text-text-muted">{b.price ? t("vbundles.insteadOf", { amount: money(b.total, lang) }) : t("vbundles.itemsTotal", { amount: money(b.total, lang) })}</span>
    </>
  );
  const actions = (b: Bundle) => {
    const cls = "flex size-9 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-text-muted transition-colors duration-150 hover:bg-surface-tint hover:text-text disabled:cursor-not-allowed disabled:opacity-40 max-md:size-11";
    const busy = fetcher.state !== "idle";
    const canPause = b.status === "approved";
    return (
      <div className="flex items-center gap-1.5">
        {b.state === "rejected" ? null : <Link to={`/${lang}/vendor/bundles/${b.id}/edit`} aria-label={t("vbundles.edit")} title={t("vbundles.edit")} className={cls}><PencilIcon className="size-4" /></Link>}
        <button type="button" aria-label={t("vbundles.copy")} title={t("vbundles.copy")} disabled={busy} onClick={() => act(b, "duplicate")} className={cls}><CopyIcon className="size-4" /></button>
        <button type="button" aria-label={t(b.paused ? "vbundles.resume" : "vbundles.pause")} title={t(b.paused ? "vbundles.resume" : "vbundles.pause")} disabled={busy || !canPause} onClick={() => act(b, b.paused ? "resume" : "pause")} className={cls}>{b.paused ? <PlayIcon className="size-4" /> : <PauseIcon className="size-4" />}</button>
        <button type="button" aria-label={t("vbundles.archive")} title={t("vbundles.archive")} disabled={busy} onClick={() => setDoomed(b)} className={`${cls} hover:text-danger`}><TrashIcon className="size-4" /></button>
        {b.state === "live" ? <Link to={`/${lang}/bundle/${encodeURIComponent(b.slug)}`} aria-label={t("vbundles.viewSite")} title={t("vbundles.viewSite")} className={cls}><EyeIcon className="size-4" /></Link> : null}
      </div>
    );
  };
  const label = "flex min-w-0 flex-col gap-1.5 text-xs font-extrabold text-text";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-black text-text sm:text-2xl">{t("vbundles.title")}</h1>
          <p className="mt-1 hidden text-sm text-text-muted sm:block">{t("vbundles.subtitle")}</p>
        </div>
        {newButton}
      </div>
      {underReview ? <p role="status" className="rounded-lg border border-warning/50 bg-warning-soft p-3.5 text-sm font-bold text-text">{t("vbundles.underReview")}</p> : null}

      {rows.length === 0 ? (
        <div className="rounded-lg border border-border bg-surface px-4 py-14 text-center shadow-1">
          <LayersIcon className="mx-auto size-10 text-ink" />
          <h2 className="mt-3 text-lg font-black text-text">{t("vbundles.none.title")}</h2>
          <p className="mx-auto mb-5 mt-1.5 max-w-md text-sm leading-relaxed text-text-muted">{t("vbundles.none.body")}</p>
          {newButton}
        </div>
      ) : (
        <>
          <BundleTabs label={t("vbundles.filter")} current={tab} onPick={setTab}
            tabs={BUNDLE_TABS.map((key) => ({ key, label: t(`vbundles.tab.${key}`), n: key === "all" ? rows.length : rows.filter((b) => bundleTab(b.state) === key).length }))} />

          <div className="flex flex-col gap-3 md:rounded-lg md:border md:border-border md:bg-surface md:p-4 md:shadow-1">
            <div className="flex items-end gap-2 md:hidden">
              <label className="relative min-w-0 flex-1">
                <span className="sr-only">{t("vbundles.search")}</span>
                <SearchIcon className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-text-muted" />
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("vbundles.searchPh")} className={`${panelField} ps-9`} />
              </label>
              <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border-strong bg-surface px-4 text-sm font-extrabold text-text"><FilterIcon className="size-4" />{t("vbundles.filter")}</button>
            </div>
            <div className={`${open ? "grid" : "hidden"} gap-3 md:grid md:grid-cols-[1.5fr_1fr_1.1fr_1fr]`}>
              <label className={`${label} max-md:hidden`}>{t("vbundles.search")}
                <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("vbundles.searchPh")} className={`${panelField} font-normal`} />
              </label>
              <label className={label}>{t("vbundles.contains")}
                <select value={product} onChange={(e) => setProduct(e.target.value)} className={`${panelField} font-normal`}>
                  <option value="">{t("vbundles.allProducts")}</option>
                  {products.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
                </select>
              </label>
              <div className={label} role="group" aria-label={t("vbundles.col.price")}>{t("vbundles.col.price")}
                <div className="flex items-center gap-2">
                  <input type="number" min={0} inputMode="numeric" value={min} onChange={(e) => setMin(e.target.value)} aria-label={t("bundles.f.from")} placeholder={t("bundles.f.from")} className={`num ${panelField} font-normal`} />
                  <span aria-hidden="true">–</span>
                  <input type="number" min={0} inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} aria-label={t("bundles.f.to")} placeholder={t("bundles.f.to")} className={`num ${panelField} font-normal`} />
                </div>
              </div>
              <label className={label}>{t("vbundles.sort")}
                <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className={`${panelField} font-normal`}>
                  {SORTS.map((s) => <option key={s} value={s}>{t(`vbundles.sort.${s}`)}</option>)}
                </select>
              </label>
            </div>
          </div>

          {shown.length === 0 ? (
            <div className="rounded-lg border border-border bg-surface px-4 py-12 text-center shadow-1">
              <p className="text-base font-extrabold text-text">{t("vbundles.zero.title")}</p>
              <p className="mb-4 mt-1.5 text-sm text-text-muted">{t("vbundles.zero.body")}</p>
              <button type="button" onClick={clear} className="inline-flex min-h-11 cursor-pointer items-center rounded-md border border-border-strong px-5 text-sm font-extrabold text-text hover:bg-surface-tint">{t("vbundles.zero.clear")}</button>
            </div>
          ) : (
            <>
              <div className="hidden overflow-x-auto rounded-lg border border-border bg-surface shadow-1 md:block">
                <table className="w-full border-collapse text-sm">
                  <thead><tr className="border-b border-border bg-[#faf7f7]">
                    {["bundle", "state", "price", "save", "available", "sold", "actions"].map((c) => <th key={c} scope="col" className="whitespace-nowrap px-4 py-3 text-start text-xs font-extrabold text-text-muted">{t(`vbundles.col.${c}`)}</th>)}
                  </tr></thead>
                  <tbody>
                    {shown.map((b) => (
                      <tr key={b.id} className="border-b border-border last:border-b-0 hover:bg-surface-tint">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <BundleThumbs bundle={b} />
                            <div className="min-w-0">
                              <p className="max-w-[260px] text-sm font-extrabold leading-snug text-text">{name(b)}</p>
                              <p className="num mt-0.5 text-2xs text-text-muted">{subline(b)}</p>
                              {note(b)}
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3"><BundleChip state={b.state} /></td>
                        <td className="whitespace-nowrap px-4 py-3">{price(b)}</td>
                        <td className="num whitespace-nowrap px-4 py-3 font-extrabold text-success-strong">{b.save ? money(b.save, lang) : "—"}</td>
                        <td className="num px-4 py-3 font-bold text-text">{b.out_products.length > 0 ? <span className="line-clamp-2 max-w-[150px]">{t("vbundles.ranOut", { name: b.out_products.map((o) => pick(lang, o.name_ar, o.name_en)).join("، ") })}</span> : <span className="whitespace-nowrap">{t("vbundles.available", { count: b.available })}</span>}</td>
                        <td className="num px-4 py-3 font-bold text-text">{b.sold}</td>
                        <td className="px-4 py-3">{actions(b)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="flex flex-col gap-3.5 md:hidden">
                {shown.map((b) => (
                  <li key={b.id} className="rounded-lg border border-border bg-surface p-3 shadow-1">
                    <div className="flex items-start gap-3">
                      <BundleThumbs bundle={b} tile="h-[62px] w-[36px]" />
                      <div className="min-w-0 flex-1">
                        <h2 className="text-sm font-extrabold leading-snug text-text">{name(b)}</h2>
                        <div className="mt-1.5"><BundleChip state={b.state} /></div>
                        {note(b)}
                      </div>
                    </div>
                    <div className="mt-3 flex items-end justify-between gap-3 border-t border-border pt-3">
                      <div>{price(b)}</div>
                      {b.sold > 0 ? <span className="num text-xs font-bold text-text-muted">{t("vbundles.sold", { count: b.sold })}</span> : null}
                    </div>
                    <div className="mt-3">{actions(b)}</div>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}

      <Dialog open={doomed !== null} onClose={() => setDoomed(null)} title={t("vbundles.archiveTitle")}>
        <p className="text-sm leading-relaxed text-text-muted">{t("vbundles.archiveBody", { name: doomed ? name(doomed) : "" })}</p>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDoomed(null)}>{t("common.cancel")}</Button>
          <Button onClick={() => { if (doomed) act(doomed, "archive"); setDoomed(null); }}>{t("vbundles.archive")}</Button>
        </div>
      </Dialog>
    </div>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

export function HydrateFallback() {
  return <PanelBundlesSkeleton />;
}
