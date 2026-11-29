import type { SupabaseClient } from "@supabase/supabase-js";
import { clientKey, rateLimit } from "../../lib/rate-limit.server";

/** Called only after register-schema validation, inside the signup action. */
export async function checkSignupPhone(request: Request, phone: string, admin: SupabaseClient | null,
  limit = rateLimit, ip = clientKey): Promise<"taken" | "available" | "rate_limited" | "unavailable"> {
  if (!limit(`signup-phone:${ip(request) ?? "untrusted"}`, 10, 10 * 60_000)
    || !limit(`signup-phone-number:${phone}`, 5, 10 * 60_000)) return "rate_limited";
  if (!admin) return "unavailable";
  const result = await admin.rpc("fn_signup_phone_taken", { p_phone: phone });
  if (result.error) return "unavailable";
  return result.data === true ? "taken" : "available";
}
