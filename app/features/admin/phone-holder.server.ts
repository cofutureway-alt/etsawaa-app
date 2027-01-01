import type { SupabaseClient } from "@supabase/supabase-js";

export type PhoneHolder = { id: string; name: string };

/**
 * The confirmed account that already uses this number as its main phone.
 * Accounts that never confirmed their email do not count: the sign-up trigger
 * releases their number to the new account. A failed check returns "free" —
 * the unique index on profiles.phone still has the last word.
 */
export async function findPhoneHolder(admin: SupabaseClient, phone: string): Promise<{ taken: boolean; holder: PhoneHolder | null }> {
  const check = await admin.rpc("fn_signup_phone_taken", { p_phone: phone });
  if (check.error || check.data !== true) return { taken: false, holder: null };
  const { data } = await admin.from("profiles").select("id, full_name, email").eq("phone", phone).maybeSingle();
  if (!data) return { taken: true, holder: null };
  return { taken: true, holder: { id: data.id as string, name: (data.full_name as string)?.trim() || (data.email as string) || "" } };
}

/** The database refused the save because another account holds the number. */
export function isPhoneConflict(error: { code?: string; message?: string } | null | undefined): boolean {
  return error?.code === "23505" && /profiles_phone_key/.test(error.message ?? "");
}
