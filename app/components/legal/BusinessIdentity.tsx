import { useTranslation } from "react-i18next";

/**
 * The marketplace's official registration numbers (one source for the contact,
 * legal and policy pages). Taken from the Egyptian Tax Authority card and the
 * Giza Chamber of Commerce trading licence certificate. The commercial
 * register number itself is not issued yet; the licence certificate number
 * stands in until it is.
 */
export const BUSINESS_IDS = {
  taxRegistration: "415-900-638",
  tradeLicence: "416596",
} as const;

export function BusinessIdentity({ className = "" }: { className?: string }) {
  const { t } = useTranslation();
  return (
    <section
      aria-label={t("businessIds.title")}
      className={`rounded-lg border border-border bg-surface-tint/50 p-4 text-sm ${className}`}
    >
      <p className="mb-2 text-xs font-extrabold text-text-muted">{t("businessIds.title")}</p>
      <dl className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <dt className="text-text-muted">{t("businessIds.tax")}</dt>
          <dd className="num font-extrabold text-text" dir="ltr">{BUSINESS_IDS.taxRegistration}</dd>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-2">
          <dt className="text-text-muted">{t("businessIds.licence")}</dt>
          <dd className="num font-extrabold text-text" dir="ltr">{BUSINESS_IDS.tradeLicence}</dd>
        </div>
      </dl>
    </section>
  );
}
