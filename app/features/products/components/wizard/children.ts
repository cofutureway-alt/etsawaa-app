import { egpToPiastres, piastresToEgp } from "~/lib/money";
import { isShadeHex } from "~/features/products/shades";

/**
 * Child products (variant_groups) in the seller wizard — pure state helpers.
 * A child = one colour + price + discount window + images, with one stock
 * row per selected size (stock is per size). Saved through fn_save_children.
 */

export interface ChildSize {
  /** "" when the product type has no size axis (one plain stock row) */
  size_option_id: string;
  stock: string;
  /** the saved stock this page last saw for the row (the server refuses to overwrite a stock it has not seen) */
  original_stock?: number;
  /** the colour + size + RAM that original_stock belongs to: another colour is another saved row */
  saved_for?: string;
  sku: string | null;
  /** the seller typed this SKU: send it (empty = back to the generated one); untouched rows keep theirs */
  skuEdited?: boolean;
  /** phones / computers: the row's RAM ("" = none) */
  ram_option_id?: string;
  /** a row's own price / sale price ("" = the variant's) — phones: each storage + RAM has its
   *  price; pack sizes and clothing sizes may too (150 mL and 250 mL cost differently) */
  price?: string;
  sale_price?: string;
}

/**
 * How a variant's rows are entered. "sizes": pick several sizes, one shared
 * price (clothing, pack sizes). "config": phones / computers — each row is a
 * configuration (storage + RAM) with its own price, sale price and stock.
 */
export interface VariantMode {
  config: boolean;
  hasRam: boolean;
  /** the category uses colour shades (makeup): every option is colour + shade */
  shades?: boolean;
}
export const SIZES_MODE: VariantMode = { config: false, hasRam: false };

/** A child's shade (shade categories only): number, names and exact colour. */
export interface ShadeDraft {
  code: string;
  name_ar: string;
  name_en: string;
  /** "#RRGGBB" */
  hex: string;
}

export interface ChildDraft {
  /** stable client key (React lists) */
  key: string;
  id: string | null;
  color_option_id: string;
  sizes: ChildSize[];
  price: string;
  sale_price: string;
  /** datetime-local strings ("2026-11-30T23:59") */
  sale_starts_at: string;
  sale_ends_at: string;
  images: string[];
  /** shade categories: the shade this child sells (null elsewhere) */
  shade?: ShadeDraft | null;
}

/** Loader shape: one variant_groups row with its media and live variants. */
export interface LoaderChild {
  id: string;
  color_option_id: string | null;
  price_piastres: number | null;
  sale_price_piastres: number | null;
  sale_starts_at: string | null;
  sale_ends_at: string | null;
  images: string[];
  shade?: { code: string | null; name_ar: string | null; name_en: string | null; hex: string | null } | null;
  sizes: Array<{ size_option_id: string | null; stock: number; sku: string | null; ram_option_id?: string | null; price_piastres?: number | null; sale_price_piastres?: number | null }>;
}

export interface SizeOption {
  option_id: string;
  label_ar: string;
  label_en: string;
  size_type_id: string;
  type_name_ar: string;
  type_name_en: string;
  /** option code — pack sizes are `wt_<grams>g` (weight) and `vol_<ml>ml` (volume) */
  code?: string;
}

/** spec attributes that say whether a consumable is solid or liquid */
const FORM_ATTRS = ["detergent_form", "cleaner_form", "formulation", "product_form"];
const SOLID_FORMS = new Set(["powder", "tablets", "tablet", "pods", "sheets", "bar", "capsule", "stick", "balm"]);
const LIQUID_FORMS = new Set(["liquid", "gel", "spray", "foam", "lotion", "oil", "serum", "mousse"]);

/**
 * Pack sizes that fit the product's form: a powder / tablets is sold by weight
 * (g, kg) and a liquid / gel by volume (mL, L). Without a form chosen — or for
 * clothing / shoe sizes — every size is offered.
 */
export function packSizesForForm(
  sizes: SizeOption[],
  template: Array<{ id: string; code: string; options: Array<{ id: string; code?: string }> }>,
  attributes: Record<string, { option_id: string } | undefined>,
): SizeOption[] {
  let form: string | undefined;
  for (const attr of template) {
    if (!FORM_ATTRS.includes(attr.code)) continue;
    const chosen = attributes[attr.id]?.option_id;
    form = attr.options.find((o) => o.id === chosen)?.code;
    if (form) break;
  }
  if (!form) return sizes;
  if (SOLID_FORMS.has(form)) return sizes.filter((s) => !s.code?.startsWith("vol_"));
  if (LIQUID_FORMS.has(form)) return sizes.filter((s) => !s.code?.startsWith("wt_"));
  return sizes;
}

/** One saved child as fn_save_children returns it (same order as it was sent). */
export interface SavedChild {
  id: string;
  sizes: Array<{ size_option_id: string | null; ram_option_id?: string | null; sku: string | null; stock: number }>;
}

/** Saved stock by colour + shade + size + RAM: what this page knows of the live rows. */
export type StockBook = Map<string, number>;

type RowOwner = Pick<ChildDraft, "id" | "color_option_id" | "shade">;
type RowOptions = Pick<ChildSize, "size_option_id" | "ram_option_id">;

/** The names one row can be found by. A saved shade keeps its row when its number changes, a new one is matched by number. */
function rowKeys(c: RowOwner, s: RowOptions): string[] {
  const shades = c.shade ? [...(c.id ? [`g:${c.id}`] : []), `s:${c.shade.code.trim().toLowerCase()}`] : [""];
  return shades.map((shade) => [c.color_option_id, shade, s.size_option_id, s.ram_option_id ?? ""].join("|"));
}

/** The saved stocks of a list that came from the server. */
export function stockBook(children: ChildDraft[]): StockBook {
  const book: StockBook = new Map();
  for (const c of children) for (const s of c.sizes) {
    if (s.original_stock !== undefined) for (const key of rowKeys(c, s)) book.set(key, s.original_stock);
  }
  return book;
}

/** The stock the seller's number replaces — undefined when the page knows no live row for these options. */
function seenStock(c: ChildDraft, s: ChildSize, book?: StockBook): number | undefined {
  const keys = rowKeys(c, s);
  if (s.original_stock !== undefined && (s.saved_for === undefined || s.saved_for === keys[0])) return s.original_stock;
  for (const key of keys) if (book?.has(key)) return book.get(key);
  return undefined;
}

/**
 * After a save: give the children on screen their ids, SKUs and saved stocks.
 * `sent` is the list that was sent — the seller may have added, removed or
 * changed children while it was on its way, so they are matched by key.
 */
export function adoptSaved(current: ChildDraft[], sent: ChildDraft[], saved: SavedChild[]): { children: ChildDraft[]; book: StockBook } {
  const rowOf = (group: SavedChild, s: RowOptions) => group.sizes.find((r) => (r.size_option_id ?? "") === s.size_option_id
    && (r.ram_option_id ?? "") === (s.ram_option_id ?? ""));
  const book: StockBook = new Map();
  const bySent = new Map<string, { draft: ChildDraft; group: SavedChild }>();
  sent.forEach((c, i) => {
    const group = saved[i];
    if (!group) return;
    const draft = { ...c, id: group.id };
    bySent.set(c.key, { draft, group });
    for (const s of c.sizes) {
      const row = rowOf(group, s);
      if (row) for (const key of rowKeys(draft, s)) book.set(key, row.stock);
    }
  });
  const children = current.map((child) => {
    const match = bySent.get(child.key);
    if (!match) return child;
    return {
      ...child,
      id: match.group.id,
      sizes: child.sizes.map((size) => {
        const row = rowOf(match.group, size);
        if (!row) return size;
        const before = match.draft.sizes.find((s) => s.size_option_id === size.size_option_id && (s.ram_option_id ?? "") === (size.ram_option_id ?? ""));
        // an SKU typed while the save was on its way stays
        const typedSince = size.skuEdited && (size.sku ?? "") !== (before?.sku ?? "");
        return { ...size, original_stock: row.stock, saved_for: rowKeys(match.draft, size)[0], sku: typedSince ? size.sku : row.sku ?? size.sku };
      }),
    };
  });
  return { children, book };
}

let seq = 0;
export const newKey = () => `c${Date.now().toString(36)}${(seq++).toString(36)}`;

/** ISO → value for <input type="datetime-local"> in the viewer's zone. */
export function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Colour and size are OPTIONAL: a child without sizes keeps one plain stock
// row (size_option_id ""), so a simple product (e.g. detergent) is just price + stock.
export function emptyChild(_hasSize: boolean, colorId = ""): ChildDraft {
  return {
    key: newKey(), id: null, color_option_id: colorId,
    sizes: [{ size_option_id: "", stock: "0", sku: null }],
    price: "", sale_price: "", sale_starts_at: "", sale_ends_at: "", images: [],
  };
}

function shadeFromLoader(c: LoaderChild): ShadeDraft | null {
  return c.shade
    ? { code: c.shade.code ?? "", name_ar: c.shade.name_ar ?? "", name_en: c.shade.name_en ?? "", hex: c.shade.hex ?? "#000000" }
    : null;
}

export function childrenFromLoader(children: LoaderChild[], _hasSize: boolean): ChildDraft[] {
  return children.map((c) => ({
    key: newKey(),
    id: c.id,
    color_option_id: c.color_option_id ?? "",
    sizes: c.sizes.length > 0
      ? c.sizes.map((s) => {
          // a row priced apart from its variant keeps its own price (and its own discount)
          const own = s.price_piastres != null && s.price_piastres !== c.price_piastres;
          const ownSale = own || (s.price_piastres != null && (s.sale_price_piastres ?? null) !== (c.sale_price_piastres ?? null));
          return {
            size_option_id: s.size_option_id ?? "", stock: String(s.stock), original_stock: s.stock, sku: s.sku,
            saved_for: rowKeys({ id: c.id, color_option_id: c.color_option_id ?? "", shade: shadeFromLoader(c) },
              { size_option_id: s.size_option_id ?? "", ram_option_id: s.ram_option_id ?? "" })[0],
            ram_option_id: s.ram_option_id ?? "",
            price: own ? piastresToEgp(s.price_piastres ?? null) : "",
            sale_price: ownSale ? piastresToEgp(s.sale_price_piastres ?? null) : "",
          };
        })
      : [{ size_option_id: "", stock: "0", sku: null }],
    price: piastresToEgp(c.price_piastres),
    sale_price: piastresToEgp(c.sale_price_piastres),
    sale_starts_at: toLocalInput(c.sale_starts_at),
    sale_ends_at: toLocalInput(c.sale_ends_at),
    images: c.images,
    shade: shadeFromLoader(c),
  }));
}

/** A row's price: its own when typed, else the variant's. */
export function rowPrice(c: Pick<ChildDraft, "price">, s: ChildSize): string {
  return s.price?.trim() ? s.price : c.price;
}

/** Lowest price a variant is sold at (its rows' own prices count) — 0 when none is set. */
export function lowestPrice(c: ChildDraft): number {
  const all = c.sizes.map((s) => egpToPiastres(rowPrice(c, s)) ?? 0).filter((n) => n > 0);
  return all.length ? Math.min(...all) : 0;
}

/** Every row of the variant carries its own price, so the variant's price may stay empty. */
export function allRowsPriced(c: ChildDraft): boolean {
  return c.sizes.length > 0 && c.sizes.every((s) => Boolean(s.price?.trim()));
}

export function childrenPayload(children: ChildDraft[], book?: StockBook) {
  return children.map((c) => ({
    id: c.id,
    color_option_id: c.color_option_id || null,
    // every size priced on its own: the variant stands at its lowest price
    price_piastres: egpToPiastres(c.price) || (allRowsPriced(c) ? lowestPrice(c) || null : null),
    // (no price of its own = no discount of its own: each size carries its discount)
    sale_price_piastres: c.sale_price.trim() && c.price.trim() ? egpToPiastres(c.sale_price) : null,
    sale_starts_at: c.sale_starts_at ? new Date(c.sale_starts_at).toISOString() : null,
    sale_ends_at: c.sale_ends_at ? new Date(c.sale_ends_at).toISOString() : null,
    images: c.images,
    ...(c.shade ? { shade: { code: c.shade.code.trim(), name_ar: c.shade.name_ar.trim(), name_en: c.shade.name_en.trim(), hex: c.shade.hex.trim().toUpperCase() } } : {}),
    sizes: c.sizes.map((s) => ({ s, seen: seenStock(c, s, book) })).map(({ s, seen }) => ({
      size_option_id: s.size_option_id || null,
      ram_option_id: s.ram_option_id || null,
      stock: Math.max(0, Math.trunc(Number(s.stock)) || 0),
      ...(seen !== undefined ? { original_stock: seen } : {}),
      ...(s.skuEdited ? { sku: (s.sku ?? "").trim() } : {}),
      // only rows priced on their own send a price: their own price (or the
      // variant's, when only their discount is their own) and their own discount
      ...(s.price?.trim() || s.sale_price?.trim() ? {
        price_piastres: egpToPiastres(rowPrice(c, s)),
        sale_price_piastres: s.sale_price?.trim() ? egpToPiastres(s.sale_price) : null,
      } : {}),
    })),
  }));
}

/** A child with no colour and no size: just price + stock (a product without variants). */
export function isPlainChild(c: ChildDraft): boolean {
  return !c.color_option_id && c.sizes.every((s) => !s.size_option_id);
}

/**
 * "No variants" mode: nothing added yet, or exactly one child. The base offer
 * is one group whose sizes are rows, so one colour with several sizes is still
 * a product without sub-products.
 */
export function isBaseOffer(children: ChildDraft[]): boolean {
  return children.length <= 1;
}

/**
 * A new variant starts with the previous variant's price, sale price and sale
 * window (the seller edits them if this one differs); colour, sizes and stock
 * start empty.
 */
export function nextVariant(children: ChildDraft[], hasSize: boolean): ChildDraft {
  const prev = children[children.length - 1];
  const fresh = emptyChild(hasSize);
  return prev
    ? { ...fresh, price: prev.price, sale_price: prev.sale_price, sale_starts_at: prev.sale_starts_at, sale_ends_at: prev.sale_ends_at }
    : fresh;
}

/**
 * What the size axis means for this product type, for its wording: clothing
 * sizes, pack sizes (g / mL) or capacities (storage, RAM + storage).
 */
export function sizeAxisKind(sizes: Array<Pick<SizeOption, "code">>): "size" | "pack" | "storage" {
  if (sizes.length === 0) return "size";
  if (sizes.every((s) => /^(st|rs)_/.test(s.code ?? ""))) return "storage";
  if (sizes.every((s) => /^(wt|vol)_/.test(s.code ?? ""))) return "pack";
  return "size";
}

/** "Add variant": the base offer (if filled) becomes variant 1 and a new variant follows (inheriting its prices). */
export function addVariant(children: ChildDraft[], hasSize: boolean): ChildDraft[] {
  const base = children[0];
  const baseHasData = Boolean(base && (base.color_option_id || base.price.trim() || base.images.length
    || base.sizes.some((s) => s.size_option_id || s.ram_option_id || Number(s.stock) > 0)));
  if (children.length === 0 || (children.length === 1 && !baseHasData)) return [nextVariant(children, hasSize)];
  return [...children, nextVariant(children, hasSize)];
}

/** Per-child problems (translation keys) — empty array = the child is complete. */
/** A new configuration row: the previous row's price and sale price, no storage / RAM yet. */
export function nextConfigRow(rows: ChildSize[], fallbackPrice = "", fallbackSale = ""): ChildSize {
  const prev = rows[rows.length - 1];
  return {
    size_option_id: "", ram_option_id: "", stock: "0", sku: null,
    price: prev?.price || fallbackPrice, sale_price: prev?.sale_price ?? fallbackSale,
  };
}

export function childProblems(c: ChildDraft, all: ChildDraft[], hasColor: boolean, hasSize: boolean, mode: VariantMode = SIZES_MODE): string[] {
  const out: string[] = [];
  // A product without variants (one plain row) needs only price + stock. Once
  // it HAS variants, every variant must carry the options its category uses:
  // a colour (when the category has colours) and its sizes (when it has sizes).
  const variantMode = !isBaseOffer(all);
  // colour is optional on the base offer; its size axis too, unless the rows
  // are configurations (storage + RAM) or several sizes are offered — then
  // every row must name its size so none is saved blank
  const needColor = variantMode && hasColor;
  const needSize = hasSize && (variantMode || mode.config || c.sizes.length > 1);
  if (needColor && !c.color_option_id) out.push("children.err.color");
  if (needSize && c.sizes.some((s) => !s.size_option_id)) out.push("children.err.sizes");
  // a shade is checked once the product has options (or this child already carries one)
  if (mode.shades && (variantMode || c.shade)) {
    // shade categories: colour + shade number + name + exact colour, numbers never repeat
    if (!c.color_option_id && !out.includes("children.err.color")) out.push("children.err.color");
    if (!c.shade?.code.trim()) out.push("children.err.shadeCode");
    if (!c.shade?.name_ar.trim()) out.push("children.err.shadeName");
    if (c.shade && !isShadeHex(c.shade.hex)) out.push("children.err.shadeHex");
    const code = c.shade?.code.trim().toLowerCase();
    if (code && all.some((o) => o.key !== c.key && o.shade?.code.trim().toLowerCase() === code)) out.push("children.err.shadeTaken");
  } else if (c.color_option_id && all.some((o) => o.key !== c.key && o.color_option_id === c.color_option_id)) {
    // one colour = one variant (its sizes are rows inside it)
    out.push("children.err.colorTaken");
  }
  if (mode.config) {
    // configuration rows: each has its own price (+ sale), storage and RAM, never twice the same
    if (mode.hasRam && c.sizes.some((s) => !s.ram_option_id)) out.push("children.err.ram");
    if (c.sizes.some((s) => !egpToPiastres(s.price ?? ""))) out.push("children.err.rowPrice");
    if (c.sizes.some((s) => {
      if (!s.sale_price?.trim()) return false;
      const p = egpToPiastres(s.price ?? ""), sale = egpToPiastres(s.sale_price);
      return !sale || (p != null && sale >= p);
    })) out.push("children.err.sale");
    const combos = c.sizes.map((s) => `${s.size_option_id}|${s.ram_option_id ?? ""}`);
    if (new Set(combos).size !== combos.length) out.push("children.err.rowDuplicate");
  } else {
    // the variant's price may stay empty only when every size has its own
    const price = egpToPiastres(c.price);
    if (c.price.trim() ? !price : !allRowsPriced(c)) out.push("children.err.price");
    if (c.sale_price.trim() && price) {
      const sale = egpToPiastres(c.sale_price);
      if (!sale || sale >= price) out.push("children.err.sale");
    }
    // a size's own price, and its own discount below the price it sells at
    if (c.sizes.some((s) => s.price?.trim() && !egpToPiastres(s.price))) out.push("children.err.sizePrice");
    if (c.sizes.some((s) => {
      if (!s.sale_price?.trim()) return false;
      const p = egpToPiastres(rowPrice(c, s)), sale = egpToPiastres(s.sale_price);
      return !sale || (p != null && sale >= p);
    }) && !out.includes("children.err.sale")) out.push("children.err.sale");
  }
  if (c.sale_starts_at && c.sale_ends_at && new Date(c.sale_ends_at) <= new Date(c.sale_starts_at)) out.push("children.err.window");
  if (c.sizes.some((s) => !/^\d+$/.test(s.stock.trim()))) out.push("children.err.stock");
  // a variant without colour / size can't be picked once another variant has
  // one (its stock would show while it can never be bought): all or none
  const anyColor = all.some((o) => Boolean(o.color_option_id));
  const anySize = all.some((o) => o.sizes.some((s) => Boolean(s.size_option_id)));
  if (!needColor && anyColor && !c.color_option_id) out.push("children.err.colorMixed");
  if (!needSize && anySize && c.sizes.some((s) => !s.size_option_id)) out.push("children.err.sizeMixed");
  // the same colour may have several children, but never the same size twice
  // (configuration rows are checked per storage + RAM above)
  const clash = !mode.config && !mode.shades && all.some((o) => o.key !== c.key && o.color_option_id === c.color_option_id
    && o.sizes.some((s) => c.sizes.some((m) => m.size_option_id === s.size_option_id)));
  if (clash) out.push("children.err.duplicate");
  return out;
}
