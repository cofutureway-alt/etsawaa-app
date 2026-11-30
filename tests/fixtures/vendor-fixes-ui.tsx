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
import { Step4Documents } from "../../app/features/vendor/onboarding/steps/step4-documents";
import type { VendorDocumentRow } from "../../app/features/vendor/api";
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
  vendorId: "offline", reduction: new URL(location.href).searchParams.has("noReduction") ? 0 : 3,
  available: !new URL(location.href).searchParams.has("unavailable"),
  groups: [{ root: { id: "root", parent_id: null, depth: 1, name_ar: "الأزياء", name_en: "Fashion" }, rows: [
    { id: "sub", parent_id: "root", depth: 2, name_ar: "ملابس النساء", name_en: "Women's clothing", category_rate: 12, override: null, effective: 9 },
    { id: "child", parent_id: "sub", depth: 3, name_ar: "الفساتين والملابس الرسمية", name_en: "Dresses and formal wear", category_rate: 10, override: 4, effective: 4 },
  ] }, { root: { id: "home", parent_id: null, depth: 1, name_ar: "المنزل", name_en: "Home" }, rows: [
    { id: "furniture", parent_id: "home", depth: 2, name_ar: "الأثاث", name_en: "Furniture", category_rate: 8, override: null, effective: 5 },
  ] }],
};
/** ?docs=front shows the ID front uploaded (pending) and the back missing */
function sampleDocs(): VendorDocumentRow[] {
  if (new URL(location.href).searchParams.get("docs") !== "front") return [];
  return [{ id: "d1", vendor_id: "offline", type: "national_id", path: "sample/front.webp", original_name: "front.jpg", mime: "image/webp",
    size_bytes: 120000, status: "pending", review_note: null, reject_reason: null, created_at: "2026-11-30T09:00:00Z", reviewed_at: null, position: 1 }];
}
function Preview() {
  const screen = new URL(location.href).searchParams.get("screen") ?? "commission";
  return <I18nextProvider i18n={createI18n(lang)}><ToastProvider><main className="mx-auto flex w-full max-w-6xl flex-col gap-5 p-4">
    {screen === "commission" ? <VendorCommissionEditor data={new URL(location.href).searchParams.has("empty") ? { ...data, groups: [] } : data} canEdit={!new URL(location.href).searchParams.has("readOnly")} /> : screen === "documents" ? <><Step3Verification vendorId="offline" config={parseVendorConfig(null)} documents={sampleDocs()} onDocumentUploaded={() => {}} /><Step4Documents vendorId="offline" config={parseVendorConfig(null)} documents={sampleDocs()} graceLabel={lang === "ar" ? "7 أيام" : "7 days"} deadline={lang === "ar" ? "5 ديسمبر 2026" : "5 December 2026"} onDocumentUploaded={() => {}} /></>
      : screen === "unavailable" ? <StoreUnavailable lang={lang} /> : <><StoreAccessNotice status="draft" /><StoreUnavailable lang={lang} /></>}
  </main></ToastProvider></I18nextProvider>;
}
const router = createBrowserRouter([{ path: "*", element: <Preview />, action: async ({ request }) => {
  const form = await request.formData();
  await new Promise((resolve) => setTimeout(resolve, 200));
  Object.assign(window, { commissionSubmission: Object.fromEntries(form.entries()) });
  if (new URL(request.url).searchParams.has("saveError")) return { ok: false, reason: "bad_category" };
  const patch = JSON.parse(String(form.get("overrides"))) as Array<{ category_id: string; percent: string }>;
  for (const item of patch) {
    const row = data.groups.flatMap((group) => group.rows).find((row) => row.id === item.category_id)!;
    row.override = item.percent.trim() ? Number(item.percent) : null;
  }
  for (const group of data.groups) for (const row of group.rows) {
    const parent = group.rows.find((parent) => parent.id === row.parent_id);
    row.effective = row.override ?? parent?.override ?? Math.max(0, (row.category_rate ?? 5) - data.reduction);
  }
  return { ok: true };
} }]);
createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);
