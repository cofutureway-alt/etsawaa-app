import { getSupabaseAdminClient } from "~/lib/supabase/admin";

interface AppAuditEntry {
  action: string;
  entity: string;
  entity_id: string | null;
  before: unknown;
  after: unknown;
  /** set when the actor was switched into this merchant account */
  acting_as?: string;
  switch_id?: string;
}

/** Records an operation after its route has authorized the viewer and completed the work. */
export async function recordAppAudit(actor: string, entry: AppAuditEntry): Promise<void> {
  const admin = getSupabaseAdminClient();
  if (!admin) {
    console.error("[audit] service client unavailable", entry.action);
    return;
  }
  try {
    const { error } = await admin.from("audit_logs").insert({ ...entry, actor });
    if (error) console.error("[audit] could not record operation", entry.action, error.code);
  } catch {
    console.error("[audit] could not record operation", entry.action);
  }
}
