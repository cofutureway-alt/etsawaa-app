export interface GovRow { id: number; name_ar: string; name_en: string }
export interface AreaRow { id: number; governorate_id: number; name_ar: string; name_en: string }
export interface CatRow { id: string; parent_id: string | null; name_ar: string; name_en: string }

/** The store details as posted by StoreFormFields (seller settings and admin store edit). */
export function readStoreForm(form: FormData) {
  const categoryIds = form.getAll("categoryIds").map(String).filter(Boolean);
  return {
    store_name_ar: String(form.get("store_name_ar") ?? "").trim(),
    store_name_en: String(form.get("store_name_en") ?? "").trim(),
    short_desc_ar: String(form.get("short_desc_ar") ?? "").trim(),
    short_desc_en: String(form.get("short_desc_en") ?? "").trim(),
    logo_path: String(form.get("logo_path") ?? "") || null,
    banner_path: String(form.get("banner_path") ?? "") || null,
    category_ids: categoryIds,
    first_name: String(form.get("first_name") ?? "").trim(),
    last_name: String(form.get("last_name") ?? "").trim(),
    phone: String(form.get("phone") ?? "").trim() || null,
    governorate_id: form.get("governorate_id") ? Number(form.get("governorate_id")) : null,
    area_id: form.get("area_id") ? Number(form.get("area_id")) : null,
    address1: String(form.get("address1") ?? "").trim(),
    address2: String(form.get("address2") ?? "").trim(),
    postal_code: String(form.get("postal_code") ?? "").trim(),
    socials: {
      facebook: String(form.get("social_facebook") ?? "").trim(),
      instagram: String(form.get("social_instagram") ?? "").trim(),
      x: String(form.get("social_x") ?? "").trim(),
      tiktok: String(form.get("social_tiktok") ?? "").trim(),
      whatsapp: String(form.get("social_whatsapp") ?? "").trim(),
    },
  };
}

/** What a typed store link becomes: small letters, digits, Arabic letters and single dashes. */
export function storeSlug(input: string): string {
  return input.trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, "-").replace(/^-+|-+$/g, "");
}
