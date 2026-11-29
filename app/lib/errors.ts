import type { TFunction } from "i18next";

/** Only dictionary sentences leave the UI; unknown reasons use a safe fallback. */
export function errorText(reason: unknown, t: TFunction): string {
  const code = typeof reason === "string" && /^[a-z_]+$/.test(reason) ? reason : "failed";
  return t(`admin.err_${code}`, { defaultValue: t("admin.err_failed") });
}
