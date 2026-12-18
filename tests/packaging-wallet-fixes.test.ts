import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const sql = readFile("supabase/migrations/20261218000060_packaging_wallet_fixes.sql", "utf8");
const body = async (name: string) => {
  const s = (await sql).replace(/FUNCTION/g, "function");
  const start = s.indexOf(`function public.${name}(`);
  assert.ok(start > 0, name);
  return s.slice(start, s.indexOf("$function$;", start));
};

test("packaging refund skips the real wallet post for test-mode orders", async () => {
  const f = await body("fn_packaging_refund_money");
  assert.match(f, /p_method = 'wallet' and p_order\.payment_mode is distinct from 'test'/);
  assert.match(f, /insert into public\.packaging_payments/);
  assert.match(f, /update public\.packaging_orders set refunded_piastres/);
});

test("placing a packaging order locks the vendor row before the quota check", async () => {
  const f = await body("fn_vendor_place_packaging_order");
  const lock = f.indexOf("own_vendor_id() for update");
  assert.ok(lock > 0);
  assert.ok(lock < f.indexOf("max_open_balances"));
});

test("deleting a user is refused while the customer wallet has a balance", async () => {
  const f = await body("fn_admin_delete_user");
  const guard = f.indexOf("customer_wallets where user_id = p_user");
  assert.ok(guard > 0);
  assert.match(f, /customer_wallet_gifts/);
  assert.ok(guard < f.indexOf("delete from auth.users"));
  assert.match(f, /'wallet_balance'/);
});
