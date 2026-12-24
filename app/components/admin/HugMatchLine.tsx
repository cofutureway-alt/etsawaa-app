import { useTranslation } from "react-i18next";
import { LinkIcon } from "~/components/ui/icons";

export interface HugMatchView { employee: string | null; merchant: string | null; status: string | null; hidden: boolean; others: string[] }

const STATUSES = ["lead", "awaiting_response", "initial_approval", "onboarded", "rejected"];

/**
 * Where this store stands in Hug: under which employee, its status there, or not found.
 * `approved` = the store's registration was accepted here; staff may mark a merchant as joined only after that.
 */
export function HugMatchLine({ hug, approved, full = false }: { hug: HugMatchView | null | undefined; approved: boolean; full?: boolean }) {
  const { t } = useTranslation();
  if (!hug) return null;
  if (!hug.employee) return <p className="text-xs text-text-muted">{t("hugMatch.missing")}</p>;
  const early = hug.status === "onboarded" && !approved;
  return (
    <div className="flex min-w-0 flex-col items-start gap-0.5 text-xs">
      <p className={`flex max-w-full items-start gap-1.5 rounded-lg px-2 py-1 ${hug.hidden && hug.status !== "onboarded" ? "bg-warning-soft/60 text-warning-strong" : "bg-info-soft text-info"}`}
        title={hug.merchant ? t("hugMatch.merchant", { name: hug.merchant }) : undefined}>
        <LinkIcon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0">{t("hugMatch.under")} <strong><bdi>{hug.employee}</bdi></strong>
          {hug.status && STATUSES.includes(hug.status) ? <strong> · {t(`hugMatch.status.${hug.status}`)}</strong> : null}
          {hug.hidden && hug.status !== "onboarded" ? <> · {t("hugMatch.hidden")}</> : null}
        </span>
      </p>
      {early ? <p className="font-bold text-danger">{t("hugMatch.early")}</p> : null}
      {full && hug.merchant ? <p className="text-text-muted">{t("hugMatch.merchantLabel")} <bdi>{hug.merchant}</bdi></p> : null}
      {full && hug.others.length ? <p className="text-text-muted">{t("hugMatch.others")} <bdi>{hug.others.join("، ")}</bdi></p> : null}
    </div>
  );
}
