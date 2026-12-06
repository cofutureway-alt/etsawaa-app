import { z } from "zod";
import { normalizeEgyptianPhone } from "~/lib/phone";

const text = (max: number) => z.string("invalid_text").trim().max(max, "max_chars");
const requiredText = (min: number, max: number) => text(max).min(min, min === 2 ? "min_chars_two" : "min_chars");
export const SOCIAL_PLATFORMS = ["facebook", "instagram", "x", "tiktok", "whatsapp"] as const;

export const onboardingStoreSchema = z.object({
  store_name_ar: requiredText(2, 120),
  store_name_en: requiredText(2, 120),
  short_desc_ar: text(280),
  short_desc_en: text(280),
  slug: text(80).regex(/^[a-zA-Z0-9\u0600-\u06FF-]*$/, "slug_charset").optional().default(""),
  logo_path: z.string("invalid_text").trim().optional().default(""),
  banner_path: z.string("invalid_text").trim().optional().default(""),
  category_ids: z.array(z.string("category_invalid")
    .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i, "category_invalid"), "category_invalid").min(1, "category_required"),
}, "invalid_form");
export type OnboardingStoreInput = z.infer<typeof onboardingStoreSchema>;

export const onboardingDetailsSchema = z.object({
  first_name: requiredText(2, 60),
  last_name: requiredText(2, 60),
  phone: z.string("phone_invalid").trim().transform((value, ctx) => {
    if (!value) return "";
    const result = normalizeEgyptianPhone(value);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", message: "phone_invalid" });
      return z.NEVER;
    }
    return result.e164;
  }),
  governorate_id: z.number("governorate_required").int("governorate_required").positive("governorate_required"),
  area_id: z.number("area_required").int("area_required").positive("area_required"),
  address1: requiredText(3, 200),
  address2: text(200),
  postal_code: text(20),
  socials: z.object({
    facebook: text(200),
    instagram: text(200),
    x: text(200),
    tiktok: text(200),
    whatsapp: text(200),
  }, "invalid_form").optional().default({ facebook: "", instagram: "", x: "", tiktok: "", whatsapp: "" }),
}, "invalid_form");
export type OnboardingDetailsInput = z.infer<typeof onboardingDetailsSchema>;

const termsSignature = requiredText(4, 120);

export const onboardingTermsSchema = z.object({
  terms_accepted: z.literal(true, "terms_required"),
  terms_signature: termsSignature,
}, "invalid_form");
export type OnboardingTermsInput = z.infer<typeof onboardingTermsSchema>;

export const onboardingSubmitSchema = onboardingStoreSchema.extend({
  ...onboardingDetailsSchema.shape,
  terms_version: z.string("terms_version_required").min(1, "terms_version_required"),
  terms_signature: termsSignature,
});
export type OnboardingSubmitInput = z.infer<typeof onboardingSubmitSchema>;

export const onboardingAutosaveSchema = z.object({
  step: z.number("step_invalid").int("step_invalid").min(1, "step_invalid").max(6, "step_invalid"),
  data: z.record(z.string("invalid_text"), z.unknown(), "invalid_form"),
}, "invalid_form");
export type OnboardingAutosaveInput = z.infer<typeof onboardingAutosaveSchema>;
