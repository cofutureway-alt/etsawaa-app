import { useState } from "react";
import { Form, Link, useNavigation, useSubmit } from "react-router";
import { useTranslation } from "react-i18next";
import type { Route } from "./+types/bundles";
import { BundlesSkeleton } from "~/skeletons/bundles";
import { getI18n } from "~/lib/i18n/config";
import { requireLang } from "~/lib/lang.server";
import { publicMeta } from "~/lib/seo";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { getViewer } from "~/lib/auth/guards";
import {
  BIG_SAVE, BUNDLE_SORTS, filterBundles, listBundles, parseBundleFilters, pick, shortMoney, wishedBundleIds, type BundleFilters,
} from "~/features/bundles/api";
import { BundleCard } from "~/components/bundles/BundleCard";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { EmptyState } from "~/components/ui/EmptyState";
import { FilterIcon } from "~/components/ui/icons";

interface Facet { id: string; ar: string; en: string; count: number }

/** /:lang/bundles — every live bundle, filtered on the server; the URL holds the filters. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const filters = parseBundleFilters(new URL(request.url));
  const { client } = createSupabaseServerClient(request);
  if (!client) return { lang, filters, rows: [], all: 0, cats: [] as Facet[], stores: [] as Facet[], big: 0, wished: [] as string[] };
  const [rows, viewer] = await Promise.all([listBundles(client), getViewer(client)]);
  const count = (list: Facet[], id: string, ar: string, en: string) => {
    const hit = list.find((x) => x.id === id);
    if (hit) hit.count += 1; else list.push({ id, ar, en, count: 1 });
  };
  const cats: Facet[] = [], stores: Facet[] = [];
  for (const b of rows) {
    for (const c of b.categories) count(cats, c.id, c.name_ar, c.name_en);
    count(stores, b.vendor.slug, b.vendor.name_ar, b.vendor.name_en);
  }
  return {
    lang, filters, rows: filterBundles(rows, filters), all: rows.length, cats, stores,
    big: rows.filter((b) => (b.save ?? 0) >= BIG_SAVE).length,
    wished: await wishedBundleIds(client, viewer?.viewer?.user.id ?? null),
  };
}

export const meta = ({ data }: Route.MetaArgs) => {
  const lang = (data?.lang as "ar" | "en") ?? "ar";
  const t = getI18n(lang).t;
  return publicMeta({ lang, path: "/bundles", title: `${t("bundles.metaTitle")} — ${t("app.name")}`, description: t("bundles.metaDescription"), noindex: data?.all === 0 });
};

const field = "min-h-11 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-sm outline-none focus:border-action";

export default function BundlesPage({ loaderData }: Route.ComponentProps) {
  const { t } = useTranslation();
  const { lang, filters: f, rows, all, cats, stores } = loaderData;
  const submit = useSubmit();
  const busy = useNavigation().state === "loading";
  const [open, setOpen] = useState(false);
  const base = `/${lang}/bundles`;
  const active = f.cats.length + f.stores.length + (f.min != null ? 1 : 0) + (f.max != null ? 1 : 0) + (f.big ? 1 : 0);

  if (all === 0) {
    return (
      <div className="flex min-h-[60vh] flex-col gap-5">
        <Breadcrumbs label={t("a11y.breadcrumbs")} items={[{ label: t("nav.home"), href: `/${lang}` }, { label: t("bundles.title") }]} />
        <h1 className="text-2xl font-black text-text">{t("bundles.title")}</h1>
        <EmptyState title={t("bundles.none.title")} body={t("bundles.none.body")}
          action={<Link to={`/${lang}/products`} className="inline-flex min-h-11 items-center rounded-md bg-action px-5 text-sm font-extrabold text-on-action hover:bg-action-hover">{t("bundles.none.cta")}</Link>} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <Breadcrumbs label={t("a11y.breadcrumbs")} items={[{ label: t("nav.home"), href: `/${lang}` }, { label: t("bundles.title") }]} />
      {/* remounts when the URL changes elsewhere (clear, back), so boxes never lie */}
      <Form key={JSON.stringify(f)} method="get" action={base} preventScrollReset className="flex flex-col gap-5"
        onChange={(e) => {
          const el = e.target as unknown as HTMLInputElement;
          if (el.type !== "number") void submit(clean(e.currentTarget), { action: base, preventScrollReset: true, replace: true });
        }}
        onSubmit={(e) => { e.preventDefault(); setOpen(false); void submit(clean(e.currentTarget), { action: base, preventScrollReset: true }); }}>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black text-text">{t("bundles.title")}</h1>
            <p className="mt-0.5 text-sm text-text-muted">{t("bundles.subtitle")}</p>
          </div>
          <div className="flex w-full gap-2 sm:w-auto">
            <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open}
              className="inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-border-strong bg-surface px-4 text-sm font-extrabold text-text lg:hidden">
              <FilterIcon className="size-4" />{t("bundles.filters")}{active > 0 ? <span className="num rounded-full bg-action px-1.5 text-2xs text-on-action">{active}</span> : null}
            </button>
            <label className="flex flex-1 items-center gap-2.5 text-sm font-bold text-text-muted sm:flex-none">
              <span className="hidden sm:inline">{t("bundles.sort")}</span>
              <select name="sort" defaultValue={f.sort} aria-label={t("bundles.sort")} className={`${field} sm:w-48`}>
                {BUNDLE_SORTS.map((s) => <option key={s} value={s}>{t(`bundles.sort.${s}`)}</option>)}
              </select>
            </label>
          </div>
        </div>

        <div className="grid items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
          <section aria-label={t("bundles.filters")} className={`${open ? "block" : "hidden"} rounded-lg border border-border bg-surface p-4 shadow-1 lg:block`}>
            <p className="mb-3 flex items-center gap-2 text-sm font-black text-text"><FilterIcon className="size-4" />{t("bundles.filters")}</p>
            <Facets title={t("bundles.f.cats")} name="cat" rows={cats} picked={f.cats} lang={lang} />
            <Facets title={t("bundles.f.store")} name="store" rows={stores} picked={f.stores} lang={lang} />
            <fieldset className="border-t border-border py-3.5">
              <legend className="float-start mb-2 w-full text-sm font-extrabold text-text">{t("bundles.f.price")}</legend>
              <div className="clear-both flex items-center gap-2">
                <PriceInput name="min" label={t("bundles.f.from")} value={f.min} />
                <span aria-hidden="true">–</span>
                <PriceInput name="max" label={t("bundles.f.to")} value={f.max} />
              </div>
            </fieldset>
            <fieldset className="border-t border-border py-3.5">
              <legend className="float-start mb-1.5 w-full text-sm font-extrabold text-text">{t("bundles.f.save")}</legend>
              <div className="clear-both"><Check name="big" value="1" checked={f.big} label={t("bundles.f.big", { amount: shortMoney(BIG_SAVE, lang) })} count={loaderData.big} /></div>
            </fieldset>
            <button type="submit" className="min-h-11 w-full cursor-pointer rounded-md bg-action text-sm font-extrabold text-on-action hover:bg-action-hover lg:sr-only lg:focus:not-sr-only">{t("bundles.f.apply")}</button>
            {active > 0 ? <Link to={base} replace preventScrollReset className="mt-2 flex min-h-11 items-center justify-center rounded-md border border-border-strong text-sm font-extrabold text-text hover:bg-surface-tint">{t("bundles.f.clear")}</Link> : null}
          </section>

          {rows.length === 0 ? (
            <div className="rounded-lg border border-border bg-surface px-4 py-12 text-center">
              <p className="text-base font-extrabold text-text">{t("bundles.zero.title")}</p>
              <p className="mb-4 mt-1.5 text-sm text-text-muted">{t("bundles.zero.body")}</p>
              <Link to={base} className="inline-flex min-h-11 items-center rounded-md border border-border-strong px-5 text-sm font-extrabold text-text hover:bg-surface-tint">{t("bundles.f.clear")}</Link>
            </div>
          ) : (
            <ul aria-busy={busy} className={`grid grid-cols-[repeat(auto-fill,minmax(min(270px,100%),1fr))] gap-4 transition-opacity ${busy ? "opacity-60" : ""}`}>
              {rows.map((b, i) => <li key={b.id} className="min-w-0"><BundleCard bundle={b} lang={lang} wished={loaderData.wished.includes(b.id)} eager={i < 2} /></li>)}
            </ul>
          )}
        </div>
      </Form>
    </div>
  );
}

/** Only the filters in use reach the URL. */
function clean(form: HTMLFormElement): URLSearchParams {
  const out = new URLSearchParams();
  for (const [k, v] of new FormData(form)) if (typeof v === "string" && v && !(k === "sort" && v === "top")) out.append(k, v);
  return out;
}

function PriceInput({ name, label, value }: { name: keyof BundleFilters & string; label: string; value: number | null }) {
  return (
    <input type="number" name={name} min={0} inputMode="numeric" aria-label={label} placeholder={label} defaultValue={value == null ? "" : value / 100}
      onBlur={(e) => { if (e.target.value !== e.target.defaultValue) e.target.form?.requestSubmit(); }} className={`num ${field}`} />
  );
}

function Facets({ title, name, rows, picked, lang }: { title: string; name: string; rows: Facet[]; picked: string[]; lang: string }) {
  if (rows.length === 0) return null;
  return (
    <fieldset className="border-t border-border py-3.5">
      <legend className="float-start mb-1.5 w-full text-sm font-extrabold text-text">{title}</legend>
      <div className="clear-both max-h-72 overflow-y-auto">
        {rows.map((r) => <Check key={r.id} name={name} value={r.id} checked={picked.includes(r.id)} label={pick(lang, r.ar, r.en)} count={r.count} />)}
      </div>
    </fieldset>
  );
}

function Check({ name, value, checked, label, count }: { name: string; value: string; checked: boolean; label: string; count: number }) {
  return (
    <label className="flex min-h-10 cursor-pointer items-center gap-2.5 text-sm text-text">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} className="size-[18px] shrink-0 accent-action" />
      <span className="min-w-0">{label}</span>
      <span className="num ms-auto text-2xs text-text-muted">{count}</span>
    </label>
  );
}

export function HydrateFallback() {
  return <BundlesSkeleton />;
}
