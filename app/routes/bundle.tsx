import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useTranslation } from "react-i18next";
import type { Route } from "./+types/bundle";
import { BundleSkeleton } from "~/skeletons/bundles";
import { getI18n } from "~/lib/i18n/config";
import { requireLang } from "~/lib/lang.server";
import { absoluteMediaUrl, breadcrumbLd, jsonLd, ogMedia, publicMeta, siteUrl } from "~/lib/seo";
import { createSupabaseServerClient } from "~/lib/supabase/server";
import { getViewer } from "~/lib/auth/guards";
import {
  axesOf, bundleDate, listBundles, money, pick, shortMoney, variantText, wishedBundleIds, type Bundle, type BundleItem, type BundleVariant,
} from "~/features/bundles/api";
import { useCart } from "~/features/cart/store";
import { BundleCard, BundleHeading, BundleHeart, bundleAddError } from "~/components/bundles/BundleCard";
import { MediaImg } from "~/components/catalog/MediaImg";
import { Breadcrumbs } from "~/components/ui/Breadcrumbs";
import { useToast } from "~/components/ui/Toast";
import { CalendarIcon, LayersIcon, MinusIcon, PlusIcon, StoreIcon, TruckIcon } from "~/components/ui/icons";

export async function loader({ request, params }: Route.LoaderArgs) {
  const lang = requireLang(params);
  const { client } = createSupabaseServerClient(request);
  if (!client) throw new Response("Not Found", { status: 404 });
  const [{ data, error }, viewer, all] = await Promise.all([
    client.rpc("fn_bundle_public", { p_slug: params.slug }), getViewer(client), listBundles(client),
  ]);
  if (error) throw new Error(error.message);
  if (!data) throw new Response("Not Found", { status: 404 });
  const bundle = data as Bundle;
  const cats = new Set(bundle.categories.map((c) => c.id));
  // same store first, then the same category, then the rest
  const near = (b: Bundle) => (b.vendor.id === bundle.vendor.id ? 2 : 0) + (b.categories.some((c) => cats.has(c.id)) ? 1 : 0);
  const others = all.filter((b) => b.id !== bundle.id && b.state === "live").sort((a, b) => near(b) - near(a)).slice(0, 3);
  return { lang, bundle, others, wished: await wishedBundleIds(client, viewer?.viewer?.user.id ?? null) };
}

export const meta = ({ data }: Route.MetaArgs) => {
  const lang = (data?.lang as "ar" | "en") ?? "ar";
  const t = getI18n(lang).t;
  const b = data?.bundle;
  if (!b) return [{ title: t("bundles.notFound") }, { name: "robots", content: "noindex" }];
  const name = pick(lang, b.name_ar, b.name_en);
  return publicMeta({
    lang, path: `/bundle/${encodeURIComponent(b.slug)}`, title: `${name} — ${t("app.name")}`,
    ogImage: ogMedia(b.image_path ?? b.items[0]?.image ?? null),
    description: b.description.slice(0, 160) || t("bundles.metaDescription"),
  });
};

/** One physical piece of the bundle and what the shopper picked for it. */
interface Piece { key: string; item: BundleItem; no: number | null; variants: BundleVariant[]; color: string | null; size: string | null }

function chosen(p: Piece): BundleVariant | null {
  const { colors, sizes } = axesOf(p.variants);
  if (p.variants.length === 1) return p.variants[0]!;
  if ((colors.length > 0 && !p.color) || (sizes.length > 0 && !p.size)) return null;
  return p.variants.find((v) => (v.color_id ?? null) === p.color && (v.size_key ?? null) === p.size) ?? null;
}

function startPieces(b: Bundle, variantIds: string[] = []): Piece[] {
  const left = [...variantIds];
  return b.items.flatMap((item) => {
    const variants = item.variants ?? [];
    const { colors, sizes } = axesOf(variants);
    return Array.from({ length: item.qty }, (_, i): Piece => {
      const at = left.findIndex((id) => variants.some((v) => v.id === id));
      const savedId = at >= 0 ? left.splice(at, 1)[0] : null;
      const saved = variants.find((v) => v.id === savedId);
      return {
        key: `${item.product_id}-${i}`, item, no: item.qty > 1 ? i + 1 : null, variants,
        // the first colour that is in stock starts selected; a size is always the shopper's choice
        color: saved?.color_id ?? (colors.find((c) => c.stock > 0) ?? colors[0])?.id ?? null,
        size: saved?.size_key ?? (sizes.length === 1 ? sizes[0]!.id : null),
      };
    });
  });
}

export default function BundlePage({ loaderData }: Route.ComponentProps) {
  // a new bundle starts from scratch (links between bundles keep this route mounted)
  return <BundleView key={loaderData.bundle.id} {...loaderData} />;
}

function BundleView({ lang, bundle: b, others, wished }: Route.ComponentProps["loaderData"]) {
  const { t } = useTranslation();
  const toast = useToast();
  const cart = useCart();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [pieces, setPieces] = useState<Piece[]>(() => startPieces(b));
  const [qty, setQty] = useState(1);
  const [adding, setAdding] = useState(false);
  const [asked, setAsked] = useState(false);
  const name = pick(lang, b.name_ar, b.name_en);
  const out = b.state === "out";

  // "Edit choices" from the cart: start from that line's picks, once the cart is loaded
  const line = cart.bundles.find((l) => l.line_id === params.get("line") && l.bundle_id === b.id) ?? null;
  const filled = useRef(false);
  useEffect(() => {
    if (!line || filled.current) return;
    filled.current = true;
    setPieces(startPieces(b, line.variant_ids));
    setQty(line.qty);
  }, [line, b]);

  const picks = pieces.map(chosen);
  const used = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of picks) if (v) map.set(v.id, (map.get(v.id) ?? 0) + 1);
    return map;
  }, [picks]);
  // the total follows the picked colours / sizes; an open piece counts at its lowest price
  const total = pieces.reduce((sum, p, i) => sum + (picks[i]?.unit ?? p.item.unit ?? 0), 0);
  const price = Math.min(b.price ?? 0, total);
  const save = total - price;
  const complete = picks.every(Boolean);
  const max = complete ? Math.min(99, ...picks.map((v) => Math.floor(Math.max(0, v!.stock) / (used.get(v!.id) ?? 1)))) : 99;
  useEffect(() => { if (complete && max >= 1 && qty > max) setQty(max); }, [complete, max, qty]);

  // the first thing still missing decides the button text and where it takes the shopper
  const openAt = pieces.findIndex((_, i) => !picks[i]);
  const shortAt = complete && max < 1 ? pieces.findIndex((_, i) => (used.get(picks[i]!.id) ?? 1) > Math.max(0, picks[i]!.stock)) : -1;
  const nameOf = (p: Piece) => pick(lang, p.item.name_ar, p.item.name_en) + (p.no ? ` (${p.no})` : "");
  // the button is small: a long product name is left out there (the press scrolls to that piece)
  const short = (p: Piece) => { const n = nameOf(p); return n.length <= 18 ? n : null; };
  const need = openAt >= 0 ? (!pieces[openAt]!.color && axesOf(pieces[openAt]!.variants).colors.length > 0 ? "Color" : "Size") : null;
  const cta = out ? t("bundles.unavailable")
    : openAt >= 0 ? short(pieces[openAt]!) ? t(need === "Color" ? "bundles.needColorOf" : "bundles.needSizeOf", { name: short(pieces[openAt]!)! }) : t(need === "Color" ? "bundles.needColor" : "bundles.needSize")
      : shortAt >= 0 ? short(pieces[shortAt]!) ? t("bundles.notEnoughOf", { name: short(pieces[shortAt]!)! }) : t("bundles.notEnough")
        : t(line ? "bundles.saveEdit" : "bundles.addCta");

  const onCta = async () => {
    const stop = openAt >= 0 ? openAt : shortAt;
    if (stop >= 0) {
      setAsked(true);
      document.getElementById(`piece-${pieces[stop]!.key}`)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
      return;
    }
    if (adding) return;
    setAdding(true);
    const res = await cart.addBundle(b.id, picks.map((v) => v!.id), qty, line?.line_id);
    setAdding(false);
    if (!res.ok) { toast.showToast("error", t(bundleAddError(res.reason))); return; }
    if (line) {
      toast.showToast("success", t("bundles.edited"));
      void navigate(`/${lang}/cart`);
      return;
    }
    toast.showToast(res.capped ? "info" : "success", t(res.capped ? "cart.cappedNotice" : "bundles.added"));
    cart.openDrawer();
  };

  const change = (i: number, next: Partial<Piece>) => setPieces((cur) => cur.map((p, n) => {
    if (n !== i) return p;
    const now = { ...p, ...next };
    // a size that does not come in the new colour is dropped
    if (next.color !== undefined && now.size && !p.variants.some((v) => v.color_id === now.color && v.size_key === now.size)) now.size = null;
    if (next.size !== undefined && now.color && !p.variants.some((v) => v.color_id === now.color && v.size_key === now.size)) now.color = null;
    return now;
  }));

  const stepper = (
    <div className="flex shrink-0 items-center rounded-md border border-border-strong bg-surface">
      <button type="button" aria-label={t("cart.decrease")} disabled={qty <= 1} onClick={() => setQty((q) => q - 1)} className="flex h-12 w-10 cursor-pointer items-center justify-center disabled:opacity-40"><MinusIcon className="size-3.5" /></button>
      <span className="num w-7 text-center text-base font-extrabold" aria-live="polite">{qty}</span>
      <button type="button" aria-label={t("cart.increase")} disabled={qty >= max} onClick={() => setQty((q) => q + 1)} className="flex h-12 w-10 cursor-pointer items-center justify-center disabled:opacity-40"><PlusIcon className="size-3.5" /></button>
    </div>
  );
  const button = (
    <button type="button" onClick={() => void onCta()} disabled={out || adding} aria-busy={adding}
      className="min-h-12 min-w-0 flex-1 cursor-pointer rounded-md bg-action px-3 text-sm font-extrabold leading-snug text-on-action transition-colors duration-150 hover:bg-action-hover disabled:cursor-not-allowed disabled:bg-border disabled:text-text-muted sm:text-base">
      {cta}
    </button>
  );
  const store = pick(lang, b.vendor.name_ar, b.vendor.name_en);
  const crumbs = [{ label: t("nav.home"), href: `/${lang}` }, { label: t("bundles.title"), href: `/${lang}/bundles` }, { label: name }];

  return (
    <div className="flex flex-col gap-5 pb-44 lg:pb-0">
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLd([
        breadcrumbLd(lang === "en" ? "en" : "ar", crumbs.map((c) => ({ name: c.label, path: c.href }))),
        {
          "@context": "https://schema.org", "@type": "Product", name, sku: b.id, category: t("bundles.title"),
          description: b.description || undefined, image: b.images.filter(Boolean).map((p) => absoluteMediaUrl(p)),
          offers: {
            "@type": "Offer", priceCurrency: "EGP", price: ((b.price ?? 0) / 100).toFixed(2),
            availability: out ? "https://schema.org/OutOfStock" : "https://schema.org/InStock",
            url: `${siteUrl()}/${lang}/bundle/${encodeURIComponent(b.slug)}`, seller: { "@type": "Organization", name: store },
            ...(b.ends_at ? { priceValidUntil: b.ends_at.slice(0, 10) } : {}),
          },
        },
      ])} />
      <Breadcrumbs label={t("a11y.breadcrumbs")} items={crumbs} />

      {/* hero: edge to edge on phones, a rounded card from sm up */}
      <header className="relative -mx-4 flex flex-col gap-6 bg-ink px-4 py-5 text-white sm:mx-0 sm:rounded-2xl sm:p-8 lg:flex-row lg:items-center">
        <div className="flex min-w-0 flex-col items-start gap-3 lg:w-[330px] lg:shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-white/50 px-3.5 py-1.5 text-xs font-extrabold"><LayersIcon className="size-4" />{t("bundles.pieces", { count: b.pieces })}</span>
          <h1 className="text-2xl font-black leading-snug sm:text-[32px]">{name}</h1>
          {b.description ? <p className="whitespace-pre-line text-sm leading-relaxed text-white/85">{b.description}</p> : null}
          <p className="num mt-1 flex flex-wrap items-baseline gap-x-3">
            <strong className="text-[28px] font-black leading-tight sm:text-[38px]">{money(b.price ?? 0, lang)}</strong>
            {b.save ? <s className="text-sm text-white/75 sm:text-base">{money(b.total, lang)}</s> : null}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            {b.save ? <span className="num rounded-lg bg-featured px-3 py-1.5 text-sm font-black text-ink">{t("bundles.save", { amount: shortMoney(b.save, lang) })}</span> : null}
            {b.ends_at ? <span className="inline-flex items-center gap-1.5 text-xs font-bold"><CalendarIcon className="size-4" />{t("bundles.endsOn", { date: bundleDate(b.ends_at, lang) })}</span> : null}
          </div>
        </div>
        <ul className="flex min-w-0 flex-1 items-start gap-1.5 overflow-x-auto pb-1 sm:gap-3 lg:justify-center">
          {b.items.map((it, i) => (
            <li key={it.product_id} className="contents">
              {i > 0 ? (
                <span aria-hidden="true" className="mt-9 flex size-6 shrink-0 items-center justify-center rounded-full bg-featured text-ink sm:mt-[84px] sm:size-[34px]"><PlusIcon className="size-3.5 sm:size-4.5" strokeWidth={3} /></span>
              ) : null}
              <Link to={`/${lang}/product/${encodeURIComponent(pick(lang, it.slug_ar, it.slug_en))}`} className="group flex w-24 min-w-0 shrink-0 flex-col items-center gap-1 text-center sm:w-auto sm:min-w-[130px] sm:max-w-[209px] sm:flex-1">
                <span className="relative block h-[100px] w-full overflow-hidden rounded-lg bg-white sm:h-[202px]">
                  <MediaImg path={it.image ?? ""} alt={pick(lang, it.name_ar, it.name_en)} width={210} height={202} eager className="absolute inset-0 size-full !bg-white" />
                  {it.qty > 1 ? <span className="num absolute end-1.5 top-1.5 rounded-md bg-featured px-2 py-0.5 text-xs font-black text-ink">×{it.qty}</span> : null}
                </span>
                <span className="mt-1 line-clamp-2 text-xs font-extrabold leading-snug group-hover:underline sm:text-sm">{pick(lang, it.name_ar, it.name_en)}</span>
                <span className="num text-2xs text-white/85 sm:text-xs">{money(it.unit ?? 0, lang)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <BundleHeart bundleId={b.id} initial={wished.includes(b.id)} className="!absolute end-4 top-4" />
      </header>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_350px]">
        <section aria-label={t(b.needs_choice ? "bundles.pickTitle" : "bundles.piecesTitle")} className="flex min-w-0 flex-col gap-3.5">
          <h2 className="text-lg font-black text-text sm:text-xl">{t(b.needs_choice ? "bundles.pickTitle" : "bundles.piecesTitle")}</h2>
          {pieces.map((p, i) => <PieceCard key={p.key} piece={p} pick={picks[i] ?? null} lang={lang} warn={(asked && !picks[i]) || i === shortAt} taken={used} onChange={(next) => change(i, next)} />)}
        </section>

        <aside aria-label={t("bundles.yours")} className="hidden flex-col gap-4 rounded-lg border-[1.5px] border-ink bg-surface p-[18px] lg:sticky lg:top-32 lg:flex">
          <h2 className="text-lg font-black text-text">{t("bundles.yours")}</h2>
          <ul className="flex flex-col gap-3">
            {pieces.map((p, i) => (
              <li key={p.key} className="flex items-start justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-extrabold leading-snug text-text">{pick(lang, p.item.name_ar, p.item.name_en)}</span>
                  <span className={`text-xs ${picks[i] ? "text-text-muted" : "font-bold text-action"}`}>{picks[i] ? variantText(picks[i]!, lang, t) : t(axesOf(p.variants).colors.length > 0 && !p.color ? "bundles.needColor" : "bundles.needSize")}</span>
                </span>
                <span className="num shrink-0 text-xs text-text-muted">{money(picks[i]?.unit ?? p.item.unit ?? 0, lang)}</span>
              </li>
            ))}
          </ul>
          <dl className="num flex flex-col gap-2 border-t border-dashed border-border-strong pt-4 text-sm">
            <div className="flex justify-between text-text-muted"><dt>{t("bundles.total")}</dt><dd><s>{money(total * qty, lang)}</s></dd></div>
            <div className="flex justify-between font-extrabold text-success-strong"><dt>{t("bundles.youSave")}</dt><dd>{money(save * qty, lang)}</dd></div>
            <div className="mt-2 flex items-baseline justify-between"><dt className="font-extrabold text-text">{t("bundles.price")}</dt><dd className="text-[25px] font-black leading-tight text-action">{money(price * qty, lang)}</dd></div>
          </dl>
          <div className="flex gap-2.5">{stepper}{button}</div>
          <ul className="flex flex-col gap-2.5 text-xs text-text-muted">
            <li className="flex items-center gap-2"><TruckIcon className="size-4" />{t("bundles.ship")}</li>
            <li><Link to={`/${lang}/store/${encodeURIComponent(b.vendor.slug)}`} className="flex items-center gap-2 hover:text-action"><StoreIcon className="size-4" />{t("bundles.soldBy", { store })}</Link></li>
          </ul>
        </aside>
      </div>

      {others.length > 0 ? (
        <section aria-labelledby="other-bundles" className="flex flex-col gap-4 pt-2">
          <BundleHeading id="other-bundles">{t("bundles.more")}</BundleHeading>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {others.map((o) => <li key={o.id} className="min-w-0"><BundleCard bundle={o} lang={lang} wished={wished.includes(o.id)} imageClass="h-[190px]" /></li>)}
          </ul>
        </section>
      ) : null}

      {/* phones and tablets: the price and the button stay in reach, above the bottom bar */}
      <div data-buy-bar className="fixed inset-x-3 bottom-[calc(var(--bottom-nav-h,0px)+var(--bottom-nav-clear,0px)+12px)] z-40 mx-auto max-w-2xl rounded-xl border border-ink bg-surface p-3 shadow-[0_8px_28px_rgb(0_0_0/0.16)] lg:hidden">
        <p className="num mb-2 flex items-baseline gap-2">
          <strong className="text-lg font-black text-action">{money(price * qty, lang)}</strong>
          {save > 0 ? <s className="text-xs text-text-muted">{money(total * qty, lang)}</s> : null}
          {save > 0 ? <span className="ms-auto text-xs font-bold text-success-strong">{t("bundles.save", { amount: money(save * qty, lang) })}</span> : null}
        </p>
        <div className="flex gap-2.5">{stepper}{button}</div>
      </div>
    </div>
  );
}

function PieceCard({ piece: p, pick: picked, lang, warn, taken, onChange }: {
  piece: Piece; pick: BundleVariant | null; lang: string; warn: boolean; taken: Map<string, number>; onChange: (next: Partial<Piece>) => void;
}) {
  const { t } = useTranslation();
  const { colors, sizes } = axesOf(p.variants);
  const name = pick(lang, p.item.name_ar, p.item.name_en);
  // stock of one option given the other pick
  const stockOf = (color: string | null, size: string | null) =>
    p.variants.filter((v) => (!color || v.color_id === color) && (!size || v.size_key === size)).reduce((s, v) => s + Math.max(0, v.stock), 0);
  const image = p.variants.find((v) => v.color_id === p.color && v.image)?.image ?? p.item.image ?? "";
  const status = !picked
    ? { cls: "text-action", text: t(colors.length > 0 && !p.color ? "bundles.needColor" : "bundles.needSize") }
    : picked.stock < (taken.get(picked.id) ?? 1) ? { cls: "text-danger", text: t("bundles.soldOut") }
      : picked.stock <= 5 ? { cls: "text-warning-strong", text: t("bundles.onlyLeft", { count: picked.stock }) }
        : { cls: "text-success-strong", text: t("bundles.inStock") };
  const opt = (on: boolean) => `flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-md border px-3.5 text-sm font-bold transition-colors duration-150 disabled:cursor-not-allowed disabled:bg-surface-alt disabled:text-text-faint disabled:line-through ${
    on ? "border-action bg-surface-tint shadow-[inset_0_0_0_1px_var(--color-action)]" : "border-border-strong bg-surface text-text hover:border-text-muted"}`;
  return (
    <article id={`piece-${p.key}`} className={`flex gap-3 rounded-lg border bg-surface p-3 sm:gap-[18px] sm:p-4 ${warn ? "border-action" : "border-border"}`}>
      <Link to={`/${lang}/product/${encodeURIComponent(pick(lang, p.item.slug_ar, p.item.slug_en))}`} tabIndex={-1} aria-hidden="true" className="shrink-0">
        <MediaImg key={image} path={image} alt="" width={130} height={130} className="size-[84px] rounded-md border border-border sm:size-[130px]" />
      </Link>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <div>
          <div className="flex flex-col justify-between gap-x-3 sm:flex-row sm:items-baseline">
            <h3 className="text-base font-extrabold leading-snug text-text">
              <Link to={`/${lang}/product/${encodeURIComponent(pick(lang, p.item.slug_ar, p.item.slug_en))}`} className="hover:text-action">{name}</Link>
              {p.no ? <span className="ms-2 whitespace-nowrap rounded-full bg-surface-tint px-2 py-0.5 text-2xs font-extrabold text-action">{t("bundles.pieceNo", { n: p.no })}</span> : null}
            </h3>
            <span className="num shrink-0 text-xs text-text-muted">{t("bundles.separate", { amount: money(picked?.unit ?? p.item.unit ?? 0, lang) })}</span>
          </div>
          <p className={`mt-0.5 text-xs font-extrabold ${status.cls}`} aria-live="polite">{status.text}</p>
        </div>
        {colors.length > 0 ? (
          <div role="group" aria-label={`${t("bundles.color")} — ${name}`} className="flex flex-col gap-1.5">
            <span className="text-xs font-extrabold text-text">{t("bundles.color")}</span>
            <div className="flex flex-wrap gap-2">
              {colors.map((c) => (
                <button key={c.id} type="button" aria-pressed={p.color === c.id} disabled={c.stock < 1} onClick={() => onChange({ color: c.id })} className={opt(p.color === c.id)}>
                  <span aria-hidden="true" className="size-[22px] shrink-0 rounded-full border border-black/15" style={c.hex ? { backgroundColor: c.hex } : { background: "conic-gradient(#e53935,#fdd835,#43a047,#1e88e5,#8e24aa,#e53935)" }} />
                  {pick(lang, c.ar, c.en)}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        {sizes.length > 0 ? (
          <div role="group" aria-label={`${t("bundles.size")} — ${name}`} className="flex flex-col gap-1.5">
            <span className="text-xs font-extrabold text-text">{t("bundles.size")}</span>
            <div className="flex flex-wrap gap-2">
              {sizes.map((s) => {
                const gone = stockOf(p.color, s.id) < 1;
                return (
                  <button key={s.id} type="button" aria-pressed={p.size === s.id} disabled={gone} title={gone ? t("bundles.soldOut") : undefined}
                    onClick={() => onChange({ size: s.id })} className={`min-w-14 ${opt(p.size === s.id)}`}>{pick(lang, s.ar, s.en)}</button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function HydrateFallback() {
  return <BundleSkeleton />;
}
