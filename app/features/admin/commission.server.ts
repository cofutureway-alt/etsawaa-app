import type { SupabaseClient } from "@supabase/supabase-js";
import { groupCommissionCategories, parseCommissionPercent, type CommissionData, type CommissionRow } from "./commission.shared";

export async function loadVendorCommission(client: SupabaseClient, vendorId: string): Promise<CommissionData> {
  // The order-pricing helpers are internal in some installations. A guarded
  // admin RPC calls them inside PostgreSQL; do not grant them to all visitors.
  const empty: CommissionData = { vendorId, mode: "inherit", fixed: null, reduction: 0, groups: [], available: false };
  try {
    const { data, error } = await client.rpc("fn_admin_vendor_commission_editor", { p_vendor_id: vendorId });
    if (error || !data) return empty;
    const snapshot = data as { mode: CommissionData["mode"]; fixed: number | null; reduction: number; category_ids: string[]; categories: CommissionRow[] };
    const groups = groupCommissionCategories(snapshot.categories, snapshot.category_ids);
    const rates = new Map(snapshot.categories.map((row) => [row.id, row]));
    for (const group of groups) group.rows = group.rows.map((row) => rates.get(row.id)!);
    return { vendorId, mode: snapshot.mode, fixed: snapshot.fixed, reduction: snapshot.reduction, groups, available: true };
  } catch { return empty; }
}

/** Both routes use one authenticated, audited, transactional RPC; no direct table upserts. */
export async function saveVendorCommission(client: SupabaseClient, vendorId: string, form: FormData, isAdmin: boolean) {
  if (!isAdmin) return { ok: false, reason: "forbidden" };
  const scope = String(form.get("scope") ?? "mode");
  if (!["mode", "row", "bulk"].includes(scope)) return { ok: false, reason: "bad_mode" };
  let mode: string | null;
  let fixed: number | null;
  if (scope === "mode") {
    mode = String(form.get("mode") ?? "");
    const value = parseCommissionPercent(String(form.get("fixed_percent") ?? ""));
    if (!["inherit", "fixed", "category"].includes(mode)) return { ok: false, reason: "bad_mode" };
    if (mode === "fixed" && (value === undefined || value === null)) return { ok: false, reason: "bad_percent" };
    fixed = mode === "fixed" ? value! : null;
  } else {
    mode = null;
    fixed = null;
  }
  let overrides: Array<{ category_id: string; percent: number | null }> | null = null;
  if (scope !== "mode") {
    try {
      const input: unknown = JSON.parse(String(form.get("overrides") ?? ""));
      if (!Array.isArray(input) || !input.length || input.length > 500 || (scope === "row" && input.length !== 1)) return { ok: false, reason: "bad_category" };
      overrides = [];
      for (const item of input) {
        if (!item || typeof item.category_id !== "string" || !/^[0-9a-f-]{36}$/i.test(item.category_id)) return { ok: false, reason: "bad_category" };
        const percent = parseCommissionPercent(String(item.percent ?? ""));
        if (percent === undefined) return { ok: false, reason: "bad_percent" };
        overrides.push({ category_id: item.category_id, percent });
      }
    } catch { return { ok: false, reason: "bad_percent" }; }
  }
  try {
    const res = await client.rpc("fn_admin_set_commission", { p_vendor_id: vendorId, p_mode: mode, p_fixed_percent: fixed, p_overrides: overrides });
    const body = res.data as { ok?: boolean; reason?: string } | null;
    return !res.error && body?.ok ? { ok: true } : { ok: false, reason: res.error?.code === "42501" ? "forbidden" : body?.reason ?? "failed" };
  } catch { return { ok: false, reason: "network" }; }
}
