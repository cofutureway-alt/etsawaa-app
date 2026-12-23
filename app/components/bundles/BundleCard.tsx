import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { MediaImg } from "~/components/catalog/MediaImg";
import { CartIcon, HeartIcon, LayersIcon, PlusIcon } from "~/components/ui/icons";
import { useToast } from "~/components/ui/Toast";
import { useCart } from "~/features/cart/store";
import { bundleTiles, money, pick, shortMoney, type Bundle } from "~/features/bundles/api";

/** The bundle's product pictures in one frame, joined by a "+" badge. */
export function BundleMosaic({ bundle, className = "h-[200px] sm:h-[216px]", eager = false }: {
  bundle: Pick<Bundle, "image_path" | "items" | "pieces">; className?: string; eager?: boolean;
}) {
  const { images, more } = bundleTiles(bundle);
  const n = images.length;
  const grid = n === 1 ? "grid-cols-1" : n === 2 ? "grid-cols-2" : n === 3 ? "grid-cols-[2fr_1fr] grid-rows-2" : "grid-cols-2 grid-rows-2";
  return (
    <div className={`relative ${className}`}>
      <div className={`grid h-full gap-0.5 bg-[#ecdcdc] ${grid}`}>
        {images.map((path, i) => (
          <div key={i} className={`relative min-h-0 min-w-0 overflow-hidden bg-white ${n === 3 && i === 0 ? "row-span-2" : ""}`}>
            <MediaImg path={path} alt="" width={400} height={400} eager={eager && i === 0} className="absolute inset-0 size-full !bg-white" />
            {more > 0 && i === n - 1 ? (
              <span className="num absolute inset-0 flex items-center justify-center bg-ink/70 text-lg font-black text-white">+{more}</span>
            ) : null}
          </div>
        ))}
      </div>
      {n > 1 ? (
        <span aria-hidden="true"
          className={`absolute top-1/2 flex size-[30px] -translate-y-1/2 items-center justify-center rounded-full bg-ink text-white shadow-[0_0_0_3px_#fff] ltr:-translate-x-1/2 rtl:translate-x-1/2 ${n === 3 ? "start-[66.66%]" : "start-1/2"}`}>
          <PlusIcon className="size-3.5" strokeWidth={3} />
        </span>
      ) : null}
    </div>
  );
}

/** Dark strip: piece count on one side, the saving on the other. */
export function BundleStrip({ pieces, save, className = "" }: { pieces: number; save: number | null | undefined; className?: string }) {
  const { t, i18n } = useTranslation();
  return (
    <div className={`flex items-center justify-between gap-2 bg-ink px-3 py-2 text-xs text-white ${className}`}>
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap font-extrabold">
        <LayersIcon className="size-4" />
        {t("bundles.pieces", { count: pieces })}
      </span>
      {save ? (
        <span className="num whitespace-nowrap rounded-md bg-featured px-2.5 py-0.5 font-black text-ink">
          {t("bundles.save", { amount: shortMoney(save, i18n.language) })}
        </span>
      ) : null}
    </div>
  );
}

export function BundleHeart({ bundleId, initial = false, className = "" }: { bundleId: string; initial?: boolean; className?: string }) {
  const { t } = useTranslation();
  const toast = useToast();
  const navigate = useNavigate();
  const lang = useParams().lang === "en" ? "en" : "ar";
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    if (busy) return;
    setBusy(true);
    const before = saved;
    setSaved(!before);
    const res = await fetch("/api/wishlist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bundle_id: bundleId }) }).catch(() => null);
    const body = res ? ((await res.json().catch(() => ({}))) as { ok?: boolean; added?: boolean }) : {};
    setBusy(false);
    if (res?.status === 401) {
      setSaved(before);
      toast.showToast("info", t("store.wish.signInFirst"));
      void navigate(`/${lang}/auth/login?next=${encodeURIComponent(location.pathname + location.search)}`);
      return;
    }
    setSaved(body.ok ? body.added === true : before);
    toast.showToast(body.ok ? "success" : "error", t(body.ok ? (body.added ? "store.wish.added" : "store.wish.removed") : "errors.generic"));
  };
  return (
    <button type="button" onClick={() => void toggle()} aria-pressed={saved} aria-label={t(saved ? "bundles.wishRemove" : "bundles.wishAdd")}
      className={`flex size-9 cursor-pointer items-center justify-center rounded-full bg-white shadow-[0_1px_4px_rgba(0,0,0,.14)] transition-colors duration-150 hover:text-action ${saved ? "text-action" : "text-text-muted"} ${className}`}>
      <HeartIcon filled={saved} className="size-4.5" />
    </button>
  );
}

/** Toast text for a refused "add to cart". */
export function bundleAddError(reason: string | undefined): string {
  if (reason === "out_of_stock") return "bundles.unavailable";
  if (reason === "limit") return "bundles.cartFull";
  return "bundles.addFailed";
}

/** The bundle as shoppers see it in lists. `preview` turns off every action (merchant and admin screens). */
export function BundleCard({ bundle, lang, wished = false, preview = false, eager = false, imageClass }: {
  bundle: Bundle; lang: string; wished?: boolean; preview?: boolean; eager?: boolean; imageClass?: string;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const cart = useCart(preview);
  const [adding, setAdding] = useState(false);
  const name = pick(lang, bundle.name_ar, bundle.name_en);
  const href = `/${lang}/bundle/${encodeURIComponent(bundle.slug)}`;
  const out = bundle.state === "out";
  const cta = "mt-0.5 flex min-h-[42px] w-full items-center justify-center gap-2 rounded-md border text-center text-sm font-extrabold transition-colors duration-150";

  const add = async () => {
    if (!bundle.single_variants || adding || !cart) return;
    setAdding(true);
    const res = await cart.addBundle(bundle.id, bundle.single_variants, 1);
    setAdding(false);
    if (!res.ok) { toast.showToast("error", t(bundleAddError(res.reason))); return; }
    toast.showToast(res.capped ? "info" : "success", t(res.capped ? "cart.cappedNotice" : "bundles.added"));
    cart.openDrawer();
  };

  return (
    <article className="relative flex h-full min-w-0 flex-col overflow-hidden rounded-lg border-[1.5px] border-ink bg-surface transition-shadow duration-200 hover:shadow-2">
      {preview ? <BundleMosaic bundle={bundle} className={imageClass} /> : (
        <>
          <Link to={href} tabIndex={-1} aria-hidden="true" className="block"><BundleMosaic bundle={bundle} className={imageClass} eager={eager} /></Link>
          <BundleHeart bundleId={bundle.id} initial={wished} className="absolute end-2.5 top-2.5" />
        </>
      )}
      <BundleStrip pieces={bundle.pieces} save={bundle.save} />
      <div className="flex flex-1 flex-col gap-2 p-3">
        <h3 className="line-clamp-2 min-h-11 text-base font-extrabold leading-[1.45] text-text">
          {preview ? name : <Link to={href} className="transition-colors duration-150 hover:text-action">{name}</Link>}
        </h3>
        {preview ? <span className="text-2xs font-bold text-text-muted">{pick(lang, bundle.vendor.name_ar, bundle.vendor.name_en)}</span> : (
          <Link to={`/${lang}/store/${encodeURIComponent(bundle.vendor.slug)}`} className="w-fit max-w-full truncate text-2xs font-bold text-text-muted hover:text-action">
            {pick(lang, bundle.vendor.name_ar, bundle.vendor.name_en)}
          </Link>
        )}
        <div className="num mt-auto flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <strong className="text-[19px] font-black leading-tight text-action">{money(bundle.price ?? 0, lang)}</strong>
          {bundle.save ? <s className="text-xs font-semibold text-text-muted">{money(bundle.total, lang)}</s> : null}
        </div>
        {preview ? (
          <span aria-hidden="true" className={`${cta} ${bundle.needs_choice ? "border-action bg-surface text-action" : "border-action bg-action text-on-action"}`}>
            {bundle.needs_choice ? t("bundles.chooseCta") : <><CartIcon className="size-4.5" />{t("bundles.addCta")}</>}
          </span>
        ) : out ? (
          <span className={`${cta} border-border bg-surface-tint text-text-muted`}>{t("bundles.unavailable")}</span>
        ) : bundle.needs_choice || !bundle.single_variants ? (
          <Link to={href} className={`${cta} border-action bg-surface text-action hover:bg-action hover:text-on-action`}>{t("bundles.chooseCta")}</Link>
        ) : (
          <button type="button" onClick={() => void add()} disabled={adding} aria-busy={adding}
            className={`${cta} cursor-pointer border-action bg-action text-on-action hover:border-action-hover hover:bg-action-hover disabled:opacity-60`}>
            <CartIcon className="size-4.5" />{t("bundles.addCta")}
          </button>
        )}
      </div>
    </article>
  );
}

/** Red bar + title, as on the home sections. */
export function BundleHeading({ children, id }: { children: string; id?: string }) {
  return (
    <h2 id={id} className="relative ps-3.5 text-lg font-black text-text before:absolute before:inset-y-1 before:start-0 before:w-1 before:bg-action sm:text-xl">{children}</h2>
  );
}
