import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, Card, CardBody, Input, Select } from "~/components/ui";
import { FieldMark } from "~/components/ui/FieldMark";
import { MediaImage, MediaPickerDialog } from "~/features/media/components/media-ui";
import type { MediaSettings } from "~/lib/media.shared";
import type { AreaRow, CatRow, GovRow } from "../store-form";
import { StoreImageSize } from "./StoreImageSize";

export interface StoreFormVendor {
  store_name_ar: string; store_name_en: string; short_desc_ar: string; short_desc_en: string;
  logo_path: string | null; banner_path: string | null; category_ids: string[] | null;
  first_name: string; last_name: string; phone: string | null;
  governorate_id: number | null; area_id: number | null;
  address1: string; address2: string; postal_code: string;
  socials: Record<string, string | undefined> | null;
}

/**
 * Every store detail as form fields, read back by readStoreForm. Used by the
 * seller's store settings (one section at a time) and by the admin store edit
 * page (both sections, plus the store link as frontExtra).
 */
export function StoreFormFields({ vendor, categories, governorates, areas: allAreas, media, uid, supabaseUrl, lang, section, frontExtra, onPreview }: {
  vendor: StoreFormVendor; categories: CatRow[]; governorates: GovRow[]; areas: AreaRow[];
  media: MediaSettings; uid: string; supabaseUrl: string; lang: string;
  section?: "front" | "contact"; frontExtra?: ReactNode;
  onPreview?: (patch: { name?: string; desc?: string; logo?: string; banner?: string }) => void;
}) {
  const { t } = useTranslation();
  const isAr = lang === "ar";
  const [logoPicker, setLogoPicker] = useState(false);
  const [bannerPicker, setBannerPicker] = useState(false);
  const [logoPath, setLogoPath] = useState(vendor.logo_path ?? "");
  const [bannerPath, setBannerPath] = useState(vendor.banner_path ?? "");
  const [govId, setGovId] = useState(vendor.governorate_id ? String(vendor.governorate_id) : "");
  const [areaId, setAreaId] = useState(vendor.area_id ? String(vendor.area_id) : "");
  const [selectedCats, setSelectedCats] = useState<string[]>(vendor.category_ids ?? []);
  const areas = allAreas.filter((a) => a.governorate_id === Number(govId));
  const roots = categories.filter((c) => c.parent_id === null);

  return (
    <>
        <Card className={section && section !== "front" ? "hidden" : ""}>
          <CardBody className="flex flex-col gap-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="store_name_ar" name="store_name_ar" label={t("vendorOnboarding.step1.nameAr")} defaultValue={vendor.store_name_ar} required
                onInput={(e) => { if (isAr) onPreview?.({ name: e.currentTarget.value }); }} />
              <Input id="store_name_en" name="store_name_en" label={t("vendorOnboarding.step1.nameEn")} defaultValue={vendor.store_name_en} dir="ltr" required
                onInput={(e) => { if (!isAr) onPreview?.({ name: e.currentTarget.value }); }} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="short_desc_ar" name="short_desc_ar" label={t("vendorOnboarding.step1.shortDescAr")} defaultValue={vendor.short_desc_ar} optional
                onInput={(e) => { if (isAr) onPreview?.({ desc: e.currentTarget.value }); }} />
              <Input id="short_desc_en" name="short_desc_en" label={t("vendorOnboarding.step1.shortDescEn")} defaultValue={vendor.short_desc_en} dir="ltr" optional
                onInput={(e) => { if (!isAr) onPreview?.({ desc: e.currentTarget.value }); }} />
            </div>
            {frontExtra}

            <div className="flex flex-col gap-2">
              <p className="text-sm font-bold text-text">{t("vendorOnboarding.step1.categories")}<FieldMark required /></p>
              <div className="grid max-h-56 gap-1 overflow-y-auto rounded-md border border-border bg-surface p-3 sm:grid-cols-2">
                {roots.map((root) => {
                  const subs = categories.filter((c) => c.parent_id === root.id);
                  return (
                    <details key={root.id} className="rounded-md bg-surface-tint p-2">
                      <summary className="cursor-pointer list-none text-sm font-bold text-text">
                        {isAr ? root.name_ar : root.name_en}
                      </summary>
                      <div className="mt-1.5 flex flex-col gap-1 ps-4">
                        {[root, ...subs].map((cat) => (
                          <label key={cat.id} className="flex items-center gap-2 text-sm text-text">
                            <input
                              type="checkbox"
                              name="categoryIds"
                              value={cat.id}
                              className="size-4 accent-[var(--color-action)]"
                              checked={selectedCats.includes(cat.id)}
                              onChange={(e) =>
                                setSelectedCats((current) =>
                                  e.target.checked
                                    ? [...current, cat.id]
                                    : current.filter((id) => id !== cat.id),
                                )
                              }
                            />
                            {isAr ? cat.name_ar : cat.name_en}
                          </label>
                        ))}
                      </div>
                    </details>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-bold text-text">{t("vendorOnboarding.step1.logo")}<FieldMark optional /></span>
                <input type="hidden" name="logo_path" value={logoPath} />
                <div className="flex items-center gap-3">
                  <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-surface-tint">
                    {logoPath ? (
                      <MediaImage path={logoPath} alt="" width={64} height={64} supabaseUrl={supabaseUrl} className="size-full object-cover" />
                    ) : (
                      <span className="text-2xs text-text-faint">—</span>
                    )}
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => setLogoPicker(true)}>
                    {t("media.picker.choose")}
                  </Button>
                </div>
                <MediaPickerDialog
                  open={logoPicker}
                  onClose={() => setLogoPicker(false)}
                  title={t("vendorOnboarding.step1.logo")}
                  settings={media}
                  uid={uid}
                  supabaseUrl={supabaseUrl}
                  mode="single"
                  kinds={["image"]}
                  onConfirm={(files) => {
                    if (files[0]) { setLogoPath(files[0].path); onPreview?.({ logo: files[0].path }); }
                  }}
                />
                <StoreImageSize kind="logo" path={logoPath} />
              </div>
              <div className="flex flex-col gap-1.5">
                <span className="text-sm font-bold text-text">{t("vendorOnboarding.step1.banner")}<FieldMark optional /></span>
                <input type="hidden" name="banner_path" value={bannerPath} />
                <div className="flex items-center gap-3">
                  <div className="flex aspect-[4/1] w-48 shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-surface-tint">
                    {bannerPath ? (
                      <MediaImage path={bannerPath} alt="" width={192} height={48} supabaseUrl={supabaseUrl} className="size-full object-cover" />
                    ) : (
                      <span className="text-2xs text-text-faint">—</span>
                    )}
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => setBannerPicker(true)}>
                    {t("media.picker.choose")}
                  </Button>
                </div>
                <MediaPickerDialog
                  open={bannerPicker}
                  onClose={() => setBannerPicker(false)}
                  title={t("vendorOnboarding.step1.banner")}
                  settings={media}
                  uid={uid}
                  supabaseUrl={supabaseUrl}
                  mode="single"
                  kinds={["image"]}
                  onConfirm={(files) => {
                    if (files[0]) { setBannerPath(files[0].path); onPreview?.({ banner: files[0].path }); }
                  }}
                />
                <StoreImageSize kind="cover" path={bannerPath} />
              </div>
            </div>
          </CardBody>
        </Card>

        <Card className={section && section !== "contact" ? "hidden" : ""}>
          <CardBody className="flex flex-col gap-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="first_name" name="first_name" label={<>{t("vendorOnboarding.step2.firstName")}<FieldMark required /></>} defaultValue={vendor.first_name} />
              <Input id="last_name" name="last_name" label={<>{t("vendorOnboarding.step2.lastName")}<FieldMark required /></>} defaultValue={vendor.last_name} />
            </div>
            <Input id="phone" name="phone" label={<>{t("vendorOnboarding.step2.phone")}<FieldMark required /></>} defaultValue={vendor.phone ?? ""} dir="ltr" inputClassName="text-start" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select
                id="governorate_id"
                name="governorate_id"
                label={<>{t("vendorOnboarding.step2.governorate")}<FieldMark required /></>}
                value={govId}
                onChange={(e) => {
                  setGovId(e.target.value);
                  setAreaId(""); // US-03 edge: an area from the old governorate is invalid
                }}
                options={[
                  { value: "", label: t("common.choose") },
                  ...governorates.map((g) => ({ value: String(g.id), label: isAr ? g.name_ar : g.name_en })),
                ]}
              />
              <Select
                id="area_id"
                name="area_id"
                label={<>{t("vendorOnboarding.step2.area")}<FieldMark required /></>}
                value={areaId}
                disabled={!govId}
                options={[
                  { value: "", label: t("common.choose") },
                  ...areas.map((a) => ({ value: String(a.id), label: isAr ? a.name_ar : a.name_en })),
                ]}
                onChange={(e) => setAreaId(e.target.value)}
              />
            </div>
            <Input id="address1" name="address1" label={<>{t("vendorOnboarding.step2.address1")}<FieldMark required /></>} defaultValue={vendor.address1} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input id="address2" name="address2" label={t("vendorOnboarding.step2.address2")} defaultValue={vendor.address2} optional />
              <Input id="postal_code" name="postal_code" label={t("vendorOnboarding.step2.postal")} defaultValue={vendor.postal_code} optional />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              {(["facebook", "instagram", "x", "tiktok", "whatsapp"] as const).map((platform) => (
                <Input
                  key={platform}
                  id={`social_${platform}`}
                  name={`social_${platform}`}
                  label={t(`vendorOnboarding.socials.${platform}`)}
                  defaultValue={vendor.socials?.[platform] ?? ""}
                  dir="ltr"
                  optional
                />
              ))}
            </div>
          </CardBody>
        </Card>
    </>
  );
}
