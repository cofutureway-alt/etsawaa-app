import { useEffect, useMemo, useState } from "react";
import { Link, data, useFetcher, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import type { Route } from "./+types/bundle-edit";
import { PanelBundleSkeleton } from "~/skeletons/bundles";
import { requireLang } from "~/lib/lang.server";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { requirePanelAccess } from "~/lib/auth/guards";
import { fetchVendorRow } from "~/features/vendor/api";
import { parseMediaSettings } from "~/lib/media.shared";
import { foldSearch } from "~/lib/search-fold";
import {
  allowedVariants, axesOf, cairoDay, cairoMoment, money, percentOff, pick, type Axis, type Bundle, type BundleItem, type BundleProduct,
} from "~/features/bundles/api";
import { BundleMosaic, BundleStrip } from "~/components/bundles/BundleCard";
import { PanelCard, panelField } from "~/components/bundles/BundleBits";
import { MediaImg } from "~/components/catalog/MediaImg";
import { MediaPickerDialog } from "~/features/media/components/MediaPickerDialog";
import { Dialog, useToast } from "~/components/ui";
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon, MinusIcon, PlusIcon, TrashIcon, UploadIcon } from "~/components/ui/icons";
import { RouteErrorBoundary } from "~/components/layout/RouteErrorBoundary";

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw Response.redirect(new URL(`/${lang}/auth/login?error=db`, request.url).toString(), 302);
  const viewer = await requirePanelAccess(client, lang, "vendor", request);
  const vendor = await fetchVendorRow(client, viewer.user.id);
  if (!vendor) throw Response.redirect(new URL(`/${lang}/vendor/onboarding`, request.url).toString(), 302);
  if (vendor.status === "pending") throw Response.redirect(new URL(`/${lang}/vendor/bundles`, request.url).toString(), 302);
  const id = (params as { id?: string }).id;
  if (id && !/^[0-9a-f-]{36}$/i.test(id)) throw new Response("Not Found", { status: 404 });
  const [products, bundle, media] = await Promise.all([
    client.rpc("fn_vendor_bundle_products"),
    id ? client.rpc("fn_vendor_bundle", { p_id: id }) : Promise.resolve({ data: null, error: null }),
    client.from("settings").select("value").eq("key", "media").maybeSingle(),
  ]);
  if (products.error || bundle.error) throw new Error((products.error ?? bundle.error)!.message);
  if (id && !bundle.data) throw new Response("Not Found", { status: 404 });
  if ((bundle.data as Bundle | null)?.status === "rejected") throw Response.redirect(new URL(`/${lang}/vendor/bundles`, request.url).toString(), 302);
  return {
    lang, uid: viewer.user.id, supabaseUrl: process.env.SUPABASE_URL ?? "",
    products: (products.data ?? []) as BundleProduct[], bundle: bundle.data as Bundle | null,
    preselect: (new URL(request.url).searchParams.get("products") ?? "").split(",").filter(Boolean).slice(0, 12),
    media: parseMediaSettings((media.data as { value?: unknown } | null)?.value),
  };
}

type ActionResult = { ok: boolean; reason?: string; submit: boolean };

export async function action({ request, params }: Route.ActionArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) return data<ActionResult>({ ok: false, submit: false }, { status: 503 });
  await requirePanelAccess(client, lang, "vendor", request);
  const body = (await request.json().catch(() => null)) as { submit?: boolean; bundle?: Record<string, unknown> } | null;
  if (!body?.bundle) return data<ActionResult>({ ok: false, submit: false }, { status: 400 });
  const submit = body.submit === true;
  const { data: res, error } = await client.rpc("fn_vendor_save_bundle", { p: { ...body.bundle, id: (params as { id?: string }).id ?? null }, p_submit: submit });
  if (error) return data<ActionResult>({ ok: false, submit }, { status: 400 });
  const r = res as { ok: boolean; reason?: string };
  return data<ActionResult>({ ok: r.ok, reason: r.reason, submit });
}

/** One product inside the draft: what the shopper may pick from. */
interface Row { product: BundleProduct; gone: boolean; qty: number; colors: string[]; sizes: string[] }

function newRow(product: BundleProduct): Row {
  const { colors, sizes } = axesOf(product.variants);
  // everything in stock starts on; if nothing is, everything does
  const on = (list: Axis[]) => { const inStock = list.filter((a) => a.stock > 0); return (inStock.length > 0 ? inStock : list).map((a) => a.id); };
  return { product, gone: false, qty: 1, colors: on(colors), sizes: on(sizes) };
}

function rowFromItem(item: BundleItem, products: BundleProduct[]): Row {
  const own = products.find((p) => p.product_id === item.product_id);
  const variants = item.variants ?? [];
  const kept = axesOf(variants.filter((v) => v.allowed));
  return {
    product: own ?? { product_id: item.product_id, name_ar: item.name_ar, name_en: item.name_en, category_id: null, category_ar: null, category_en: null, image: item.image ?? null, bundles: 0, variants },
    gone: !own, qty: item.qty, colors: kept.colors.map((c) => c.id), sizes: kept.sizes.map((s) => s.id),
  };
}

export default function VendorBundleEdit({ loaderData }: Route.ComponentProps) {
  return <Editor key={loaderData.bundle?.id ?? "new"} {...loaderData} />;
}

function Editor({ lang, uid, supabaseUrl, products, bundle, preselect, media }: Route.ComponentProps["loaderData"]) {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const fetcher = useFetcher<ActionResult>();
  const [rows, setRows] = useState<Row[]>(() => bundle
    ? bundle.items.map((i) => rowFromItem(i, products))
    : preselect.flatMap((id) => products.filter((p) => p.product_id === id).map(newRow)));
  const [nameAr, setNameAr] = useState(bundle?.name_ar ?? "");
  const [nameEn, setNameEn] = useState(bundle?.name_en ?? "");
  const [desc, setDesc] = useState(bundle?.description ?? "");
  const [own, setOwn] = useState(Boolean(bundle?.image_path));
  const [image, setImage] = useState(bundle?.image_path ?? "");
  const [start, setStart] = useState(cairoDay(bundle?.starts_at ?? null));
  const [end, setEnd] = useState(cairoDay(bundle?.ends_at ?? null));
  const [egp, setEgp] = useState(bundle?.price ? String(bundle.price / 100) : "");
  const [picking, setPicking] = useState(false);
  const [mediaOpen, setMediaOpen] = useState(false);

  const calc = useMemo(() => rows.map((r) => {
    const variants = allowedVariants(r.product.variants, r.colors, r.sizes);
    const units = variants.map((v) => v.unit);
    return { variants, unit: units.length ? Math.min(...units) : 0, varies: new Set(units).size > 1, stock: variants.reduce((s, v) => s + Math.max(0, v.stock), 0) };
  }), [rows]);
  const total = rows.reduce((s, r, i) => s + calc[i]!.unit * r.qty, 0);
  const pieces = rows.reduce((s, r) => s + r.qty, 0);
  const price = egp.trim() === "" || !Number.isFinite(Number(egp)) ? null : Math.round(Number(egp) * 100);
  const enough = rows.length ? Math.min(...rows.map((r, i) => Math.floor(calc[i]!.stock / r.qty))) : 0;
  const priceOk = price != null && price > 0 && price < total;
  const today = cairoDay(new Date().toISOString());

  // the first thing still missing, in the order of the page
  const problem = rows.some((r) => r.gone) ? "items"
    : pieces < 2 || pieces > 12 ? "pieces"
      : calc.some((c) => c.variants.length === 0) ? "variants"
        : !nameAr.trim() || !nameEn.trim() ? "name"
          : own && !image ? "image"
            : (end && end < today) || (start && end && end < start) ? "dates"
              : !priceOk ? "price" : null;
  const busy = fetcher.state !== "idle";

  const result = fetcher.data;
  useEffect(() => {
    if (!result) return;
    if (!result.ok) { toast.showToast("error", t(result.reason ? `vbundles.err.${result.reason}` : "errors.generic", { defaultValue: t("errors.generic") })); return; }
    toast.showToast("success", t(result.submit ? "vbundles.done.submit" : "vbundles.done.save"));
    void navigate(`/${lang}/vendor/bundles`);
  }, [result]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (submit: boolean) => {
    if (busy) return;
    // a draft may be unfinished, but its products must still make sense
    if (!submit && (problem === "items" || problem === "variants" || pieces > 12)) { toast.showToast("error", t(`vbundles.err.${pieces > 12 ? "pieces" : problem}`)); return; }
    void fetcher.submit({
      submit,
      bundle: {
        name_ar: nameAr, name_en: nameEn, description: desc, image_path: own ? image : "",
        price_piastres: price != null && price > 0 ? price : null,
        starts_at: cairoMoment(start, false), ends_at: cairoMoment(end, true),
        items: rows.map((r, i) => ({ product_id: r.product.product_id, qty: r.qty, variant_ids: calc[i]!.variants.map((v) => v.id) })),
      },
    } as never, { method: "post", encType: "application/json" });
  };
  const change = (i: number, next: Partial<Row>) => setRows((cur) => cur.map((r, n) => (n === i ? { ...r, ...next } : r)));
  const name = (p: BundleProduct) => pick(lang, p.name_ar, p.name_en);
  const Back = lang === "en" ? ChevronLeftIcon : ChevronRightIcon;
  const label = "flex min-w-0 flex-col gap-1.5 text-sm font-extrabold text-text";
  const preview = {
    image_path: own && image ? image : null, pieces,
    items: rows.map((r) => ({ product_id: r.product.product_id, qty: r.qty, name_ar: r.product.name_ar, name_en: r.product.name_en, slug_ar: "", slug_en: "", image: r.product.image ?? "", stock: 0, approved: true })),
  };
  const sendLabel = problem ? t("vbundles.form.complete") : t("vbundles.form.submit");
  const sendClass = "min-h-12 cursor-pointer rounded-md bg-action px-4 text-base font-extrabold text-on-action transition-colors duration-150 hover:bg-action-hover disabled:cursor-not-allowed disabled:bg-border disabled:text-text-muted";
  const reason = problem ? <p className="text-xs font-bold text-text-muted">{t(`vbundles.err.${problem}`)}</p> : null;

  return (
    <div className="flex flex-col gap-4 pb-40 lg:pb-0">
      <div>
        <Link to={`/${lang}/vendor/bundles`} className="mb-2 inline-flex min-h-8 items-center gap-1.5 text-xs font-bold text-text-muted hover:text-action"><Back className="size-4" />{t("vbundles.title")}</Link>
        <h1 className="text-xl font-black text-text sm:text-2xl">{t(bundle ? "vbundles.edit" : "vbundles.new")}</h1>
        <p className="mt-1 text-sm text-text-muted">{t("vbundles.form.sub")}</p>
      </div>
      {bundle?.review_note && bundle.status === "changes" ? <p role="status" className="rounded-lg border border-danger/40 bg-danger-soft p-3.5 text-sm font-bold text-danger">{t("vbundles.required", { note: bundle.review_note })}</p> : null}
      {bundle?.status === "approved" ? <p role="status" className="rounded-lg border border-warning/50 bg-warning-soft p-3.5 text-sm font-bold text-warning-strong">{t("vbundles.form.liveNote")}</p> : null}

      <div className="grid items-start gap-[18px] lg:grid-cols-[minmax(0,1fr)_330px]">
        <div className="flex min-w-0 flex-col gap-[18px]">
          <PanelCard title={t("vbundles.form.products")} hint={t("vbundles.form.productsHint")} action={
            <button type="button" onClick={() => setPicking(true)} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-action bg-surface px-[18px] text-sm font-extrabold text-action transition-colors duration-150 hover:bg-surface-tint"><PlusIcon className="size-4" />{t("vbundles.form.pick")}</button>}>
            {rows.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border-strong px-4 py-10 text-center text-sm text-text-muted">{t("vbundles.form.noProducts")}</p>
            ) : (
              <div className="flex flex-col gap-3.5">
                {rows.map((r, i) => <ProductBlock key={r.product.product_id} row={r} calc={calc[i]!} lang={lang} canAdd={pieces < 12} onChange={(next) => change(i, next)} onRemove={() => setRows((cur) => cur.filter((_, n) => n !== i))} />)}
              </div>
            )}
          </PanelCard>

          <PanelCard title={t("vbundles.form.data")}>
            <div className="flex flex-col gap-4">
              <div className="grid gap-3.5 sm:grid-cols-2">
                <label className={label}>{t("vbundles.form.nameAr")}<input dir="rtl" maxLength={140} value={nameAr} onChange={(e) => setNameAr(e.target.value)} className={`${panelField} font-normal`} /></label>
                <label className={label}>{t("vbundles.form.nameEn")}<input dir="ltr" maxLength={140} value={nameEn} onChange={(e) => setNameEn(e.target.value)} className={`${panelField} font-normal`} /></label>
              </div>
              <label className={label}>{t("vbundles.form.desc")}<textarea rows={3} dir="auto" maxLength={2000} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder={t("vbundles.form.descPh")} className={`${panelField} resize-y py-2.5 font-normal leading-relaxed`} /></label>
              <fieldset className="min-w-0">
                <legend className="mb-2 text-sm font-extrabold text-text">{t("vbundles.form.image")}</legend>
                <div className="grid gap-3 sm:grid-cols-2">
                  {([[false, "Auto"], [true, "Own"]] as const).map(([value, key]) => (
                    <label key={key} className={`flex min-h-[74px] cursor-pointer items-center gap-3 rounded-lg border p-3.5 transition-colors duration-150 ${own === value ? "border-action bg-surface-tint" : "border-border-strong hover:bg-surface-tint"}`}>
                      <input type="radio" name="image-mode" checked={own === value} onChange={() => { setOwn(value); if (value && !image) setMediaOpen(true); }} className="size-[18px] shrink-0 accent-action" />
                      <span className="min-w-0 flex-1"><span className="block text-sm font-extrabold text-text">{t(`vbundles.form.image${key}`)}</span><span className="block text-xs text-text-muted">{t(`vbundles.form.image${key}Hint`)}</span></span>
                      {value && image ? <MediaImg path={image} alt="" width={46} height={46} className="size-[46px] rounded-md border border-border" /> : null}
                    </label>
                  ))}
                </div>
                {own ? <button type="button" onClick={() => setMediaOpen(true)} className="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-border-strong px-4 text-sm font-extrabold text-text hover:bg-surface-tint"><UploadIcon className="size-4" />{t(image ? "vbundles.form.imageChange" : "vbundles.form.imageOwn")}</button> : null}
              </fieldset>
            </div>
          </PanelCard>

          <PanelCard title={t("vbundles.form.period")} hint={t("vbundles.form.periodHint")}>
            <div className="grid gap-3.5 sm:grid-cols-2">
              <label className={label}>{t("vbundles.form.start")}<input type="date" value={start} onChange={(e) => setStart(e.target.value)} className={`num ${panelField} font-normal`} /></label>
              <label className={label}>{t("vbundles.form.end")}<input type="date" min={start > today ? start : today} value={end} onChange={(e) => setEnd(e.target.value)} className={`num ${panelField} font-normal`} /></label>
            </div>
          </PanelCard>
        </div>

        <aside className="flex min-w-0 flex-col gap-[18px] lg:sticky lg:top-20">
          <PanelCard title={t("vbundles.form.priceTitle")}>
            <ul className="flex flex-col gap-2.5">
              {rows.map((r, i) => (
                <li key={r.product.product_id} className="flex justify-between gap-3 text-xs text-text-muted">
                  <span className="min-w-0 truncate">{name(r.product)}{r.qty > 1 ? <span className="num"> × {r.qty}</span> : null}</span>
                  <span className="num shrink-0">{money(calc[i]!.unit * r.qty, lang)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-3 flex justify-between gap-3 border-t border-dashed border-border-strong pt-3.5 text-sm font-black text-text"><span>{t("vbundles.form.total")}</span><span className="num">{money(total, lang)}</span></p>
            {calc.some((c) => c.varies) ? <p className="mt-1 text-2xs text-text-muted">{t("vbundles.form.varies")}</p> : null}
            <label className="mt-4 flex flex-col gap-1.5 text-sm font-extrabold text-text">{t("vbundles.form.price")}
              <span className={`flex h-[58px] items-center gap-2 rounded-lg border-2 bg-surface px-3.5 ${price == null ? "border-border-strong focus-within:border-action" : priceOk ? "border-success-strong" : "border-danger"}`}>
                <input type="number" inputMode="decimal" min={1} step="0.01" value={egp} onChange={(e) => setEgp(e.target.value)} aria-invalid={price != null && !priceOk} className="num min-w-0 flex-1 bg-transparent text-2xl font-black text-text outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
                <span className="text-sm font-bold text-text-muted">{t("vbundles.form.currency")}</span>
              </span>
            </label>
            <div className="mt-3 flex items-center gap-2">
              <span className="text-xs text-text-muted">{t("vbundles.form.quick")}</span>
              {[10, 15, 20].map((p) => (
                <button key={p} type="button" disabled={total === 0} onClick={() => setEgp(String(Math.floor((total * (100 - p)) / 10000)))}
                  className="num min-h-10 min-w-[54px] cursor-pointer rounded-md border border-border-strong px-2 text-xs font-extrabold text-text transition-colors duration-150 hover:border-action hover:text-action disabled:cursor-not-allowed disabled:opacity-40">{p}%</button>
              ))}
            </div>
            {price != null && total > 0 ? (
              <p role="status" className={`mt-3 rounded-md p-3 text-xs font-extrabold leading-relaxed ${priceOk ? "bg-success-soft text-success-strong" : "bg-danger-soft text-danger"}`}>
                {priceOk ? t("vbundles.form.saving", { amount: money(total - price, lang), percent: percentOff(price, total) }) : t("vbundles.form.tooHigh", { amount: money(total, lang) })}
              </p>
            ) : null}
          </PanelCard>

          {rows.length > 0 ? (
            <div>
              <p className="mb-2 text-xs font-extrabold text-text-muted">{t("vbundles.form.preview")}</p>
              <div className="overflow-hidden rounded-lg border-[1.5px] border-ink bg-surface">
                <BundleMosaic bundle={preview} className="h-[230px]" />
                <BundleStrip pieces={pieces} save={priceOk ? total - price! : null} />
                <div className="flex flex-col gap-2 p-3">
                  <p className="text-base font-extrabold text-text">{pick(lang, nameAr, nameEn) || t("vbundles.untitled")}</p>
                  {priceOk ? <p className="num flex flex-wrap items-baseline gap-2"><strong className="text-lg font-black text-action">{money(price!, lang)}</strong><s className="text-xs text-text-muted">{money(total, lang)}</s></p> : null}
                  <p className="num text-xs text-text-muted">{enough > 0 ? t("vbundles.form.enough", { count: enough }) : t("vbundles.form.notEnough")}</p>
                </div>
              </div>
            </div>
          ) : null}

          <div className="hidden flex-col gap-2.5 lg:flex">
            <button type="button" disabled={Boolean(problem) || busy} aria-busy={busy} onClick={() => save(true)} className={`w-full ${sendClass}`}>{t("vbundles.form.submit")}</button>
            <button type="button" disabled={busy} onClick={() => save(false)} className="min-h-11 w-full cursor-pointer rounded-md border border-border-strong bg-surface text-sm font-extrabold text-text transition-colors duration-150 hover:bg-surface-tint disabled:opacity-50">{t("vbundles.form.draft")}</button>
            {reason}
            <p className="text-xs leading-relaxed text-text-muted">{t("vbundles.form.note")}</p>
          </div>
          <p className="text-xs leading-relaxed text-text-muted lg:hidden">{t("vbundles.form.note")}</p>
        </aside>
      </div>

      <div className="fixed inset-x-0 bottom-[calc(var(--bottom-nav-h,0px)+var(--bottom-nav-clear,0px))] z-30 border-t border-border bg-surface px-4 py-3 lg:hidden">
        {problem ? <div className="mb-2">{reason}</div> : null}
        <div className="flex gap-2.5">
          <button type="button" disabled={busy} onClick={() => save(false)} className="min-h-12 cursor-pointer rounded-md border border-border-strong px-5 text-sm font-extrabold text-text disabled:opacity-50">{t("vbundles.form.draftShort")}</button>
          <button type="button" disabled={Boolean(problem) || busy} aria-busy={busy} onClick={() => save(true)} className={`flex-1 !text-sm ${sendClass}`}>{sendLabel}</button>
        </div>
      </div>

      {picking ? <Picker products={products} picked={rows.map((r) => r.product.product_id)} lang={lang} onClose={() => setPicking(false)} onDone={(ids) => {
        setRows((cur) => [...cur.filter((r) => r.gone || ids.includes(r.product.product_id)), ...ids.filter((id) => !cur.some((r) => r.product.product_id === id)).flatMap((id) => products.filter((p) => p.product_id === id).map(newRow))]);
        setPicking(false);
      }} /> : null}
      <MediaPickerDialog open={mediaOpen} onClose={() => setMediaOpen(false)} title={t("vbundles.form.image")} settings={media} uid={uid} supabaseUrl={supabaseUrl} mode="single" kinds={["image"]}
        onConfirm={(files) => { if (files[0]) { setImage(files[0].path); setOwn(true); } }} />
    </div>
  );
}

/** "3 ألوان، 4 مقاسات" */
function optionsText(colors: number, sizes: number, lang: string, t: ReturnType<typeof useTranslation>["t"]): string {
  return [colors ? t("vbundles.nColors", { count: colors }) : "", sizes ? t("vbundles.nSizes", { count: sizes }) : ""].filter(Boolean).join(lang === "en" ? ", " : "، ");
}

function ProductBlock({ row: r, calc, lang, canAdd, onChange, onRemove }: {
  row: Row; calc: { variants: BundleProduct["variants"]; unit: number; stock: number }; lang: string; canAdd: boolean; onChange: (next: Partial<Row>) => void; onRemove: () => void;
}) {
  const { t } = useTranslation();
  const { colors, sizes } = axesOf(r.product.variants);
  const name = pick(lang, r.product.name_ar, r.product.name_en);
  const regular = Math.min(...calc.variants.map((v) => v.regular));
  // sizes count only the stock of the colours that are on
  const sizeStock = (id: string) => allowedVariants(r.product.variants, r.colors, [id]).reduce((s, v) => s + Math.max(0, v.stock), 0);
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const opt = (on: boolean) => `flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 text-xs font-extrabold transition-colors duration-150 ${on ? "border-action bg-surface-tint text-text" : "border-border-strong bg-surface text-text-muted hover:border-text-muted"}`;
  const used = axesOf(calc.variants);
  const step = "flex size-11 cursor-pointer items-center justify-center text-text hover:bg-surface-tint disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <article className={`overflow-hidden rounded-lg border ${r.gone ? "border-danger" : "border-border"}`}>
      <div className="flex flex-wrap items-center gap-3 border-b border-border bg-[#f9f5f5] p-3">
        <MediaImg path={r.product.image ?? ""} alt="" width={60} height={60} className="size-[60px] shrink-0 rounded-md border border-border" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-extrabold leading-snug text-text sm:text-base">{name}</h3>
          <p className="num mt-0.5 flex flex-wrap items-baseline gap-2 text-xs"><strong className="font-extrabold text-text">{money(calc.unit, lang)}</strong>{regular > calc.unit ? <s className="text-2xs text-text-muted">{money(regular, lang)}</s> : null}</p>
        </div>
        <div className="flex items-center gap-2 max-sm:w-full max-sm:justify-between">
          <span className="text-xs font-bold text-text-muted">{t("vbundles.form.qty")}</span>
          <div className="flex items-center rounded-md border border-border-strong bg-surface">
            <button type="button" aria-label={t("cart.decrease")} disabled={r.qty <= 1} onClick={() => onChange({ qty: r.qty - 1 })} className={step}><MinusIcon className="size-3.5" /></button>
            <span className="num w-5 text-center text-sm font-extrabold">{r.qty}</span>
            <button type="button" aria-label={t("cart.increase")} disabled={!canAdd} onClick={() => onChange({ qty: r.qty + 1 })} className={step}><PlusIcon className="size-3.5" /></button>
          </div>
          <button type="button" onClick={onRemove} aria-label={t("vbundles.form.remove", { name })} title={t("vbundles.form.remove", { name })} className="flex size-11 cursor-pointer items-center justify-center rounded-md border border-border bg-surface text-danger transition-colors duration-150 hover:bg-danger-soft max-sm:ms-auto"><TrashIcon className="size-4" /></button>
        </div>
      </div>
      {r.gone ? <p className="p-3.5 text-sm font-bold text-danger">{t("vbundles.form.gone")}</p> : (
        <>
          {colors.length + sizes.length > 0 ? (
            <div className="grid gap-4 p-3.5 sm:grid-cols-2">
              {colors.length > 0 ? (
                <div role="group" aria-label={`${t("vbundles.form.colors")} — ${name}`}>
                  <p className="mb-2 text-xs font-extrabold text-text">{t("vbundles.form.colors")}</p>
                  <div className="flex flex-wrap gap-2">
                    {colors.map((c) => {
                      const on = r.colors.includes(c.id);
                      return (
                        <button key={c.id} type="button" aria-pressed={on} onClick={() => onChange({ colors: flip(r.colors, c.id) })} className={opt(on)}>
                          <span aria-hidden="true" className="size-5 shrink-0 rounded-full border border-black/15" style={c.hex ? { backgroundColor: c.hex } : { background: "conic-gradient(#e53935,#fdd835,#43a047,#1e88e5,#8e24aa,#e53935)" }} />
                          {pick(lang, c.ar, c.en)}{on ? <CheckIcon className="size-3.5" strokeWidth={3} /> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
              {sizes.length > 0 ? (
                <div role="group" aria-label={`${t("vbundles.form.sizes")} — ${name}`}>
                  <p className="mb-2 text-xs font-extrabold text-text">{t("vbundles.form.sizes")}</p>
                  <div className="flex flex-wrap gap-2">
                    {sizes.map((s) => {
                      const on = r.sizes.includes(s.id);
                      return (
                        <button key={s.id} type="button" aria-pressed={on} onClick={() => onChange({ sizes: flip(r.sizes, s.id) })} className={`min-w-[62px] flex-col !gap-0 py-1.5 ${opt(on)}`}>
                          <span className="text-sm">{pick(lang, s.ar, s.en)}</span><span className="num text-2xs font-semibold text-text-muted">{t("vbundles.units", { count: sizeStock(s.id) })}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
          <p className={`num border-t border-dashed border-border-strong px-3.5 py-3 text-xs ${calc.variants.length === 0 ? "font-bold text-danger" : "text-text-muted"}`}>
            {calc.variants.length === 0 ? t("vbundles.form.noneLeft")
              : used.colors.length + used.sizes.length > 0 ? t("vbundles.form.available", { list: optionsText(used.colors.length, used.sizes.length, lang, t), stock: t("vbundles.units", { count: calc.stock }) })
                : t("vbundles.form.availableOnly", { stock: t("vbundles.units", { count: calc.stock }) })}
          </p>
        </>
      )}
    </article>
  );
}

function Picker({ products, picked, lang, onClose, onDone }: { products: BundleProduct[]; picked: string[]; lang: string; onClose: () => void; onDone: (ids: string[]) => void }) {
  const { t } = useTranslation();
  const [ids, setIds] = useState<string[]>(picked.filter((id) => products.some((p) => p.product_id === id)));
  const [query, setQuery] = useState("");
  const [cat, setCat] = useState("");
  const cats = [...new Map(products.filter((p) => p.category_id).map((p) => [p.category_id!, pick(lang, p.category_ar, p.category_en)]))];
  const words = foldSearch(query).split(/\s+/).filter(Boolean);
  // what is already in the bundle comes first (order fixed while the window is open)
  const [first] = useState(() => new Set(picked));
  const shown = [...products].sort((a, b) => Number(first.has(b.product_id)) - Number(first.has(a.product_id))).filter((p) => (!cat || p.category_id === cat) && words.every((w) => foldSearch(`${p.name_ar} ${p.name_en}`).includes(w)));
  const low = (p: BundleProduct) => Math.min(...p.variants.map((v) => v.unit));
  const total = products.filter((p) => ids.includes(p.product_id)).reduce((s, p) => s + low(p), 0);
  return (
    <Dialog open onClose={onClose} title={t("vbundles.pick.title")} size="lg">
      {products.length === 0 ? <p className="py-8 text-center text-sm text-text-muted">{t("vbundles.pick.noApproved")}</p> : (
        <div className="flex flex-col gap-2.5">
          <div className="grid gap-2.5 sm:grid-cols-[1.7fr_1fr]">
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("vbundles.pick.search")} placeholder={t("vbundles.pick.search")} className={panelField} />
            <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label={t("vbundles.pick.allCats")} className={panelField}>
              <option value="">{t("vbundles.pick.allCats")}</option>
              {cats.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
            </select>
          </div>
          {shown.length === 0 ? <p className="py-8 text-center text-sm text-text-muted">{t("vbundles.pick.none")}</p> : null}
          <ul className="flex flex-col gap-2.5">
            {shown.map((p) => {
              const on = ids.includes(p.product_id);
              const { colors, sizes } = axesOf(p.variants);
              return (
                <li key={p.product_id}>
                  <label className={`flex min-h-[74px] items-center gap-3 rounded-lg border px-3.5 py-2.5 transition-colors duration-150 ${on ? "border-action bg-surface-tint" : "border-border hover:bg-surface-tint"} ${!on && ids.length >= 12 ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
                    <input type="checkbox" checked={on} disabled={!on && ids.length >= 12} onChange={() => setIds((cur) => (on ? cur.filter((x) => x !== p.product_id) : [...cur, p.product_id]))} className="size-5 shrink-0 accent-action" />
                    <MediaImg path={p.image ?? ""} alt="" width={52} height={52} className="size-[52px] shrink-0 rounded-md border border-border" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 text-sm font-extrabold leading-snug text-text">{pick(lang, p.name_ar, p.name_en)}</span>
                      <span className="num block text-2xs text-text-muted">{[optionsText(colors.length, sizes.length, lang, t) || t("vbundles.noOptions"), p.bundles ? t("vbundles.inBundles", { count: p.bundles }) : ""].filter(Boolean).join(" · ")}</span>
                    </span>
                    <strong className="num shrink-0 text-sm font-extrabold text-text">{money(low(p), lang)}</strong>
                  </label>
                </li>
              );
            })}
          </ul>
          <div className="sticky -bottom-4 -mx-4 -mb-4 flex items-center justify-between gap-3 border-t border-border bg-[#f9f5f5] px-4 py-3.5">
            <span className="num text-sm font-extrabold text-text">{t("vbundles.nProducts", { count: ids.length })} · {money(total, lang)}</span>
            <button type="button" onClick={() => onDone(ids)} className="min-h-11 cursor-pointer rounded-md bg-action px-[18px] text-sm font-extrabold text-on-action transition-colors duration-150 hover:bg-action-hover">{t("vbundles.pick.add")}</button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

export function ErrorBoundary() {
  return <RouteErrorBoundary />;
}

export function HydrateFallback() {
  return <PanelBundleSkeleton />;
}
