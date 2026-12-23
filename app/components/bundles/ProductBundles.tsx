import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { MediaImg } from "~/components/catalog/MediaImg";
import { ChevronDownIcon, LayersIcon, PlusIcon } from "~/components/ui/icons";
import { money, pick, shortMoney, type Bundle } from "~/features/bundles/api";
import { BundleHeading, BundleStrip } from "./BundleCard";

/** Under the buy button: "this product is in 2 bundles", jumps to them. */
export function InBundlesNote({ bundles, lang }: { bundles: Bundle[]; lang: string }) {
  const { t } = useTranslation();
  if (bundles.length === 0) return null;
  const best = Math.max(...bundles.map((b) => b.save ?? 0));
  return (
    <a href="#product-bundles" className="flex min-h-[50px] items-center gap-2.5 rounded-lg bg-ink px-4 py-2 text-sm font-extrabold text-white transition-opacity duration-150 hover:opacity-90">
      <LayersIcon className="size-5 shrink-0" />
      <span className="min-w-0 flex-1">{t("bundles.inProduct", { count: bundles.length, amount: shortMoney(best, lang) })}</span>
      <ChevronDownIcon className="size-4 shrink-0" />
    </a>
  );
}

/** Product page section: each bundle with its products joined by "+". */
export function ProductBundles({ bundles, productId, lang }: { bundles: Bundle[]; productId: string; lang: string }) {
  const { t } = useTranslation();
  if (bundles.length === 0) return null;
  return (
    <section id="product-bundles" aria-labelledby="product-bundles-title" className="flex scroll-mt-28 flex-col gap-4">
      <BundleHeading id="product-bundles-title">{t("bundles.product.title")}</BundleHeading>
      <ul className={`grid gap-4 ${bundles.length > 1 ? "lg:grid-cols-2" : ""}`}>
        {bundles.map((b) => {
          const href = `/${lang}/bundle/${encodeURIComponent(b.slug)}`;
          // small bundles show a repeated piece as many times as it comes
          const tiles = b.pieces <= 4 ? b.items.flatMap((i) => Array.from({ length: i.qty }, () => ({ ...i, qty: 1 }))) : b.items;
          let marked = false;
          return (
            <li key={b.id} className="flex min-w-0 flex-col overflow-hidden rounded-lg border-[1.5px] border-ink bg-surface">
              <BundleStrip pieces={b.pieces} save={b.save} className="!px-4 !py-3 !text-sm" />
              <div className="flex flex-1 flex-col gap-3.5 p-4">
                <h3 className="text-base font-extrabold text-text"><Link to={href} className="hover:text-action">{pick(lang, b.name_ar, b.name_en)}</Link></h3>
                <div className="flex items-start gap-2 overflow-x-auto pb-1">
                  {tiles.map((it, i) => {
                    const mine = it.product_id === productId && !marked;
                    if (mine) marked = true;
                    return (
                      <div key={i} className="contents">
                        {i > 0 ? <span aria-hidden="true" className="mt-[52px] flex size-7 shrink-0 items-center justify-center rounded-full bg-ink text-white"><PlusIcon className="size-3.5" strokeWidth={3} /></span> : null}
                        <div className="w-[104px] max-w-[152px] shrink-0 sm:w-auto sm:min-w-[96px] sm:flex-1">
                          <span className={`relative block h-[132px] overflow-hidden rounded-lg border ${mine ? "border-action" : "border-border"}`}>
                            <MediaImg path={it.image ?? ""} alt="" width={152} height={132} className="absolute inset-0 size-full !bg-white" />
                            {it.qty > 1 ? <span className="num absolute end-1.5 top-1.5 rounded-md bg-featured px-1.5 text-2xs font-black text-ink">×{it.qty}</span> : null}
                            {mine ? <span className="absolute inset-x-0 bottom-0 bg-action py-1 text-center text-2xs font-extrabold text-on-action">{t("bundles.thisProduct")}</span> : null}
                          </span>
                          <span className="mt-1.5 line-clamp-2 text-xs font-extrabold leading-snug text-text">{pick(lang, it.name_ar, it.name_en)}</span>
                          <span className="num block text-2xs text-text-muted">{money(it.unit ?? 0, lang)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-dashed border-border-strong pt-3.5">
                  <span className="num flex flex-wrap items-baseline gap-x-2">
                    <strong className="text-xl font-black text-action">{money(b.price ?? 0, lang)}</strong>
                    {b.save ? <s className="text-xs text-text-muted">{money(b.total, lang)}</s> : null}
                  </span>
                  <Link to={href} className="inline-flex min-h-11 items-center rounded-md bg-action px-5 text-sm font-extrabold text-on-action transition-colors duration-150 hover:bg-action-hover">{t("bundles.view")}</Link>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
