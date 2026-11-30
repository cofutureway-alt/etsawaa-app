import { useTranslation } from "react-i18next";
import { EmptyState, FileIcon } from "~/components/ui";
import type { VendorConfig } from "~/features/vendor/config";
import { DocumentsPanel } from "~/features/vendor/components/DocumentsPanel";
import type { VendorDocumentRow } from "~/features/vendor/api";

/**
 * step4-documents.tsx — wizard step 4 "business documents": the commercial
 * register and the tax card. Optional now (the seller can press Next); they
 * are due by the end of the grace period and can be added later from the
 * verification page.
 */

export function Step4Documents({
  vendorId,
  config,
  documents,
  graceLabel,
  deadline,
  onDocumentUploaded,
}: {
  vendorId: string;
  config: VendorConfig;
  documents: VendorDocumentRow[];
  graceLabel: string;
  deadline: string;
  onDocumentUploaded: () => void;
}) {
  const { t } = useTranslation();
  return (
    <>
      <div className="flex items-start gap-2 rounded-md border border-border bg-surface-tint p-3.5">
        <FileIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-text-muted" />
        <div className="text-sm leading-relaxed text-text">
          <p className="font-extrabold">{t("vendorOnboarding.step4docs.title")}</p>
          <p className="mt-1 text-text-muted">{t("vendorOnboarding.step4docs.body", { grace: graceLabel })}</p>
        </div>
      </div>
      {vendorId ? (
        <DocumentsPanel config={config} documents={documents} onChanged={onDocumentUploaded}
          deadline={deadline} types={["commercial_register", "tax_card"]} />
      ) : (
        <EmptyState title={t("vendorOnboarding.docs.needStore")} body={t("vendorOnboarding.docs.needStoreBody")} />
      )}
    </>
  );
}
