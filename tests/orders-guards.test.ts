import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sql = await readFile(new URL("../supabase/migrations/20261218000050_orders_status_coupon_payment_guards.sql", import.meta.url), "utf8");

function fn(name: string) {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.ok(start >= 0, `${name} missing`);
  const end = sql.indexOf("$function$\n;", start);
  return sql.slice(start, end);
}

test("migration is transactional and LF only", () => {
  assert.ok(sql.startsWith("begin;"));
  assert.ok(sql.trimEnd().endsWith("commit;"));
  assert.ok(!sql.includes("\r"));
});

test("vendor can mark delivered only for an approved vendor-shipped group", () => {
  const f = fn("fn_update_group_status");
  assert.match(f, /p_status = 'delivered'\s+and not \(v_group\.shipping_mode = 'vendor' and v_group\.vendor_ship_status = 'approved'\)/);
});

test("fn_admin_set_order_status refuses direct cancellation", () => {
  const f = fn("fn_admin_set_order_status");
  assert.match(f, /p_status = 'cancelled' then\s+raise exception 'use_fn_cancel_order_admin_to_cancel'/);
});

test("fn_create_order locks coupons before counting and records the paired coupon", () => {
  const f = fn("fn_create_order");
  assert.ok(f.indexOf("order by c.id for update") < f.indexOf("public.fn_apply_coupon(v_coupon_code"));
  assert.match(f, /v_product_coupon\.id is distinct from v_coupon_row\.id then\s+insert into public\.coupon_redemptions/);
  assert.match(f, /when v_wallet_full and v_vendor_mode then 'on_hold'/);
  assert.doesNotMatch(f, /when v_vendor_mode then 'on_hold'/);
});

test("vendor shipping and notification wait for payment; suspended stores are blocked", () => {
  assert.match(fn("fn_approve_vendor_shipping"), /v_paystatus = 'unpaid'/);
  const req = fn("fn_request_vendor_shipping");
  assert.match(req, /v_paystatus = 'unpaid'/);
  assert.match(req, /fn_assert_active_actor\(\);\s+perform public\.fn_assert_my_store_operational\(\);/);
  assert.match(fn("fn_notify_vendor_new_order"), /g\.payment_status = 'unpaid'/);
  assert.match(fn("fn_confirm_payment"), /perform public\.fn_notify_vendor_new_order\(v_grp\.id\)/);
});
