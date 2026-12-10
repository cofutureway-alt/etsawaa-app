import { useTranslation } from "react-i18next";

/**
 * Marks a field label: a red star for required fields, a muted "(اختياري)"
 * for optional ones. Use beside any custom label; Input and Select render it
 * themselves from `required` / `optional`.
 */
export function FieldMark({ required, optional }: { required?: boolean; optional?: boolean }) {
  const { t } = useTranslation();
  if (required) {
    return (
      <>
        <span aria-hidden="true" className="ms-0.5 text-danger">*</span>
        <span className="sr-only"> ({t("common.required")})</span>
      </>
    );
  }
  if (optional) {
    return <span className="ms-1.5 text-xs font-semibold text-text-faint">({t("common.optional")})</span>;
  }
  return null;
}
