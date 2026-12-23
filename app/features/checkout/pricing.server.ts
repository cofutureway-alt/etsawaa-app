/** Variant dates override product dates independently, matching SQL coalesce(). */
export function variantSalePrice(variant: { price_piastres: number | null; sale_price_piastres: number | null; sale_starts_at?: string | null; sale_ends_at?: string | null }, product: { sale_starts_at: string | null; sale_ends_at: string | null }, now = Date.now()): number {
  const start = variant.sale_starts_at ?? product.sale_starts_at;
  const end = variant.sale_ends_at ?? product.sale_ends_at;
  const active = start != null && Date.parse(start) <= now && (end == null || Date.parse(end) > now) && variant.sale_price_piastres != null;
  return active ? Math.min(variant.price_piastres ?? 0, variant.sale_price_piastres ?? 0) : variant.price_piastres ?? 0;
}

import type { SupabaseClient } from "@supabase/supabase-js";
import type { BundleLine } from "~/features/bundles/api";

/**
 * Checkout pricing mirror (DISPLAY-ONLY).
 *
 * `fn_create_order` is the sole authority — it recomputes every price inside
 * the DB transaction. This module produces the same numbers for the checkout
 * UI (summary + COD reasons + coupon preview) so the customer never sees a
 * total the server would reject. Rules are the storefront's:
 * sale window → event discount → coupon (fn_apply_coupon) → one shipping fee
 * by governorate; COD blocked over the settings cap or on vendor-shipped items.
 */

/**
 * Apply an event discount to a unit price. maxPiastres caps the DISCOUNT,
 * not the resulting price — mirrors fn_create_order's least() expression.
 * Exported so tests/pricing.test.ts can pin the behaviour.
 */
export function applyEventDiscount(
  unit: number,
  percent: number,
  maxPiastres: number | null,
): number {
  if (!(percent > 0)) return unit;
  const off = Math.trunc((unit * percent) / 100);
  return unit - Math.min(off, maxPiastres ?? unit);
}

export interface CheckoutLine {
  variant_id: string;
  product_id: string;
  vendor_id: string;
  leaf_category_id: string;
  brand_id: string | null;
  name_ar: string;
  name_en: string;
  slug_ar: string;
  slug_en: string;
  option_key: string;
  option_label_ar?: string | null;
  option_label_en?: string | null;
  image_path: string | null;
  store_name_ar: string;
  store_name_en: string;
  qty: number;
  stock: number;
  unit_piastres: number;      // after sale + event (display price)
  regular_piastres: number;
  on_sale: boolean;
  shipping_mode: "platform" | "vendor";
  is_fragile: boolean;
  listable: boolean;          // false → blocked line with reason
}

export interface QuoteTotals {
  subtotal_piastres: number;
  /** saved by bundles against the separate prices (already inside subtotal) */
  bundle_saving_piastres?: number;
  discount_piastres: number;
  shipping_piastres: number;
  total_piastres: number;
  coupon: { code: string; ok: boolean; reason?: string };
  free_shipping: boolean;
  /** cash on delivery fee; set by the checkout page only when COD is picked */
  cod_fee_piastres?: number;
}

export interface CodState {
  allowed: boolean;
  reason: "cap" | "vendor_ship" | "disabled" | null;
  cap_piastres: number;
  /** fee added to the order when the customer pays cash on delivery */
  fee_piastres?: number;
}

export interface CheckoutQuote {
  lines: CheckoutLine[];
  /** bundles in the cart, priced by the same database function as the order */
  bundles: BundleLine[];
  blockedNames: string[];
  totals: QuoteTotals;
  cod: CodState;
  vendorCount: number;
}

interface EventRate { percent: number; max: number | null }

/**
 * Category-scoped rules cover the whole subtree: a discount on an L1-L3 node
 * applies to products filed under its level-4 product types. Mirrors
 * fn_category_within (categories.path = '/'-joined ancestor ids).
 * Exported for tests/pricing.test.ts.
 */
export function categoryWithin(leafId: string, leafPath: string | null | undefined, refId: string): boolean {
  return leafId === refId || (leafPath ?? "").split("/").includes(refId);
}

/** Live cart rows + the same pricing rules fn_create_order applies. */
/** the option's own photo when it has one, else the product's first image */
function firstImage(media: Array<{ path: string; kind: string; position: number }> | null): string | null {
  const img = (media ?? []).filter((m) => m.kind === "image").sort((a, b) => a.position - b.position)[0];
  return img?.path ?? null;
}

export async function loadCheckoutQuote(
  client: SupabaseClient,
  userId: string,
  input: { governorateId: number | null; areaId: number | null; couponCode?: string | null },
): Promise<CheckoutQuote> {
  // 1) cart rows joined with sellability + shipping mode
  const { data: raw, error } = await client
    .from("cart_items")
    .select(`variant_id, qty,
             variants!inner(id, sku, option_key, option_label_ar, option_label_en, price_piastres, sale_price_piastres, sale_starts_at, sale_ends_at, is_active, deleted_at, stock, image_path,
               products!inner(id, name_ar, name_en, slug_ar, slug_en, leaf_category_id, brand_id, vendor_id, leaf:categories(path),
                 shipping_mode, is_fragile, status, deleted_at, sale_starts_at, sale_ends_at, event_hidden,
                 product_media(path, kind, position)))`)
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);

  type Row = {
    variant_id: string; qty: number;
    variants: {
      id: string; sku: string | null; option_key: string; option_label_ar: string | null; option_label_en: string | null; price_piastres: number | null;
      sale_price_piastres: number | null; sale_starts_at: string | null; sale_ends_at: string | null; is_active: boolean; deleted_at: string | null; stock: number; image_path: string | null;
      products: {
        id: string; name_ar: string; name_en: string; slug_ar: string; slug_en: string;
        leaf_category_id: string; brand_id: string | null; vendor_id: string; leaf: { path: string } | null;
        shipping_mode: "platform" | "vendor"; is_fragile: boolean; status: string;
        deleted_at: string | null; sale_starts_at: string | null; sale_ends_at: string | null;
        event_hidden: boolean;
        product_media: Array<{ path: string; kind: string; position: number }> | null;
      };
    };
  };
  const rows = (raw ?? []) as unknown as Row[];

  // vendor refusal → whole cart unlistable (same rule as the storefront)
  const vendorIds = [...new Set(rows.map((r) => r.variants.products.vendor_id))];
  const { data: stores, error: storesError } = vendorIds.length
    ? await client.from("v_storefront_stores").select("id, store_name_ar, store_name_en, is_listable, can_sell").in("id", vendorIds)
    : { data: [], error: null };
  if (storesError) throw new Error(storesError.message);
  const storeById = new Map((stores ?? []).map((store) => [store.id as string, store]));
  const refused = new Set<string>();
  if (vendorIds.length > 0) {
    const { data: aev } = await client
      .from("v_active_event_vendors")
      .select("vendor_id, status")
      .in("vendor_id", vendorIds)
      .eq("status", "refused");
    for (const v of (aev ?? []) as Array<{ vendor_id: string }>) refused.add(v.vendor_id);
  }

  // 2) event rates for the vendors/categories/products involved (accepted only)
  const eventRate = new Map<string, EventRate>();
  if (vendorIds.length > 0) {
    const { data: disc } = await client
      .from("v_active_event_vendors")
      .select("vendor_id, event_id, status")
      .in("vendor_id", vendorIds)
      .eq("status", "accepted");
    const eventIds = [...new Set(((disc ?? []) as Array<{ event_id: string }>).map((d) => d.event_id))];
    if (eventIds.length > 0) {
      const { data: rates } = await client
        .from("event_discounts")
        .select("event_id, scope, ref_id, percent, max_discount_piastres")
        .in("event_id", eventIds);
      const acceptedVendorEvents = ((disc ?? []) as Array<{ vendor_id: string; event_id: string }>);
      for (const r of rows) {
        const p = r.variants.products;
        const candidates = ((rates ?? []) as Array<{ event_id: string; scope: string; ref_id: string; percent: number; max_discount_piastres: number | null }>)
          .filter((d) =>
            acceptedVendorEvents.some((a) => a.vendor_id === p.vendor_id && a.event_id === d.event_id) &&
            ((d.scope === "product" && d.ref_id === p.id) || (d.scope === "category" && categoryWithin(p.leaf_category_id, p.leaf?.path, d.ref_id))))
          .sort((a, b) => ((b.scope === "product" ? 1 : 0) - (a.scope === "product" ? 1 : 0)) || b.percent - a.percent);
        const best = candidates[0];
        if (best) eventRate.set(`${p.id}`, { percent: best.percent, max: best.max_discount_piastres });
      }
    }
  }

  // 3) display price per line (sale → event) + sellability
  const now = Date.now();
  const lines: CheckoutLine[] = [];
  const blockedNames: string[] = [];
  for (const r of rows) {
    const v = r.variants;
    const p = v.products;
    let unit = variantSalePrice(v, p, now);
    const rate = eventRate.get(p.id);
    if (rate) unit = applyEventDiscount(unit, rate.percent, rate.max);
    const listable =
      p.status === "approved" && p.deleted_at === null && !p.event_hidden &&
      storeById.get(p.vendor_id)?.is_listable === true && storeById.get(p.vendor_id)?.can_sell === true && !refused.has(p.vendor_id) &&
      v.price_piastres !== null && v.is_active && v.deleted_at === null;
    const line: CheckoutLine = {
      variant_id: v.id, product_id: p.id, vendor_id: p.vendor_id,
      leaf_category_id: p.leaf_category_id, brand_id: p.brand_id,
      name_ar: p.name_ar, name_en: p.name_en, slug_ar: p.slug_ar, slug_en: p.slug_en,
      option_key: v.option_key, option_label_ar: v.option_label_ar, option_label_en: v.option_label_en, image_path: v.image_path ?? firstImage(p.product_media),
      store_name_ar: "", store_name_en: "",
      qty: Math.min(r.qty, v.stock, 99), stock: v.stock,
      unit_piastres: unit, regular_piastres: v.price_piastres ?? 0,
      on_sale: unit < (v.price_piastres ?? 0),
      shipping_mode: p.shipping_mode, is_fragile: p.is_fragile,
      listable,
    };
    if (!listable) blockedNames.push(p.name_ar || p.name_en);
    lines.push(line);
  }

  const bundles = await loadCartBundles(client, userId);
  const liveBundles = bundles.filter((b) => b.ok);
  for (const b of bundles) if (!b.ok) blockedNames.push(b.name_ar || b.name_en || "");
  const sellable = lines.filter((l) => l.listable);
  const subtotal = sellable.reduce((s, l) => s + l.unit_piastres * l.qty, 0) + liveBundles.reduce((s, b) => s + (b.price ?? 0) * b.qty, 0);

  for (const line of lines) {
    const store = storeById.get(line.vendor_id);
    line.store_name_ar = store?.store_name_ar ?? "";
    line.store_name_en = store?.store_name_en ?? "";
  }

  // 4) shipping fee — one per order by governorate
  let shipping = 0;
  if (input.governorateId !== null) {
    const { data: gov } = await client
      .from("governorates")
      .select("shipping_fee_piastres, is_active")
      .eq("id", input.governorateId)
      .maybeSingle();
    if (gov?.is_active) shipping = gov.shipping_fee_piastres;
  }

  // 5) coupon via the shared engine
  let discount = 0;
  let freeShipping = false;
  let coupon: QuoteTotals["coupon"] = { code: "", ok: true };
  const code = input.couponCode?.trim() ?? "";
  if (code && (sellable.length > 0 || liveBundles.length > 0)) {
    const payload = [...sellable.map((l) => ({
      product_id: l.product_id, vendor_id: l.vendor_id,
      leaf_category_id: l.leaf_category_id, brand_id: l.brand_id,
      unit_price_piastres: l.unit_piastres, qty: l.qty, on_sale: l.on_sale,
    })), ...bundleCouponLines(liveBundles)];
    const { data: res, error: cerr } = await client.rpc("fn_apply_coupon", { p_code: code, p_lines: payload });
    if (cerr) coupon = { code, ok: false, reason: "invalid" };
    else {
      const r = res as { ok: boolean; reason?: string; discount_piastres?: number; free_shipping?: boolean };
      coupon = { code, ok: r.ok, reason: r.ok ? undefined : r.reason };
      if (r.ok) {
        discount = r.discount_piastres ?? 0;
        freeShipping = r.free_shipping ?? false;
      }
    }
  }
  if (freeShipping) shipping = 0;

  // 6) COD rules (display mirror of fn_create_order)
  const codCfg = await loadCodSettings(client);
  const cap = codCfg.cap;
  const total = subtotal - discount + shipping;
  const vendorShip = sellable.some((l) => l.shipping_mode === "vendor") || liveBundles.some((b) => b.pieces?.some((p) => p.shipping_mode === "vendor"));
  const fee = codCfg.fee;
  const cod: CodState = !codCfg.enabled
    ? { allowed: false, reason: "disabled", cap_piastres: cap, fee_piastres: fee }
    : vendorShip
    ? { allowed: false, reason: "vendor_ship", cap_piastres: cap, fee_piastres: fee }
    : total > cap
      ? { allowed: false, reason: "cap", cap_piastres: cap, fee_piastres: fee }
      : { allowed: true, reason: null, cap_piastres: cap, fee_piastres: fee };

  return {
    lines,
    bundles,
    blockedNames,
    totals: {
      subtotal_piastres: subtotal,
      bundle_saving_piastres: liveBundles.reduce((s, b) => s + ((b.total ?? 0) - (b.price ?? 0)) * b.qty, 0),
      discount_piastres: discount,
      shipping_piastres: shipping,
      total_piastres: total,
      coupon,
      free_shipping: freeShipping,
    },
    cod,
    vendorCount: new Set([...sellable.map((l) => l.vendor_id), ...liveBundles.map((b) => b.vendor?.id)]).size,
  };
}

/** The user's bundle lines with live prices (service client: the tables are closed to browsers). */
async function loadCartBundles(client: SupabaseClient, userId: string): Promise<BundleLine[]> {
  const { data: rows, error } = await client.from("cart_bundles").select("id, bundle_id, variant_ids, qty").eq("user_id", userId).order("created_at", { ascending: false });
  if (error) {
    // no service client (local setup): the caller's own cart through its function
    const own = await client.rpc("fn_cart_bundles_get");
    if (own.error) throw new Error(own.error.message);
    return (own.data ?? []) as BundleLine[];
  }
  if (!rows?.length) return [];
  const { data, error: priceError } = await client.rpc("fn_bundle_lines", {
    p_rows: rows.map((r) => ({ line_id: r.id, bundle_id: r.bundle_id, variant_ids: r.variant_ids, qty: r.qty })),
  });
  if (priceError) throw new Error(priceError.message);
  return (data ?? []) as BundleLine[];
}

/** Bundle pieces as coupon lines: their share of the bundle price, always "on sale" (same as fn_create_order). */
export function bundleCouponLines(bundles: BundleLine[]): CouponLine[] {
  return bundles.filter((b) => b.ok && b.vendor).flatMap((b) => (b.pieces ?? []).map((p) => ({
    variant_id: p.variant_id, product_id: p.product_id, vendor_id: b.vendor!.id,
    leaf_category_id: p.leaf_category_id, brand_id: p.brand_id,
    unit_price_piastres: p.unit, qty: p.cnt * b.qty, on_sale: true,
  })));
}

// ---------------------------------------------------------------------------
// Server-built coupon lines for the preview endpoint (/api/coupon).
// ---------------------------------------------------------------------------

/** What the client may identify: which variant and how many — nothing else. */
export interface CouponLineInput {
  product_id: string;
  variant_id: string;
  qty: number;
}

/** Line payload accepted by fn_apply_coupon — every field below is computed
 *  server-side so a client-supplied unit price can never reach the engine. */
export interface CouponLine {
  variant_id: string;
  product_id: string;
  vendor_id: string;
  leaf_category_id: string;
  brand_id: string | null;
  unit_price_piastres: number;
  qty: number;
  on_sale: boolean;
}

/**
 * Resolve coupon lines from variant ids using the same pricing rules
 * `loadCheckoutQuote` applies (sale window → event discount → listability),
 * except the lines come from client-identified variants rather than DB cart
 * rows — this is what the guest coupon preview must use, since guests have
 * no server-side cart. Unresolvable or non-listable variants are dropped;
 * qty is clamped to stock and 99 exactly like the checkout path.
 */
export async function priceCouponLines(
  admin: SupabaseClient,
  items: CouponLineInput[],
): Promise<CouponLine[]> {
  if (items.length === 0) return [];
  const variantIds = [...new Set(items.map((i) => i.variant_id))];

  const { data: raw, error } = await admin
    .from("variants")
    .select(`id, price_piastres, sale_price_piastres, sale_starts_at, sale_ends_at, is_active, deleted_at, stock,
             products!inner(id, leaf_category_id, brand_id, vendor_id, leaf:categories(path), status, deleted_at,
               sale_starts_at, sale_ends_at, event_hidden)`)
    .in("id", variantIds);
  if (error) throw new Error(error.message);

  type Row = {
    id: string; price_piastres: number | null; sale_price_piastres: number | null; sale_starts_at: string | null; sale_ends_at: string | null; is_active: boolean; deleted_at: string | null; stock: number;
    products: {
      id: string; leaf_category_id: string; brand_id: string | null; vendor_id: string; leaf: { path: string } | null;
      status: string; deleted_at: string | null; sale_starts_at: string | null;
      sale_ends_at: string | null; event_hidden: boolean;
    };
  };
  const rows = (raw ?? []) as unknown as Row[];
  const byVariant = new Map(rows.map((r) => [r.id, r]));

  // vendor refusal → whole store unlistable (same rule as the storefront)
  const vendorIds = [...new Set(rows.map((r) => r.products.vendor_id))];
  const { data: stores, error: storesError } = await admin.from("v_storefront_stores")
    .select("id, is_listable, can_sell").in("id", vendorIds);
  if (storesError) throw new Error(storesError.message);
  const storeById = new Map((stores ?? []).map((store) => [store.id as string, store]));
  const refused = new Set<string>();
  if (vendorIds.length > 0) {
    const { data: aev } = await admin
      .from("v_active_event_vendors")
      .select("vendor_id, status")
      .in("vendor_id", vendorIds)
      .eq("status", "refused");
    for (const v of (aev ?? []) as Array<{ vendor_id: string }>) refused.add(v.vendor_id);
  }

  // accepted event rates for the vendors/categories involved
  const eventRate = new Map<string, EventRate>();
  if (vendorIds.length > 0) {
    const { data: disc } = await admin
      .from("v_active_event_vendors")
      .select("vendor_id, event_id, status")
      .in("vendor_id", vendorIds)
      .eq("status", "accepted");
    const eventIds = [...new Set(((disc ?? []) as Array<{ event_id: string }>).map((d) => d.event_id))];
    if (eventIds.length > 0) {
      const { data: rates } = await admin
        .from("event_discounts")
        .select("event_id, scope, ref_id, percent, max_discount_piastres")
        .in("event_id", eventIds);
      const accepted = ((disc ?? []) as Array<{ vendor_id: string; event_id: string }>);
      for (const r of rows) {
        const p = r.products;
        const candidates = ((rates ?? []) as Array<{ event_id: string; scope: string; ref_id: string; percent: number; max_discount_piastres: number | null }>)
          .filter((d) =>
            accepted.some((a) => a.vendor_id === p.vendor_id && a.event_id === d.event_id) &&
            ((d.scope === "product" && d.ref_id === p.id) || (d.scope === "category" && categoryWithin(p.leaf_category_id, p.leaf?.path, d.ref_id))))
          .sort((a, b) => ((b.scope === "product" ? 1 : 0) - (a.scope === "product" ? 1 : 0)) || b.percent - a.percent);
        const best = candidates[0];
        if (best) eventRate.set(`${p.id}`, { percent: best.percent, max: best.max_discount_piastres });
      }
    }
  }

  const now = Date.now();
  const lines: CouponLine[] = [];
  for (const item of items) {
    const v = byVariant.get(item.variant_id);
    if (!v || v.products.id !== item.product_id) continue; // mismatched pair → drop
    const p = v.products;
    let unit = variantSalePrice(v, p, now);
    const rate = eventRate.get(p.id);
    if (rate) unit = applyEventDiscount(unit, rate.percent, rate.max);
    const listable =
      p.status === "approved" && p.deleted_at === null && !p.event_hidden &&
      storeById.get(p.vendor_id)?.is_listable === true && storeById.get(p.vendor_id)?.can_sell === true && !refused.has(p.vendor_id) &&
      v.price_piastres !== null && v.is_active && v.deleted_at === null;
    const qty = Math.min(item.qty, v.stock, 99);
    if (!listable || qty <= 0) continue;
    lines.push({
      variant_id: v.id, product_id: p.id, vendor_id: p.vendor_id,
      leaf_category_id: p.leaf_category_id, brand_id: p.brand_id,
      unit_price_piastres: unit, qty,
      on_sale: unit < (v.price_piastres ?? 0),
    });
  }
  return lines;
}

/**
 * COD switch + cap from the admin "Payments" settings card (key `payments`;
 * older installs kept the cap under `checkout`). Mirrors fn_create_order.
 */
export async function loadCodSettings(client: SupabaseClient): Promise<{ enabled: boolean; cap: number; fee: number }> {
  const { data } = await client.from("settings").select("key, value").in("key", ["payments", "checkout"]);
  const rows = (data ?? []) as Array<{ key: string; value: Record<string, unknown> | null }>;
  const pay = rows.find((r) => r.key === "payments")?.value ?? {};
  const legacy = rows.find((r) => r.key === "checkout")?.value ?? {};
  const cap = Number(pay.cod_max_total_piastres ?? legacy.cod_max_total_piastres ?? 500000) || 500000;
  // cash on delivery fee, 10 EGP unless the admin changed it (mirrors fn_create_order)
  const rawFee = Number(pay.cod_fee_piastres ?? 1000);
  const fee = Number.isFinite(rawFee) && rawFee > 0 ? Math.round(rawFee) : 0;
  return { enabled: pay.cod_enabled !== false, cap, fee };
}
