/**
 * Event-discount math (mirrors fn_create_order's SQL expression).
 * Regression guard for the inverted cap that raised the price to
 * max_discount_piastres instead of limiting the discount to it.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { applyEventDiscount, categoryWithin } from "../app/features/checkout/pricing.server.ts";

test("percent discount applies when under the cap", () => {
  // 1000 piastres, 10% off, cap 500 → discount 100 (< cap) → 900
  assert.equal(applyEventDiscount(1000, 10, 500), 900);
});

test("cap limits the discount, never raises the price", () => {
  // The reported bug: 6000 @ 50% = 3000 discount, capped at 5000
  // → the old code returned 5000; the correct answer is 6000-5000 = 1000? No:
  // discount is min(3000, 5000) = 3000 → 3000.
  assert.equal(applyEventDiscount(6000, 50, 5000), 3000);
});

test("cap below the computed discount truncates it", () => {
  // 10000 @ 50% = 5000 discount, cap 1000 → discount 1000 → 9000
  assert.equal(applyEventDiscount(10000, 50, 1000), 9000);
});

test("null cap means no ceiling", () => {
  assert.equal(applyEventDiscount(1000, 25, null), 750);
});

test("zero/negative percent is a no-op", () => {
  assert.equal(applyEventDiscount(1234, 0, 500), 1234);
  assert.equal(applyEventDiscount(1234, -5, 500), 1234);
});

test("discount never drives the price negative", () => {
  assert.equal(applyEventDiscount(100, 100, null), 0);
  assert.equal(applyEventDiscount(100, 100, 50), 50);
});

test("integer piastres only — truncates, never floats", () => {
  const out = applyEventDiscount(999, 33, null);
  assert.equal(Number.isInteger(out), true);
  assert.equal(out, 999 - Math.trunc((999 * 33) / 100));
});

test("category-scoped discounts cover the subtree (mirrors fn_category_within)", () => {
  const L1 = "11111111-1111-1111-1111-111111111111";
  const L3 = "33333333-3333-3333-3333-333333333333";
  const TYPE = "44444444-4444-4444-4444-444444444444";
  const OTHER = "99999999-9999-9999-9999-999999999999";
  const path = `${L1}/22222222-2222-2222-2222-222222222222/${L3}/${TYPE}`;
  assert.equal(categoryWithin(TYPE, path, TYPE), true); // exact leaf
  assert.equal(categoryWithin(TYPE, path, L3), true); // parent browse category
  assert.equal(categoryWithin(TYPE, path, L1), true); // root
  assert.equal(categoryWithin(TYPE, path, OTHER), false);
  assert.equal(categoryWithin(TYPE, null, L3), false); // unknown path: exact match only
});

import { effectivePrice, cardPricing } from "../app/features/storefront/api.ts";
import { readFileSync } from "node:fs";

test("storefront effectivePrice: the cap limits the discount, matching checkout", () => {
  // 200000 @ 10% = 20000 discount, cap 5000 → 195000 (not the cap itself)
  const card = { min_price_piastres: 200000, event_percent: 10, event_max_piastres: 5000 };
  assert.equal(effectivePrice(card), 195000);
  assert.equal(effectivePrice(card), applyEventDiscount(200000, 10, 5000));
  assert.equal(effectivePrice({ ...card, event_max_piastres: null }), 180000);
  assert.equal(effectivePrice({ ...card, event_percent: 0 }), 200000);
});

test("cardPricing falls back to the corrected event price", () => {
  const p = cardPricing({
    min_price_piastres: 200000, min_regular_piastres: 200000,
    event_percent: 10, event_max_piastres: 5000,
  });
  assert.equal(p.now, 195000);
  assert.equal(p.before, 200000);
});

test("catalog migration carries the guards", () => {
  const sql = readFileSync(new URL("../supabase/migrations/20261218000070_catalog_fixes.sql", import.meta.url), "utf8");
  assert.match(sql, /axis % is repeated/);
  assert.match(sql, /too many variant combinations/);
  assert.match(sql, /new\.rejected_final\s+:= old\.rejected_final/);
  assert.match(sql, /new\.rejected_final\s+:= false/);
  assert.match(sql, /too many attribute filters/);
  assert.match(sql, /v_status not in \('draft', 'rejected'\)/);
  assert.doesNotMatch(sql, /store_members/);
  assert.ok(!sql.includes("\r"));
});
