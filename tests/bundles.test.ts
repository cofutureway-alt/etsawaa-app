import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allowedVariants, axesOf, bundleTab, bundleTiles, cairoDay, cairoMoment, filterBundles, parseBundleFilters, percentOff, shortMoney,
  type Bundle, type BundleVariant,
} from "../app/features/bundles/api";
import { bundleCouponLines } from "../app/features/checkout/pricing.server";

const v = (id: string, color: string | null, size: string | null, stock = 5): BundleVariant => ({
  id, stock, unit: 100, regular: 100, label_ar: null, label_en: null, color_id: color, color_ar: color, color_en: color, hex: null, size_key: size, size_ar: size, size_en: size,
});

test("axes add up stock per colour and size, ignoring negatives", () => {
  const { colors, sizes } = axesOf([v("1", "red", "M", 3), v("2", "red", "L", -2), v("3", "blue", "M", 4)]);
  assert.deepEqual(colors.map((c) => [c.id, c.stock]), [["red", 3], ["blue", 4]]);
  assert.deepEqual(sizes.map((s) => [s.id, s.stock]), [["M", 7], ["L", 0]]);
});

test("allowed variants need both the colour and the size on; plain ones always count", () => {
  const list = [v("1", "red", "M"), v("2", "red", "L"), v("3", "blue", "M"), v("4", null, null)];
  assert.deepEqual(allowedVariants(list, ["red"], ["M"]).map((x) => x.id), ["1", "4"]);
});

test("Cairo days keep their date in winter and summer time", () => {
  assert.equal(cairoMoment("2027-01-05", false), "2027-01-04T22:00:00.000Z");
  assert.equal(cairoMoment("2027-07-05", true), "2027-07-05T20:59:59.000Z");
  assert.equal(cairoDay(cairoMoment("2027-07-05", true)), "2027-07-05");
  assert.equal(cairoMoment("", true), null);
});

test("tiles repeat a repeated piece and count the rest", () => {
  const item = (image: string, qty: number) => ({ image, qty }) as Bundle["items"][number];
  assert.deepEqual(bundleTiles({ image_path: null, pieces: 3, items: [item("a", 3)] }), { images: ["a", "a", "a"], more: 0 });
  assert.equal(bundleTiles({ image_path: null, pieces: 6, items: ["a", "b", "c", "d", "e", "f"].map((x) => item(x, 1)) }).more, 2);
  assert.deepEqual(bundleTiles({ image_path: "own", pieces: 3, items: [item("a", 3)] }), { images: ["own"], more: 0 });
});

test("filters read the URL and combine", () => {
  const f = parseBundleFilters(new URL("https://x.test/ar/bundles?store=s1&min=100&big=1&sort=low"));
  assert.deepEqual([f.stores, f.min, f.max, f.big, f.sort], [["s1"], 10000, null, true, "low"]);
  const b = (id: string, slug: string, price: number, save: number) => ({ id, price, save, categories: [], vendor: { slug } }) as unknown as Bundle;
  const rows = [b("a", "s1", 90000, 40000), b("b", "s1", 20000, 30000), b("c", "s2", 20000, 40000), b("d", "s1", 20000, 100), b("e", "s1", 5000, 40000)];
  assert.deepEqual(filterBundles(rows, f).map((x) => x.id), ["b", "a"]);
});

test("states map to tabs, money and percent read well", () => {
  assert.deepEqual((["live", "paused", "rejected", "ended", "draft"] as const).map(bundleTab), ["live", "live", "changes", "out", "draft"]);
  assert.equal(percentOff(139900, 167400), 16);
  assert.ok(!shortMoney(27500, "ar").includes(".00"));
  assert.ok(shortMoney(27550, "ar").includes("275.50"));
});

test("a bundle reaches coupons as on-sale lines at its own price", () => {
  const piece = { variant_id: "v", product_id: "p", cnt: 2, unit: 51700, leaf_category_id: "c", brand_id: null };
  const lines = bundleCouponLines([
    { line_id: "1", bundle_id: "b", variant_ids: [], qty: 3, ok: true, vendor: { id: "s" }, pieces: [piece] },
    { line_id: "2", bundle_id: "b", variant_ids: [], qty: 1, ok: false, vendor: { id: "s" }, pieces: [piece] },
  ] as never);
  assert.equal(lines.length, 1);
  assert.deepEqual([lines[0]!.qty, lines[0]!.unit_price_piastres, lines[0]!.on_sale], [6, 51700, true]);
});
