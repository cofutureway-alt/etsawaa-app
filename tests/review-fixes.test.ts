/**
 * Regression checks for the review-pass migration 20261219000060_review_fixes.sql
 * and the follow-up hardening in 20261219000010_low_orders_catalog_search.sql.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const sql = read("../supabase/migrations/20261219000060_review_fixes.sql");
const ordersSql = read("../supabase/migrations/20261219000010_low_orders_catalog_search.sql");
const home = read("../app/routes/home.tsx");
const banners = read("../app/routes/admin/banners.tsx");
const cartRoute = read("../app/routes/api/cart.ts");

test("review migration is a single LF transaction", () => {
  assert.match(sql, /^begin;\n/);
  assert.match(sql, /\ncommit;\n$/);
  assert.ok(!sql.includes("\r"));
});

test("P0: v_storefront_products no longer calls the revoked featured-slots helper", () => {
  const start = sql.indexOf("CREATE OR REPLACE VIEW public.v_storefront_products AS");
  const end = sql.indexOf("grant execute on function public.ar_norm", start);
  assert.ok(start >= 0 && end > start);
  const view = sql.slice(start, end);
  assert.ok(!view.includes("fn_vendor_featured_slots"), "view must not call the revoked helper");
  assert.match(view, /public\.level_rewards lr/);
  assert.match(view, /lr\.reward_type = 'featured_products'/);
  assert.match(view, /NOT p\.event_hidden/);
  assert.match(view, /aev\.status = 'refused'/);
});

test("L64: ar_norm is callable by anon for the v_storefront_brands view", () => {
  assert.match(sql, /grant execute on function public\.ar_norm\(text\) to anon;/);
});

test("L41: refund_events_read no longer exposes request events to vendors", () => {
  const start = sql.indexOf("drop policy if exists refund_events_read");
  const end = sql.indexOf(";", sql.indexOf("create policy refund_events_read", start)) + 1;
  const policy = sql.slice(start, end);
  assert.ok(!policy.includes("fn_refund_visible_to_vendor"));
  assert.match(policy, /has_permission\('refunds\.view'\)/);
  assert.match(policy, /has_permission\('orders\.view'\)/);
  assert.match(policy, /fn_refund_owned_by_me/);
});

test("#62: vendor RPCs require an operational store, not only owner_id", () => {
  for (const fn of [
    "fn_generate_variants",
    "fn_restore_variants",
    "fn_vendor_set_team_listing",
    "fn_vendor_cancel_packaging_order",
    "fn_vendor_cancel_ad_order",
  ]) {
    const start = sql.indexOf(`public.${fn}(`);
    assert.ok(start >= 0, `${fn} present`);
    const body = sql.slice(start, sql.indexOf("$function$", sql.indexOf("$function$", start) + 10));
    assert.ok(body.indexOf("fn_assert_my_store_operational") > 0, `${fn} calls the store guard`);
    assert.ok(
      body.indexOf("fn_assert_active_actor") < body.indexOf("fn_assert_my_store_operational"),
      `${fn} guard order`,
    );
  }
});

test("#88: grace-expired resubmission notifies admins (deduped daily)", () => {
  const start = sql.indexOf("fn_vendor_resubmit_verification");
  const body = sql.slice(start, sql.indexOf("fn_legal_status", start));
  assert.match(body, /notifications/);
  assert.match(body, /'vendor\.submitted'/);
  assert.match(body, /interval '1 day'/);
  assert.match(body, /'queued', true/);
});

test("L4/L83: legal status and order creation require acceptance of the current terms document", () => {
  const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.fn_legal_status()");
  const legal = sql.slice(start);
  assert.match(legal, /kind = 'terms' and document_id = v_terms\.id/);
  assert.match(ordersSql, /join public\.legal_documents d on d\.id = la\.document_id/);
  assert.match(ordersSql, /la\.kind = 'terms' and d\.kind = 'terms' and d\.is_current/);
});

test("L84: stale COD coupon reservations are released and retry restores locks the coupons", () => {
  assert.match(ordersSql, /o\.payment_method = 'cod' and o\.payment_status = 'cod_pending'/);
  assert.match(ordersSql, /interval '7 days'/);
  const start = ordersSql.indexOf("CREATE OR REPLACE FUNCTION public.fn_confirm_payment");
  const body = ordersSql.slice(start, ordersSql.indexOf("CREATE OR REPLACE FUNCTION public.fn_cancel_order_admin", start));
  const lockAt = body.indexOf("order by c.id for update");
  assert.ok(lockAt > 0, "coupon rows are locked before restoring redemptions");
  assert.ok(lockAt < body.indexOf("insert into public.coupon_redemptions"), "lock precedes insert");
});

test("L86/L55 app follow-ups: home and admin banners sanitize links; cart maps the line cap", () => {
  assert.match(home, /safeAdLink\(href\)/);
  assert.match(banners, /safeAdLink\(linkUrl\)/);
  assert.match(cartRoute, /cart_too_many_lines/);
});
