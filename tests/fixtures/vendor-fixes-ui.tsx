/** Offline QA fixture: no Supabase connection, real UI and client image preparation. */
import { createRoot } from "react-dom/client";
import { createBrowserRouter, RouterProvider } from "react-router";
import { I18nextProvider } from "react-i18next";
import { ar } from "../../app/lib/i18n/ar";
import { en } from "../../app/lib/i18n/en";
import { createI18n, registerLocale } from "../../app/lib/i18n/config";
import { ToastProvider } from "../../app/components/ui/Toast";
import { VendorCommissionEditor } from "../../app/components/admin/VendorCommissionEditor";
import { Step3Verification } from "../../app/features/vendor/onboarding/steps/step3-verification";
import { StoreAccessNotice, StoreUnavailable } from "../../app/features/storefront/StoreAccessNotice";
import { parseVendorConfig } from "../../app/features/vendor/config";
import { prepareVendorDocument } from "../../app/features/vendor/document-upload.client";
import type { CommissionData } from "../../app/features/admin/commission.shared";

registerLocale("ar", ar); registerLocale("en", en);
const lang = new URL(location.href).searchParams.get("lang") === "en" ? "en" : "ar";
document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
document.documentElement.lang = lang;
Object.assign(window, { prepareVendorDocument });
const data: CommissionData = {
  vendorId: "offline", mode: "inherit", fixed: null, reduction: 3, available: true,
  groups: [{ root: { id: "root", parent_id: null, depth: 1, name_ar: "الأزياء", name_en: "Fashion" }, rows: [
    { id: "sub", parent_id: "root", depth: 2, name_ar: "ملابس النساء", name_en: "Women's clothing", category_rate: 12, override: null, effective: 9 },
    { id: "child", parent_id: "sub", depth: 3, name_ar: "الفساتين والملابس الرسمية", name_en: "Dresses and formal wear", category_rate: 10, override: 4, effective: 4 },
  ] }],
};
function Preview() {
  const screen = new URL(location.href).searchParams.get("screen") ?? "commission";
  return <I18nextProvider i18n={createI18n(lang)}><ToastProvider><main className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4">
    {screen === "commission" ? <VendorCommissionEditor data={data} canEdit /> : screen === "documents" ? <Step3Verification vendorId="offline" config={parseVendorConfig(null)} documents={[]} graceLabel={lang === "ar" ? "7 أيام" : "7 days"} deadline={lang === "ar" ? "5 ديسمبر 2026" : "5 December 2026"} onSkip={() => {}} onDocumentUploaded={() => {}} />
      : screen === "unavailable" ? <StoreUnavailable lang={lang} /> : <><StoreAccessNotice status="draft" /><StoreUnavailable lang={lang} /></>}
  </main></ToastProvider></I18nextProvider>;
}
const router = createBrowserRouter([{ path: "*", element: <Preview />, action: async ({ request }) => {
  const form = await request.formData();
  await new Promise((resolve) => setTimeout(resolve, 200));
  if (form.get("scope") === "mode") { data.mode = String(form.get("mode")) as CommissionData["mode"]; data.fixed = Number(form.get("fixed_percent")); }
  return { ok: true };
} }]);
createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
