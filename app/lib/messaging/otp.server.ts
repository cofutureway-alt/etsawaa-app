import { createHash, randomInt, randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { codeDelivery, loadRouting, sendCodeText, type CodeChannel } from "./dispatch.server";
import { rasvioSecrets } from "./rasvio.server";

/**
 * One-time phone codes (sign-up verification, checkout, password reset).
 * Only a hash is stored. Limits protect our message balance:
 *   - per (number, user): 60s cooldown, 3 codes per 10 minutes, 10 per day; per number ceiling 9 per 10 minutes, 30 per day
 *   - 5 wrong tries per code, 10 minutes validity
 * (IP limits are applied by the calling route.)
 */

export type CodePurpose = "verify" | "checkout" | "reset";
const EVENT: Record<CodePurpose, "otp.verify" | "otp.checkout" | "otp.reset"> = { verify: "otp.verify", checkout: "otp.checkout", reset: "otp.reset" };
export const RESEND_SECONDS = 60;

function hashCode(id: string, code: string): string {
  return createHash("sha256").update(`${id}:${code}`).digest("hex");
}

export type SendCodeResult =
  | { ok: true; channel: CodeChannel; resendIn: number }
  | { ok: false; reason: "too_soon" | "too_many" | "send_failed" | "no_channel"; resendIn?: number };

export async function sendPhoneCode(admin: SupabaseClient, input: {
  phone: string; purpose: CodePurpose; userId?: string | null; locale: "ar" | "en"; ip?: string | null; channel?: CodeChannel;
}): Promise<SendCodeResult> {
  const eventKey = EVENT[input.purpose];
  // An unavailable explicit channel should not invalidate an outstanding code.
  const routing = input.channel ? await loadRouting(admin) : null;
  if (routing && !codeDelivery(routing, eventKey, input.channel).channels.length) {
    return { ok: false, reason: "no_channel" };
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const id = randomUUID();
  const { data: issued, error } = await admin.rpc("fn_issue_phone_code", {
    p_id: id, p_phone: input.phone, p_purpose: input.purpose, p_user: input.userId ?? null,
    p_hash: hashCode(id, code), p_ip: input.ip ?? null,
  });
  if (error || !issued) return { ok: false, reason: "send_failed" };
  if (!issued.ok) return issued as SendCodeResult;
  const row = { id };

  const sent = await sendCodeText(admin, routing ?? await loadRouting(admin), { eventKey, phone: input.phone, code, locale: input.locale, userId: input.userId, channel: input.channel });
  if (!sent.ok || !sent.channel) {
    await admin.from("phone_codes").update({ consumed_at: new Date().toISOString() }).eq("id", row.id);
    return { ok: false, reason: sent.reason === "no_channel" ? "no_channel" : "send_failed", resendIn: RESEND_SECONDS };
  }
  await admin.from("phone_codes").update({ channel: sent.channel }).eq("id", row.id);
  return { ok: true, channel: sent.channel, resendIn: RESEND_SECONDS };
}

export type CheckCodeResult = { ok: true; userId: string | null } | { ok: false; reason: "wrong" | "expired" | "too_many_tries" };

/** Checks the newest open code for this number and purpose; a right code is used up. */
export async function checkPhoneCode(admin: SupabaseClient, input: { phone: string; purpose: CodePurpose; code: string; userId?: string | null }): Promise<CheckCodeResult> {
  const { data, error } = await admin.rpc("fn_check_phone_code", {
    p_phone: input.phone, p_purpose: input.purpose, p_code: input.code.trim(), p_user: input.userId ?? null,
  });
  if (error || !data) return { ok: false, reason: "expired" };
  return data as CheckCodeResult;
}

/** Records that this user owns this number (and stamps the profile when it is theirs). */
export async function markPhoneVerified(admin: SupabaseClient, userId: string, phone: string): Promise<void> {
  await admin.from("user_verified_phones").upsert({ user_id: userId, phone, verified_at: new Date().toISOString() }, { onConflict: "user_id,phone" });
  await admin.from("profiles").update({ phone_verified_at: new Date().toISOString() }).eq("id", userId).eq("phone", phone);
}

/** True when this user has already proven this number. */
export async function isPhoneVerified(admin: SupabaseClient, userId: string, phone: string): Promise<boolean> {
  const { data } = await admin.from("user_verified_phones").select("phone").eq("user_id", userId).eq("phone", phone).maybeSingle();
  return Boolean(data);
}

/**
 * Codes can only be asked for when Rasvio is connected and the code event has
 * a usable channel. Checkout only requests proof when delivery is configured.
 */
export async function codesAvailable(admin: SupabaseClient, purpose: CodePurpose): Promise<boolean> {
  const { apiKey, apiBase } = await rasvioSecrets();
  if (!apiKey || !apiBase) return false;
  const routing = await loadRouting(admin);
  return codeDelivery(routing, EVENT[purpose]).channels.length > 0;
}
