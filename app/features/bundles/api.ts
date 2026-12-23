import type { SupabaseClient } from "@supabase/supabase-js";
import type { TFunction } from "i18next";
import { formatPiastres } from "~/lib/money";
import type { Locale } from "~/lib/i18n/config";

/**
 * Bundles: several products of one store sold together below the total of
 * their current prices. Every price, stock number and state comes from the
 * database functions (migration 20261223000010) — the client only shows them.
 */

export interface BundleVariant {
  id: string;
  stock: number;
  /** price today (sale + event discount), piastres */
  unit: number;
  regular: number;
  label_ar: string | null;
  label_en: string | null;
  color_id: string | null;
  color_ar: string | null;
  color_en: string | null;
  hex: string | null;
  size_key: string | null;
  size_ar: string | null;
  size_en: string | null;
  image?: string | null;
  /** the merchant allows this colour / size inside the bundle */
  allowed?: boolean;
}

export interface BundleItem {
  product_id: string;
  qty: number;
  name_ar: string;
  name_en: string;
  slug_ar: string;
  slug_en: string;
  image?: string;
  /** cheapest allowed choice */
  unit?: number;
  stock: number;
  approved: boolean;
  variants?: BundleVariant[];
}

export type BundleState =
  | "live" | "out" | "paused" | "ended" | "scheduled" | "blocked" | "no_saving"
  | "draft" | "pending" | "changes" | "rejected";

export interface Bundle {
  id: string;
  slug: string;
  name_ar: string;
  name_en: string;
  description: string;
  image_path: string | null;
  images: string[];
  state: BundleState;
  status?: "draft" | "pending" | "approved" | "changes" | "rejected";
  paused?: boolean;
  price: number | null;
  total: number;
  save: number | null;
  total_varies: boolean;
  pieces: number;
  available: number;
  out_products: Array<{ name_ar: string; name_en: string }>;
  needs_choice: boolean;
  single_variants: string[] | null;
  vendor_shipping: boolean;
  starts_at: string | null;
  ends_at: string | null;
  review_note?: string | null;
  submitted_at?: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  sold: number;
  categories: Array<{ id: string; name_ar: string; name_en: string }>;
  items: BundleItem[];
  vendor: { id: string; slug: string; name_ar: string; name_en: string; logo_path: string | null };
}

/** One piece group of a priced bundle line. */
export interface BundlePiece {
  variant_id: string;
  product_id: string;
  /** how many of it in ONE bundle */
  cnt: number;
  /** its share of the bundle price */
  unit: number;
  regular: number;
  stock: number;
  name_ar: string;
  name_en: string;
  slug_ar: string;
  slug_en: string;
  label_ar: string | null;
  label_en: string | null;
  image: string | null;
  leaf_category_id: string;
  brand_id: string | null;
  shipping_mode: "platform" | "vendor";
  is_fragile: boolean;
}

/** One bundle in the cart: which bundle, one variant per piece, and how many. */
export interface BundleLineInput {
  line_id: string;
  bundle_id: string;
  variant_ids: string[];
  qty: number;
}

/** The same line with live details (absent until they load for a guest). */
export interface BundleLine extends BundleLineInput {
  ok?: boolean;
  reason?: string | null;
  price?: number | null;
  total?: number | null;
  available?: number | null;
  pieces?: BundlePiece[] | null;
  slug?: string | null;
  name_ar?: string | null;
  name_en?: string | null;
  count?: number | null;
  vendor?: Bundle["vendor"] | null;
}

/** Arabic / English text with the other language as a fallback. */
export function pick(lang: string, ar: string | null | undefined, en: string | null | undefined): string {
  return (lang === "en" ? en || ar : ar || en) ?? "";
}

/** "275 ج.م." without zero piastres, for badges. */
export function shortMoney(piastres: number, lang: string): string {
  return formatPiastres(piastres, (lang === "en" ? "en" : "ar") as Locale).replace(/\.00(?=\D|$)/, "");
}

export function money(piastres: number, lang: string): string {
  return formatPiastres(piastres, lang === "en" ? "en" : "ar");
}

export function bundleDate(iso: string, lang: string): string {
  return new Date(iso).toLocaleDateString(lang === "en" ? "en-EG" : "ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Cairo" });
}

export function percentOff(price: number, total: number): number {
  return total > 0 ? Math.round(((total - price) / total) * 100) : 0;
}

/** Up to four pictures for the card; repeated pieces repeat their picture. */
export function bundleTiles(b: Pick<Bundle, "image_path" | "items" | "pieces">): { images: string[]; more: number } {
  if (b.image_path) return { images: [b.image_path], more: 0 };
  const all = b.pieces <= 4
    ? b.items.flatMap((i) => Array.from({ length: i.qty }, () => i.image ?? ""))
    : b.items.map((i) => i.image ?? "");
  return { images: all.slice(0, 4), more: Math.max(0, all.length - 4) };
}

export interface Axis { id: string; ar: string; en: string; hex: string | null; stock: number }

/** The colours and sizes that exist in a list of variants, in the store's order. */
export function axesOf(variants: BundleVariant[]): { colors: Axis[]; sizes: Axis[] } {
  const colors = new Map<string, Axis>();
  const sizes = new Map<string, Axis>();
  for (const v of variants) {
    if (v.color_id) {
      const c = colors.get(v.color_id);
      if (c) c.stock += Math.max(0, v.stock);
      else colors.set(v.color_id, { id: v.color_id, ar: v.color_ar ?? "", en: v.color_en ?? "", hex: v.hex, stock: Math.max(0, v.stock) });
    }
    if (v.size_key) {
      const s = sizes.get(v.size_key);
      if (s) s.stock += Math.max(0, v.stock);
      else sizes.set(v.size_key, { id: v.size_key, ar: v.size_ar ?? "", en: v.size_en ?? "", hex: null, stock: Math.max(0, v.stock) });
    }
  }
  return { colors: [...colors.values()], sizes: [...sizes.values()] };
}

/** "رمادي غامق، مقاس L" */
export function variantText(v: Pick<BundleVariant, "color_ar" | "color_en" | "size_ar" | "size_en" | "label_ar" | "label_en">, lang: string, t: TFunction): string {
  const color = pick(lang, v.color_ar, v.color_en);
  const size = pick(lang, v.size_ar, v.size_en);
  if (!color && !size) return pick(lang, v.label_ar, v.label_en);
  return [color, size ? t("bundles.sizeOf", { size }) : ""].filter(Boolean).join(lang === "en" ? ", " : "، ");
}

/** Bundle cards for a listing. A failure hides the section, never the page. */
export async function listBundles(client: SupabaseClient, opts: { vendor?: string; product?: string; limit?: number } = {}): Promise<Bundle[]> {
  const { data, error } = await client.rpc("fn_bundles_public", {
    p_vendor: opts.vendor ?? null, p_product: opts.product ?? null, p_limit: opts.limit ?? 200,
  });
  if (error) {
    console.error("[bundles]", error.message);
    return [];
  }
  return (data ?? []) as Bundle[];
}

export async function wishedBundleIds(client: SupabaseClient, userId: string | null): Promise<string[]> {
  if (!userId) return [];
  const { data } = await client.from("bundle_wishlist").select("bundle_id").eq("user_id", userId).limit(200);
  return ((data ?? []) as Array<{ bundle_id: string }>).map((r) => r.bundle_id);
}

// ---------------------------------------------------------------------------
// Listing filters (URL state, so a filtered page can be shared)
// ---------------------------------------------------------------------------
export const BUNDLE_SORTS = ["top", "save", "low", "high"] as const;
export const BIG_SAVE = 30000;
export interface BundleFilters { cats: string[]; stores: string[]; min: number | null; max: number | null; big: boolean; sort: (typeof BUNDLE_SORTS)[number] }

export function parseBundleFilters(url: URL): BundleFilters {
  const p = url.searchParams;
  const egp = (k: string) => { const n = Number(p.get(k)); return p.get(k) && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null; };
  const sort = p.get("sort") as BundleFilters["sort"];
  return { cats: p.getAll("cat"), stores: p.getAll("store"), min: egp("min"), max: egp("max"), big: p.get("big") === "1", sort: BUNDLE_SORTS.includes(sort) ? sort : "top" };
}

export function filterBundles(rows: Bundle[], f: BundleFilters): Bundle[] {
  const out = rows.filter((b) =>
    (f.cats.length === 0 || b.categories.some((c) => f.cats.includes(c.id))) &&
    (f.stores.length === 0 || f.stores.includes(b.vendor.slug)) &&
    (f.min == null || (b.price ?? 0) >= f.min) && (f.max == null || (b.price ?? 0) <= f.max) &&
    (!f.big || (b.save ?? 0) >= BIG_SAVE));
  const by: Record<string, (a: Bundle, b: Bundle) => number> = {
    save: (a, b) => (b.save ?? 0) - (a.save ?? 0),
    low: (a, b) => (a.price ?? 0) - (b.price ?? 0),
    high: (a, b) => (b.price ?? 0) - (a.price ?? 0),
  };
  return by[f.sort] ? [...out].sort(by[f.sort]) : out;
}

// ---------------------------------------------------------------------------
// Merchant and admin screens
// ---------------------------------------------------------------------------
/** One of the merchant's approved products, offered to a bundle. */
export interface BundleProduct {
  product_id: string;
  name_ar: string;
  name_en: string;
  category_id: string | null;
  category_ar: string | null;
  category_en: string | null;
  image: string | null;
  bundles: number;
  variants: BundleVariant[];
}

export type BundleTab = "all" | "live" | "pending" | "changes" | "draft" | "out";
export const BUNDLE_TABS: BundleTab[] = ["all", "live", "pending", "changes", "draft", "out"];

/** Which tab a bundle sits under. */
export function bundleTab(state: BundleState): Exclude<BundleTab, "all"> {
  if (state === "live" || state === "scheduled" || state === "paused") return "live";
  if (state === "pending" || state === "draft") return state;
  if (state === "changes" || state === "rejected") return "changes";
  return "out";
}

/** Chip colours, from the design. */
export const STATE_TONE: Record<BundleState, string> = {
  live: "bg-success-soft text-success-strong",
  scheduled: "bg-success-soft text-success-strong",
  pending: "bg-warning-soft text-warning-strong",
  changes: "bg-danger-soft text-danger",
  rejected: "bg-danger-soft text-danger",
  draft: "bg-[#eef0f3] text-text-muted",
  paused: "bg-[#eef0f3] text-text-muted",
  out: "bg-text text-white",
  ended: "bg-text text-white",
  blocked: "bg-text text-white",
  no_saving: "bg-text text-white",
};

/** A Cairo calendar day as a moment: its first second, or its last one. */
export function cairoMoment(day: string, end: boolean): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const time = end ? "23:59:59" : "00:00:00";
  for (const offset of ["+02:00", "+03:00"]) {
    const d = new Date(`${day}T${time}${offset}`);
    if (Number.isNaN(d.getTime())) return null;
    if (cairoDay(d.toISOString()) === day && d.toLocaleTimeString("en-GB", { timeZone: "Africa/Cairo" }) === time) return d.toISOString();
  }
  // the hour skipped by summer time
  return new Date(`${day}T${time}+02:00`).toISOString();
}

export function cairoDay(iso: string | null): string {
  return iso ? new Date(iso).toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" }) : "";
}

/** The variants left when the merchant keeps these colours and sizes. */
export function allowedVariants(variants: BundleVariant[], colors: string[], sizes: string[]): BundleVariant[] {
  return variants.filter((v) => (!v.color_id || colors.includes(v.color_id)) && (!v.size_key || sizes.includes(v.size_key)));
}
