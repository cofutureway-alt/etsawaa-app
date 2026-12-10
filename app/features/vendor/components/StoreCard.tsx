import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { MediaImg } from "~/components/catalog/MediaImg";
import { StoreIcon } from "~/components/ui/icons";

/** Sidebar store card under the logo: the store's own logo and name. */
export function StoreCard({ lang, store }: { lang: string; store: { name_ar: string; name_en: string; logo_path: string | null } }) {
  const { t } = useTranslation();
  const name = (lang === "en" ? store.name_en : store.name_ar) || store.name_ar;
  return (
    <Link
      to={`/${lang}/vendor`}
      className="flex min-h-[52px] items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2 text-white transition-colors duration-150 hover:bg-white/10"
    >
      {store.logo_path ? (
        <MediaImg path={store.logo_path} alt="" width={36} height={36} className="size-9 shrink-0 rounded-lg bg-white" />
      ) : (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-white/10"><StoreIcon aria-hidden="true" className="size-4" /></span>
      )}
      <span className="flex min-w-0 flex-col leading-snug">
        <b className="truncate text-[13px] font-extrabold">{name}</b>
        <span className="text-2xs font-bold text-side-muted">{t("vendor.title")}</span>
      </span>
    </Link>
  );
}
