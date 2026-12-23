import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MediaImg } from "~/components/catalog/MediaImg";
import { LayersIcon } from "~/components/ui/icons";
import { STATE_TONE, bundleTiles, pick, type Bundle, type BundleState } from "~/features/bundles/api";

/** Status chip shared by the merchant and admin screens. */
export function BundleChip({ state }: { state: BundleState }) {
  const { t } = useTranslation();
  return <span className={`inline-flex min-h-7 items-center whitespace-nowrap rounded-full px-2.5 text-xs font-extrabold ${STATE_TONE[state]}`}>{t(`vbundles.state.${state}`)}</span>;
}

/** The product pictures side by side in one framed strip. */
export function BundleThumbs({ bundle, tile = "h-[52px] w-[44px]" }: { bundle: Pick<Bundle, "image_path" | "items" | "pieces">; tile?: string }) {
  const all = bundleTiles(bundle);
  const images = all.images.slice(0, 3);
  const more = all.more + all.images.length - images.length;
  return (
    <span className="flex w-fit shrink-0 gap-px overflow-hidden rounded-md border border-ink bg-[#ecdcdc]">
      {images.map((path, i) => (
        <span key={i} className={`relative block overflow-hidden bg-white ${images.length === 1 ? "h-[52px] w-[88px]" : tile}`}>
          <MediaImg path={path} alt="" width={88} height={104} className="absolute inset-0 size-full !bg-white" />
          {more > 0 && i === images.length - 1 ? <span className="num absolute inset-0 flex items-center justify-center bg-ink/70 text-xs font-black text-white">+{more}</span> : null}
        </span>
      ))}
    </span>
  );
}

/** Underlined tabs with counts; pills on phones. */
export function BundleTabs<K extends string>({ tabs, current, onPick, label }: { tabs: Array<{ key: K; label: string; n: number }>; current: K; onPick: (key: K) => void; label: string }) {
  return (
    <nav aria-label={label} className="-mx-3 overflow-x-auto px-3 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden">
      <ul className="flex w-max gap-2 sm:w-full sm:min-w-max sm:gap-1 sm:border-b sm:border-border">
        {tabs.map((tab) => {
          const on = tab.key === current;
          return (
            <li key={tab.key}>
              <button type="button" aria-current={on ? "page" : undefined} onClick={() => onPick(tab.key)}
                className={`flex h-10 cursor-pointer items-center gap-2 whitespace-nowrap rounded-full border px-3.5 text-sm font-extrabold transition-colors duration-150 sm:-mb-px sm:h-11 sm:rounded-none sm:border-x-0 sm:border-t-0 sm:border-b-2 sm:bg-transparent ${
                  on ? "border-action bg-action text-on-action sm:text-text" : "border-border-strong bg-surface text-text-muted hover:text-text sm:border-transparent"}`}>
                {tab.label}
                <span className={`num rounded-full text-xs font-extrabold sm:min-w-[22px] sm:px-1.5 sm:py-0.5 sm:text-center ${on ? "sm:bg-action sm:text-on-action" : "sm:bg-[#eef0f3] sm:text-text-muted"}`}>{tab.n}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function PanelCard({ title, hint, action, children, className = "" }: { title?: ReactNode; hint?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-lg border border-border bg-surface p-4 shadow-1 sm:p-[18px] ${className}`}>
      {title ? (
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-lg font-black text-text">{title}</h2>
            {hint ? <p className="mt-0.5 text-xs text-text-muted">{hint}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </section>
  );
}

export const panelField = "min-h-11 w-full min-w-0 rounded-md border border-border-strong bg-surface px-3 text-sm text-text outline-none transition-colors duration-150 placeholder:text-text-faint focus:border-action";

/** "Part of bundle: …" under an order line. */
export function InBundle({ item, lang }: { item: { bundle_name_ar?: string | null; bundle_name_en?: string | null }; lang: string }) {
  const { t } = useTranslation();
  const name = pick(lang, item.bundle_name_ar, item.bundle_name_en);
  return name ? <span className="mt-0.5 flex items-center gap-1 text-2xs font-bold text-ink"><LayersIcon className="size-3.5 shrink-0" />{t("bundles.inOrder", { name })}</span> : null;
}
