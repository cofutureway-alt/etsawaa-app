import { z } from "zod";
import { normalizeEgyptianPhone } from "~/lib/phone";
import { isSafePersonName, PERSON_NAME_INVALID } from "~/lib/person-name";

const namePart = (min: number, max: number, short?: string) =>
  z.string().trim().min(min, short).max(max).refine(isSafePersonName, PERSON_NAME_INVALID);

/**
 * Auth schemas (Zod) shared between UI forms and server actions —
 * double validation per AGENT.md §15.
 */

const email = z.string().trim().toLowerCase().email();

const phone = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const result = normalizeEgyptianPhone(value);
    if (!result.ok) {
      ctx.addIssue({ code: "custom", message: `phone:${result.reason}` });
      return z.NEVER;
    }
    return result.e164;
  });

export const passwordSchema = z
  .string()
  .min(8)
  .max(72) // bcrypt limit in Supabase Auth
  .regex(/[A-Za-z\u0600-\u06FF]/, "password:needs_letter")
  .regex(/\d/, "password:needs_digit");

export const registerSchema = z
  .object({
    firstName: namePart(2, 60),
    lastName: namePart(2, 60),
    email,
    phone: phone,
    password: passwordSchema,
    confirmPassword: z.string(),
    terms: z.boolean().refine((value) => value === true, { message: "terms:required" }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "password:mismatch",
  });

export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (value.includes("@")) {
        const parsed = email.safeParse(value);
        if (!parsed.success) {
          ctx.addIssue({ code: "custom", message: "email:invalid" });
          return z.NEVER;
        }
        return { kind: "email" as const, value: parsed.data };
      }
      const result = normalizeEgyptianPhone(value);
      if (!result.ok) {
        ctx.addIssue({ code: "custom", message: `phone:${result.reason}` });
        return z.NEVER;
      }
      return { kind: "phone" as const, value: result.e164 };
    }),
  password: z.string().min(1),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const forgotSchema = z.object({
  identifier: z
    .string()
    .trim()
    .refine(
      (value) => value.includes("@") || normalizeEgyptianPhone(value).ok,
      "identifier:invalid",
    ),
});

export const resetPasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "password:mismatch",
  });

export const otpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, "otp:six_digits");

/**
 * Complete-profile form (Google sign-ups, and anyone missing a phone):
 * name, a primary mobile and an optional alternate; the Terms box only when the person
 * has not accepted the current Terms yet.
 */
export function completeProfileSchema(needsTerms: boolean) {
  return z
    .object({
      fullName: namePart(2, 120, "name:short"),
      phone: phone,
      phoneAlternate: z.string().trim().length(0).transform(() => null).or(phone).optional(),
      terms: z.boolean(),
    })
    .refine((d) => !needsTerms || d.terms, { path: ["terms"], message: "terms:required" })
    .refine((d) => !d.phoneAlternate || d.phone !== d.phoneAlternate, { path: ["phoneAlternate"], message: "phone:equal" });
}

/**
 * 0..4 password strength score for the visible strength meter (US-02).
 * Pure — unit-tested in tests/auth-schemas.test.ts.
 */
export function passwordStrengthScore(password: string): 0 | 1 | 2 | 3 | 4 {
  if (password.length < 8) return 0;
  let score = 1;
  if (/[A-Za-z]/.test(password) && /\d/.test(password)) score += 1;
  if (password.length >= 12) score += 1;
  if (/[^A-Za-z0-9]/.test(password) && password.length >= 10) score += 1;
  return Math.min(score, 4) as 0 | 1 | 2 | 3 | 4;
}
