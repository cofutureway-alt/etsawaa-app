import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { MediaImg } from "~/components/catalog/MediaImg";
import { LayersIcon, MinusIcon, PencilIcon, PlusIcon, TrashIcon } from "~/components/ui/icons";
import { useCart } from "~/features/cart/store";
import { money, pick, shortMoney, type BundleLine, type BundlePiece } from "~/features/bundles/api";
import { BundleStrip } from "./BundleCard";

/** Pieces merged for display: a price remainder can split one choice into two priced rows. */
export function shownPieces(line: Pick<BundleLine, "pieces">): BundlePiece[] {
  const map = new Map<string, BundlePiece>();
  for (const p of line.pieces ?? []) {
    const hit = map.get(p.variant_id);
    map.set(p.variant_id, hit ? { ...hit, cnt: hit.cnt + p.cnt } : p);
  }
  return [...map.values()];
}

export const editHref = (line: BundleLine, lang: string) => `/${lang}/bundle/${encodeURIComponent(line.slug ?? "")}?line=${encodeURIComponent(line.line_id)}`;

function problem(line: BundleLine): string | null {
  if (line.ok === false) return line.reason === "choices" ? "bundles.cart.repick" : "bundles.cart.gone";
  if (line.available != null && line.qty > line.available) return "bundles.cart.out";
  return null;
}

function Stepper({ line, size }: { line: BundleLine; size: string }) {
  const { t } = useTranslation();
  const cart = useCart();
  const max = Math.min(line.available ?? 99, 99);
  const btn = `flex ${size} cursor-pointer items-center justify-center text-text transition-colors duration-150 hover:bg-surface-tint disabled:cursor-not-allowed disabled:opacity-40`;
  return (
    <div className="flex items-center rounded-md border border-border-strong">
      <button type="button" aria-label={t("cart.decrease")} disabled={line.qty <= 1} onClick={() => void cart.setBundleQty(line.line_id, line.qty - 1)} className={btn}><MinusIcon className="size-3.5" /></button>
      <span className="num w-8 text-center text-sm font-extrabold">{line.qty}</span>
      <button type="button" aria-label={t("cart.increase")} disabled={line.qty >= max} onClick={() => void cart.setBundleQty(line.line_id, line.qty + 1)} className={btn}><PlusIcon className="size-3.5" /></button>
    </div>
  );
}

/** One bundle on the cart page. */
export function CartBundle({ line, lang }: { line: BundleLine; lang: string }) {
  const { t } = useTranslation();
  const cart = useCart();
  const issue = problem(line);
  if (line.ok === undefined) return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg border-[1.5px] border-ink bg-surface motion-reduce:animate-none" />;
  const price = (line.price ?? 0) * line.qty;
  const total = (line.total ?? 0) * line.qty;
  const name = pick(lang, line.name_ar, line.name_en);
  return (
    <section aria-label={name} className="overflow-hidden rounded-lg border-[1.5px] border-ink bg-surface">
      <BundleStrip pieces={line.count ?? line.variant_ids.length} save={line.ok ? total - price : null} className="!px-4 !py-3 !text-sm" />
      <div className="flex flex-col gap-3.5 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-text sm:text-[17px]">
              {line.ok || line.reason === "choices" ? <Link to={`/${lang}/bundle/${encodeURIComponent(line.slug ?? "")}`} className="hover:text-action">{name}</Link> : name || t("bundles.notFound")}
            </h2>
            {line.vendor ? <p className="mt-0.5 text-xs text-text-muted">{t("bundles.storeName", { store: pick(lang, line.vendor.name_ar, line.vendor.name_en) })}</p> : null}
          </div>
          <button type="button" aria-label={t("cart.remove")} onClick={() => void cart.setBundleQty(line.line_id, 0)}
            className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border text-text-muted transition-colors duration-150 hover:bg-surface-tint hover:text-danger">
            <TrashIcon className="size-4" />
          </button>
        </div>
        {line.pieces?.length ? (
          <ul className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
            {shownPieces(line).map((p) => {
              const pieceName = pick(lang, p.name_ar, p.name_en);
              return (
                <li key={p.variant_id} className="flex min-w-0 items-center gap-3">
                  <MediaImg path={p.image ?? ""} alt="" width={56} height={56} className="size-14 shrink-0 rounded-md border border-border" />
                  <span className="min-w-0">
                    <span className="line-clamp-2 text-sm font-bold leading-snug text-text">{p.cnt > 1 ? <span className="num text-action">{p.cnt} × </span> : null}{pieceName}</span>
                    <span className="block truncate text-xs text-text-muted">{pick(lang, p.label_ar, p.label_en)}</span>
                  </span>
                </li>
              );
            })}
          </ul>
        ) : null}
        {issue ? <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{t(issue)}</p> : null}
        {line.ok || line.reason === "choices" ? (
          <div className="flex flex-wrap items-center gap-3 border-t border-dashed border-border-strong pt-3.5">
            {line.ok ? <Stepper line={line} size="size-11" /> : null}
            <Link to={editHref(line, lang)} className="inline-flex min-h-11 items-center gap-2 rounded-md border border-border-strong px-4 text-sm font-extrabold text-text transition-colors duration-150 hover:bg-surface-tint">
              <PencilIcon className="size-4" />{t("bundles.cart.edit")}
            </Link>
            {line.ok ? (
              <span className="num ms-auto flex flex-wrap items-baseline gap-2">
                {total > price ? <s className="text-sm text-text-muted">{money(total, lang)}</s> : null}
                <strong className="text-[19px] font-black text-text">{money(price, lang)}</strong>
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** One bundle inside the cart drawer. */
export function DrawerBundle({ line, lang }: { line: BundleLine; lang: string }) {
  const { t } = useTranslation();
  const cart = useCart();
  const issue = problem(line);
  if (line.ok === undefined) return <li aria-hidden="true" className="h-40 animate-pulse rounded-lg bg-border motion-reduce:animate-none" />;
  const save = line.ok ? ((line.total ?? 0) - (line.price ?? 0)) * line.qty : 0;
  return (
    <li className="overflow-hidden rounded-lg border-[1.5px] border-ink">
      <BundleStrip pieces={line.count ?? line.variant_ids.length} save={save} />
      <div className="flex flex-col gap-2 p-3">
        <Link to={`/${lang}/bundle/${encodeURIComponent(line.slug ?? "")}`} onClick={cart.closeDrawer} className="line-clamp-2 text-sm font-extrabold text-text hover:text-action">
          {pick(lang, line.name_ar, line.name_en) || t("bundles.notFound")}
        </Link>
        <ul className="flex flex-col gap-1.5">
          {shownPieces(line).map((p) => (
            <li key={p.variant_id} className="flex items-center gap-2">
              <MediaImg path={p.image ?? ""} alt="" width={36} height={36} className="size-9 shrink-0 rounded border border-border" />
              <span className="min-w-0 text-2xs">
                <span className="block truncate font-bold text-text">{p.cnt > 1 ? `${p.cnt} × ` : ""}{pick(lang, p.name_ar, p.name_en)}</span>
                <span className="block truncate text-text-muted">{pick(lang, p.label_ar, p.label_en)}</span>
              </span>
            </li>
          ))}
        </ul>
        {issue ? <p className="text-2xs font-bold text-danger">{t(issue)}</p> : null}
        <div className="flex items-center gap-2">
          {line.ok ? <Stepper line={line} size="size-8" /> : null}
          <button type="button" aria-label={t("cart.remove")} onClick={() => void cart.setBundleQty(line.line_id, 0)}
            className="flex size-8 cursor-pointer items-center justify-center rounded-md text-text-muted transition-colors duration-150 hover:bg-surface-tint hover:text-danger">
            <TrashIcon className="size-4" />
          </button>
          {line.ok ? <strong className="num ms-auto text-sm font-black text-text">{money((line.price ?? 0) * line.qty, lang)}</strong> : null}
        </div>
      </div>
    </li>
  );
}

/** One bundle in the checkout summary (read only). */
export function CartBundleMini({ line, lang }: { line: BundleLine; lang: string }) {
  const { t } = useTranslation();
  const save = ((line.total ?? 0) - (line.price ?? 0)) * line.qty;
  return (
    <li className="rounded-md border-[1.5px] border-ink p-2.5">
      <div className="flex items-start gap-2">
        <LayersIcon className="mt-0.5 size-4 shrink-0 text-ink" />
        <span className="min-w-0 flex-1 text-sm font-extrabold text-text">{pick(lang, line.name_ar, line.name_en)}</span>
        <span className="num shrink-0 text-sm font-extrabold text-text">{money((line.price ?? 0) * line.qty, lang)}</span>
      </div>
      <ul className="mt-2 flex flex-col gap-1.5">
        {shownPieces(line).map((p) => (
          <li key={p.variant_id} className="flex items-center gap-2 text-2xs text-text-muted">
            <MediaImg path={p.image ?? ""} alt="" width={32} height={32} className="size-8 shrink-0 rounded border border-border" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-bold text-text">{pick(lang, p.name_ar, p.name_en)}</span>
              <span className="block truncate">{[pick(lang, p.label_ar, p.label_en), `${t("cart.qty")} ${p.cnt * line.qty}`].filter(Boolean).join(" · ")}</span>
            </span>
          </li>
        ))}
      </ul>
      {save > 0 ? <span className="num mt-2 inline-block rounded-md bg-featured px-2 py-0.5 text-2xs font-black text-ink">{t("bundles.save", { amount: shortMoney(save, lang) })}</span> : null}
    </li>
  );
}
