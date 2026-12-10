/**
 * Colour shades (makeup) — shared constants. A category with `uses_shades`
 * (or under one) lets a colour hold several shades; each shade is a
 * product-scoped option of the global `color_shade` axis (migration
 * 20261210000001_color_shades.sql, plans/shades-and-simple-products.md).
 */

/** attribute_defs.code of the global shade axis */
export const SHADE_AXIS_CODE = "color_shade";

/**
 * Free-text specs that said "shade name / code" before shades existed. While a
 * category uses shades they are hidden from the seller form and the product
 * page (the shade itself carries its number and name); switching shades off
 * shows them again.
 */
export const SHADE_SPEC_CODES: readonly string[] = [
  "shade_name_or_code",
  "shade",
  "tint_or_shade",
  "color_or_design_code",
  "hair_color_or_shade_code",
];

/** "#AABBCC" (the DB stores upper-case hex) */
export function isShadeHex(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value.trim());
}
