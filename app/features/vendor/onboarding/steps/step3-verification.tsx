import { useTranslation } from "react-i18next";
import { EmptyState, ShieldIcon } from "~/components/ui";
import type { VendorConfig } from "~/features/vendor/config";
import { DocumentsPanel } from "~/features/vendor/components/DocumentsPanel";
import type { VendorDocumentRow } from "~/features/vendor/api";

/**
 * step3-verification.tsx — wizard step 3 "ID card": the front and the back of
 * the owner's national ID, both required (owner request 2026-11-30). The
 * commercial register and tax card come next, in the optional step 4.
 * Gated on the vendor row already existing (created by the first autosave).
 */

export function Step3Verification({
  vendorId,
  config,
  documents,
  onDocumentUploaded,
}: {
  vendorId: string;
  config: VendorConfig;
  documents: VendorDocumentRow[];
  onDocumentUploaded: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div id="national_id" tabIndex={-1} className="flex flex-col gap-4">
      <div className="flex items-start gap-2 rounded-md border border-info/30 bg-info-soft p-3.5">
        <ShieldIcon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-info" />
        <div className="text-sm leading-relaxed text-text">
          <p className="font-extrabold">{t("vendorOnboarding.step3.idRequiredTitle")}</p>
          <p className="mt-1 text-text-muted">{t("vendorOnboarding.step3.idRequiredBody")}</p>
        </div>
      </div>
      {vendorId ? (
        <DocumentsPanel config={config} documents={documents} onChanged={onDocumentUploaded} types={["national_id"]} />
      ) : (
        <EmptyState title={t("vendorOnboarding.docs.needStore")} body={t("vendorOnboarding.docs.needStoreBody")} />
      )}
    </div>
  );
}
