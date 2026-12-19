import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sql = await readFile(new URL("../supabase/migrations/20261218000080_g1_roles_fixes.sql", import.meta.url), "utf8");
const ar = await readFile(new URL("../app/lib/i18n/ar.ts", import.meta.url), "utf8");
const en = await readFile(new URL("../app/lib/i18n/en.ts", import.meta.url), "utf8");

function body(fn: string): string {
  const start = sql.indexOf(`function public.${fn}(`);
  assert.ok(start >= 0, `${fn} is defined`);
  const end = sql.indexOf("$function$;", sql.indexOf("$function$", start) + 10);
  return sql.slice(start, end);
}

test("migration is wrapped in one transaction with LF endings", () => {
  assert.ok(sql.startsWith("begin;"));
  assert.ok(sql.trimEnd().endsWith("commit;"));
  assert.ok(!sql.includes("\r"));
  for (const fn of [
    "fn_vendor_effective_commission", "fn_vendor_my_featured_slots", "fn_request_guard",
    "fn_profile_on_order", "fn_admin_set_role", "fn_assert_my_store_operational", "fn_save_variants",
    "fn_admin_delete_role", "fn_admin_save_achievement", "fn_ban_vendor", "fn_expire_grace",
    "fn_vendor_resubmit_verification",
  ]) {
    const at = sql.indexOf(`create or replace function public.${fn}(`);
    assert.ok(at >= 0, `${fn} is replaced`);
    const before = sql.slice(Math.max(0, at - 260), at);
    assert.match(before, /-- #\d+/, `${fn} has a finding comment above it`);
  }
});

test("commission helpers are guarded or closed to direct callers", () => {
  for (const f of ["fn_vendor_line_commission(uuid, uuid)", "fn_vendor_commission_reduction(uuid)", "fn_effective_commission(uuid)", "fn_vendor_featured_slots(uuid)"]) {
    assert.match(sql, new RegExp(`revoke execute on function public\\.${f.replace(/[()]/g, "\\$&")} from public, anon, authenticated`));
  }
  const eff = body("fn_vendor_effective_commission");
  assert.match(eff, /is_admin\(\)/);
  assert.match(eff, /has_permission\('vendors\.finance'\)/);
  assert.match(eff, /own_vendor_id\(\)/);
  assert.match(sql, /revoke all on function public\.fn_vendor_effective_commission\(uuid, uuid\) from public, anon;/);
  assert.match(sql, /grant execute on function public\.fn_vendor_effective_commission\(uuid, uuid\) to authenticated;/);
  const mine = body("fn_vendor_my_featured_slots");
  assert.match(mine, /own_vendor_id\(\)/);
  assert.match(mine, /is_admin\(\)/);
  assert.match(mine, /has_permission\('vendors\.view'\)/);
  assert.match(sql, /revoke all on function public\.fn_vendor_my_featured_slots\(uuid\) from public, anon;/);
  assert.match(sql, /grant execute on function public\.fn_vendor_my_featured_slots\(uuid\) to authenticated;/);
  const guard = body("fn_request_guard");
  assert.match(guard, /'fn_vendor_my_featured_slots'/);
  assert.ok(!guard.includes("'fn_vendor_featured_slots'"));
});

test("legal acceptances and profiles policies are narrowed", () => {
  assert.match(sql, /kind = 'seller_agreement' and \(select public\.has_permission\('vendors\.view'\)\)/);
  const fn = body("fn_profile_on_order");
  assert.match(fn, /has_permission\('orders\.view'\)/);
  assert.match(fn, /orders o where o\.user_id = p_profile/);
  assert.match(fn, /v\.owner_id = p_profile/);
  assert.match(fn, /order_notes n where n\.author = p_profile/);
  assert.match(sql, /has_permission\('orders\.view'\)\) and public\.fn_profile_on_order\(id\)/);
});

test("role, achievement, ban and grace functions carry their guards", () => {
  const role = body("fn_admin_set_role");
  assert.match(role, /store_active/);
  assert.match(role, /v_base not in \('vendor', 'admin', 'staff'\)/);
  assert.match(role, /status not in \('suspended', 'declined'\)/);
  const op = body("fn_assert_my_store_operational");
  assert.match(op, /fn_is_switched\(\)/);
  assert.match(op, /role in \('vendor', 'staff'\)/);
  const vars = body("fn_save_variants");
  assert.match(vars, /fn_is_switched\(\)/);
  assert.match(vars, /pr\.role in \('vendor', 'admin', 'staff'\)/);
  for (const policy of ["products_insert_own", "products_update_own", "products_delete_own", "vendors_update_own"]) {
    assert.match(sql, new RegExp(`create policy ${policy} on public\\.`));
  }
  assert.match(sql, /create policy vendors_update_own[\s\S]*?role in \('vendor', 'admin', 'staff'\)/);
  const del = body("fn_admin_delete_role");
  assert.match(del, /not public\.is_admin\(\)/);
  assert.match(del, /role_in_use/);
  const ach = body("fn_admin_save_achievement");
  assert.match(ach, /p_kind not in \('level', 'badge'\)/);
  assert.match(ach, /levels\.manage/);
  assert.match(ach, /badges\.manage/);
  const ban = body("fn_ban_vendor");
  assert.match(ban, /not public\.is_admin\(\)/);
  assert.match(ban, /admin_only_unban/);
  assert.match(ban, /v_susp_reason is not null or v_susp_at is not null/);
  assert.match(ban, /return public\.fn_admin_reinstate_vendor\(p_vendor_id, p_reason\)/);
  assert.ok(!body("fn_expire_grace").includes("fn_vendor_id_verified"));
  const re = body("fn_vendor_resubmit_verification");
  assert.ok(re.indexOf("grace_expired' then") < re.indexOf("set verification_status = 'submitted'"));
});

test("new UI error keys exist in both locales", () => {
  for (const key of ["admin.err_role_in_use", "admin.err_store_active", "stores.error.admin_only_unban", "users.err.store_active"]) {
    assert.ok(ar.includes(`"${key}"`), `ar has ${key}`);
    assert.ok(en.includes(`"${key}"`), `en has ${key}`);
  }
});
