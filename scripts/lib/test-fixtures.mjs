/**
 * Shared helpers for the test and evidence scripts that create throwaway
 * auth users (admin, staff, vendor, customer) in a real Supabase project.
 *
 * - randomPassword(): a new strong password per run, kept in memory only.
 *   Never write it to evidence or log files.
 * - trackFixtureUsers(client): remembers every user created through
 *   client.auth.admin.createUser, so the script's `finally` can delete them
 *   all with cleanup(), even when the run failed half way.
 */
import { randomBytes } from "node:crypto";

export function randomPassword() {
  // base64url has letters, digits, "-" and "_"; the suffix guarantees an
  // upper case letter, a lower case letter, a digit and a symbol.
  return `${randomBytes(24).toString("base64url")}-Aa1#`;
}

function isAlreadyGone(error) {
  const text = `${error?.message ?? ""} ${error?.code ?? ""}`.toLowerCase();
  return error?.status === 404 || text.includes("not found") || text.includes("user_not_found");
}

export function trackFixtureUsers(client) {
  const created = [];
  const admin = client.auth.admin;
  const original = admin.createUser.bind(admin);
  admin.createUser = async (...args) => {
    const result = await original(...args);
    const user = result?.data?.user;
    if (user?.id) created.push({ id: user.id, email: user.email ?? args[0]?.email ?? "(unknown email)" });
    return result;
  };
  return {
    created,
    /** Registers a user created another way (for example auth.signUp). */
    track(id, email) {
      if (id) created.push({ id, email: email ?? "(unknown email)" });
    },
    /**
     * Deletes every tracked user. Tries all of them; throws after the loop if
     * any deletion failed, so callers' `finally` surfaces the failure.
     */
    async cleanup() {
      const failed = [];
      for (const u of created.splice(0)) {
        try {
          const { error } = await admin.deleteUser(u.id);
          if (error && !isAlreadyGone(error)) {
            failed.push(u);
            console.warn(`WARNING: could not delete fixture user ${u.email} (${u.id}): ${error.message}. Delete it by hand.`);
          }
        } catch (err) {
          failed.push(u);
          console.warn(`WARNING: could not delete fixture user ${u.email} (${u.id}): ${err?.message ?? err}. Delete it by hand.`);
        }
      }
      if (failed.length) {
        throw new Error(`Could not delete ${failed.length} fixture user(s): ${failed.map((u) => `${u.email} (${u.id})`).join(", ")}`);
      }
      return 0;
    },
  };
}
