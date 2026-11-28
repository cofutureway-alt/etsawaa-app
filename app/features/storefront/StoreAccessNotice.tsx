import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { EmptyState } from "~/components/ui/EmptyState";
import type { StoreCard } from "./api";

export function StoreUnavailable({ lang }: { lang: string }) {
  const { t } = useTranslation();
  return <EmptyState title={t("storeAccess.title")} body={t("storeAccess.body")} action={<Link to={`/${lang}`} className="inline-block rounded-md bg-action px-4 py-2 text-sm font-bold text-on-action">{t("storeAccess.home")}</Link>} />;
}

export function StoreAccessNotice({ status }: { status: StoreCard["status"] }) {
  const { t } = useTranslation();
  return <div role="status" className="rounded-lg border border-warning bg-warning-soft p-4 text-sm text-text">
    <p className="font-extrabold">{t("storeAccess.status", { status: t(`vendorStates.status.${status}`) })}</p>
    <p className="mt-1">{t(`storeAccess.next.${status}`)}</p>
  </div>;
}
