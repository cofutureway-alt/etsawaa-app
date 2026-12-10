# Shades, simple products, and the admin edit reason

Status: plan approved for writing on 2026-12-10, after the owner approved the Claude Design canvas
"درجات الألوان والمنتج البسيط — اتسوء" (https://claude.ai/artifact/MaMGQAsp58mzHDsMaMbB3M).
The canvas is the visual source of truth. Its numbered blue marks (1–13) are referenced below as [M1]…[M13].

## Goals

1. **Makeup shades.** A product can have several colours, and each colour can have several shades.
   Each shade has its own number, name (ar/en), exact hex, price, sale, stock, SKU and images.
   Shades are switched on per category by the admin, so no other product type changes.
2. **Simple vs. options product.** The seller picks the product type explicitly. Switching from simple to
   options carries every value the seller typed into the first option.
3. **Step order.** Basics → Classification & media → **Price & stock** → Specifications → Shipping & review.
4. **Admin edit reason.** Remove the sticky reason bar. The reason and the save button live at the end of the last step only.

## What exists today (verified 2026-12-10)

- Wizard: `app/features/products/components/product-wizard.tsx`, with its steps under `wizard/`.
  - `STEP_KEYS` order is basics, classification, attributes, children, shipping.
  - Step 4 (`children-step.tsx`) already has a hidden "base offer" (`isBaseOffer` in `children.ts`): one group with no colour and one variant with no size. This is the simple product. The seller reaches options by clicking "إضافة منتج فرعي".
  - Admin mode has a sticky bar with the reason textarea and the save button (`product-wizard.tsx` ~L709).
- DB model: `products` → `variant_groups` (one child = one colour, with price/sale/sale window/sort/media) → `variants` (size/RAM row with stock/SKU).
  - `variants.option_ids` is a uuid[] of `attribute_options`.
  - `variants.option_key` is the sorted ids joined with `,`. It is unique per product among live rows (`variants_product_option_key_live`).
- `fn_save_children(p_product_id, p_children)` writes groups and variants.
  - It raises `duplicate_color` when two groups share a `color_option_id`.
  - It raises `mixed_options` when colour or size is set on some rows but not all.
  - SKU = prefix + colour code + size code + RAM code.
- Labels:
  - `variants.option_label_ar/en` and `order_items.option_label_ar/en` are computed columns that call `fn_option_key_label(option_key, lang)`.
  - That function joins `attribute_options` without filtering `deleted_at`, so old orders keep their labels. Order is colour 0, size 1, memory 2, others 3.
- Storefront:
  - `app/features/storefront/api.ts` derives `axes` from the variants' option rows.
  - `app/components/catalog/BuyBox.tsx` renders the axes in the order colour → size → memory and filters out impossible combinations.
  - Group images switch per picked colour.
  - Cards come from `v_storefront_products.colors` (distinct `variant_groups.color_option_id`, up to 4 shown in `ProductCard.tsx`).
- `attribute_options` columns: id, attribute_id, code, label_ar, label_en, color_hex, image_path, sort, deleted_at, created_at, size_type_id, is_custom, created_by.
- Shade data today is a free-text spec. `shade_name_or_code` is linked to 20 categories and `shade` to 5; about 30 categories have a shade-like text spec. Vendors work around this by creating one product per shade ("… درجة 107").

## Design decisions

- **A shade is a product-scoped attribute option on a new global axis attribute** (`code = 'shade'` is taken by a text spec, so use `code = 'color_shade'`).
  - Type `color`, `is_variant_axis = true`, `is_filterable = false`.
  - Shade options carry a new `attribute_options.product_id` (null for every existing option).
  - `code` holds the shade number as typed (e.g. `102`). `label_ar`/`label_en` hold the name. `color_hex` holds the exact colour.
  - Why: the shade then goes into `option_ids`/`option_key` like colour and size do. The unique key, cart, checkout, order labels, returns, `?v=` deep links and the BuyBox availability logic keep working with no parallel model.
  - The colour stays in `option_ids` too, so the colour filter on listings keeps working.
- **One `variant_groups` row = one shade** when shades are on.
  - Add `variant_groups.shade_option_id uuid null references attribute_options(id)`.
  - `color_option_id` is the colour family (from the existing global colour list).
  - The duplicate rule becomes "unique (color_option_id, shade_option_id)" for shade categories. Non-shade categories keep "one group per colour".
- **Category switch:** `categories.uses_shades boolean not null default false`.
  - It is effective for a leaf when the leaf or any ancestor has it on (use `path`).
  - Add helper `fn_category_uses_shades(p_leaf uuid) returns boolean` (stable, security definer not needed).
- **Product type is derived, not stored:** simple = `isBaseOffer(children)`. The wizard keeps the chosen type in local state. A brand-new product starts as simple. No DB column.
- **Shade-like text specs are hidden, not deleted**, while shades are on.
  - Keep one shared list in a single module, e.g. `SHADE_SPEC_CODES = ['shade_name_or_code','shade','tint_or_shade','color_or_design_code','hair_color_or_shade_code']`.
  - Filter them out of the wizard template and the product page specs when the leaf uses shades. Switching shades off shows them again.
- Arabic UI copy is simple standard Arabic (no colloquial). No emoji. Lucide-style icons only.

## Phases

Ship each phase on its own. Run `npm run typecheck`, `npm test` and a production build before each deploy.

### Phase 1 — Admin edit reason in the last step [M13]

- Admin mode (`mode === "admin"`) in `product-wizard.tsx`:
  - Delete the sticky bar.
  - Steps 1–4 show only Back/Next.
  - Step 5 (Shipping & review) ends with:
    - a short summary card: product type, number of options, price range, total stock;
    - a bordered block with the reason textarea, the hint, and the "حفظ التعديلات" button. Use the existing `saveAdmin` and validation (5–500 chars).
- Admin mode stepper is clickable to any step, so an admin can jump to step 5 and save.
  - Seller mode: only completed steps are clickable.
  - Add an optional `onSelect` prop to `components/ui/Stepper.tsx`. When it is set, render buttons; keep the current markup otherwise.
- Acceptance: on a 390 px screen nothing is pinned to the bottom, and the reason appears once, on step 5 only.

### Phase 2 — Step order + explicit product type + conversion [M7][M8][M10]

- Reorder `STEP_KEYS`: basics, classification, children, attributes, shipping.
  - Rename the children step label to "السعر والمخزون" (reuse `children.baseTitle`; retire `productWizard.steps.children` in ar/en).
  - Update every step-number reference: `validateStep` targets, the size-chart condition (`step === 4`), `saveChildren` on leaving the children step, and the restored-draft step.
  - The restored step comes from local storage. Bump its storage key so old drafts start at step 1 instead of landing on the wrong step.
- Top of the children step: two radio cards, "منتج بسيط" and "منتج بخيارات", as in the canvas. They replace the current "إضافة منتج فرعي" entry point.
  - **Simple:** the existing base-offer block, laid out as price, sale price, stock, SKU, sale start, sale end. Add the hint "صور المنتج تُضاف من خطوة «التصنيف والوسائط»".
  - **Simple → options:** confirm dialog "تحويل إلى منتج بخيارات؟". It lists what moves: price, sale and window, stock, SKU, the product images count.
    - On confirm, the base child becomes the first option. Keep its id, price, sale, window, stock, SKU and images.
    - Colour/size/shade fields start empty and are marked required. Nothing is deleted.
  - **Options → simple:** confirm dialog "الرجوع إلى منتج بسيط؟".
    - Keep the first child's first row: price, stock, SKU, images. Drop colour, size and shade.
    - Delete the other children on save. The dialog says so when there is more than one.
- Validation:
  - Simple needs price and stock.
  - Options needs at least one complete child (existing `childProblems`).
- Acceptance: simple → options → simple round-trips without losing price, stock, SKU or images. Autosave stores the same rows as before for an untouched simple product.

### Phase 3 — Shades: database + admin + wizard [M9][M10][M11][M12]

**Migration** (one file, own begin/commit; dry-run with rollback per the migration-dry-run note):

1. `alter table categories add column uses_shades boolean not null default false;`
2. `alter table attribute_options add column product_id uuid null references products(id) on delete cascade;`
   - Add an index on `(product_id) where product_id is not null`.
   - Add a unique index on `(attribute_id, product_id, lower(code)) where product_id is not null and deleted_at is null`.
3. Insert the global axis def `color_shade`: type `color`, `is_variant_axis` true, `is_filterable` false, labels "الدرجة" / "Shade".
   - It is never linked through `category_attributes`. The category switch drives it.
4. `alter table variant_groups add column shade_option_id uuid null references attribute_options(id);`
5. `fn_category_uses_shades(p_leaf uuid)`.
6. `fn_option_key_label`:
   - order colour 0, `color_shade` 1, size 2, memory 3, others 4;
   - for `color_shade` options render `code || ' ' || label` (e.g. "102 أحمر ناري").
7. `fn_save_children`. Children JSON gains `shade: {option_id?, code, name_ar, name_en, hex}`.
   - When the product's leaf uses shades:
     - upsert the product-scoped option (`attribute_id = color_shade`, `product_id = p_product_id`, `is_custom = true`, `created_by = auth.uid()`);
     - set `variant_groups.shade_option_id`;
     - add the shade option id to every row's `option_ids`.
   - Shade number is required and unique per product. Name is required (ar). Hex must match `^#[0-9A-Fa-f]{6}$`.
   - Duplicate rule: unique `(color_option_id, shade_option_id)`. Keep `duplicate_color` for non-shade leaves.
   - `mixed_options` also covers shades: if one child has a shade, all must.
   - SKU = prefix + colour code + shade code + size code, e.g. `TMC-VLV-RED-102`.
   - Soft-delete shade options of removed groups. Labels still resolve because the label function ignores `deleted_at`.
   - Leaves without shades ignore any `shade` key.
8. `v_storefront_products`:
   - `colors` returns the shade options (id, hex = shade hex, labels "102 أحمر ناري", image = group's first image) ordered by group sort, when the product has shades;
   - add `shade_count int`;
   - add `has_price_range boolean` (min ≠ max live price).
9. `fn_clone_product`: duplicate the product-scoped shade options and remap `shade_option_id` and `option_ids`.
10. Grants and RLS:
    - anyone can read product-scoped options of live products, like other options;
    - only `fn_save_children` (security definer) writes them;
    - the admin dictionary pages filter `product_id is null`.
11. Check that `fn_search_products` resolves the shade option labels and codes, so "102" or "أحمر ناري" finds the product. Extend it if not.

**Admin** — `app/routes/admin/catalog/attributes.tsx`, leaf view [M11][M12]:
- New block "اختيارات المنتج في هذا القسم" with:
  - the colour axis state (read-only);
  - a switch "درجات الألوان" (new intent `shades_toggle` → update `categories.uses_shades`);
  - the size type state (read-only, link to size types).
- When shades are on, list the shade-like text specs linked to this leaf as struck through, with "مخفية من فورم التاجر لأن الدرجات مفعّلة في هذا القسم".
- Show the inherited state when an ancestor has it on ("مفعّلة من القسم الأعلى: مكياج الشفاه").
- Every dictionary list on that page filters `product_id is null`.

**Wizard** — children step when the leaf uses shades [M9]:
- `loadTemplate` / the `template` intent also return `usesShades`. Hide `SHADE_SPEC_CODES` from the specs step when it is true.
- Info strip: "هذا القسم يستخدم درجات الألوان…".
- Desktop:
  - Table grouped by colour family. Group header: swatch, name, count, "+ إضافة درجة".
  - Columns: shade swatch (opens the device colour picker; defaults to the family hex), number, name (ar; en in a second line or popover), price (empty = base price), sale price, stock, SKU, images, delete.
  - Buttons "+ إضافة درجة لنفس اللون" and "+ إضافة لون آخر". The second reuses `ColorPicker` with the existing global colours.
  - Shades do not create global colours. The "custom colour" link stays only for non-shade leaves.
- Mobile (≤640 px): one card per shade.
  - The card being edited is open, with swatch, number, name, 2×2 grid of price/sale/stock/SKU, and images.
  - The others collapse to one line ("102 · أحمر ناري — 120 ج.م. · المخزون 8 · 3 صور" + "تعديل").
- `childrenPayload` and `childrenFromLoader` carry the `shade` object. `loadChildren` selects `shade_option_id` plus the option's code, labels and hex.
- `childProblems` messages: missing colour, missing number, missing name, duplicate number.
- Admin product review page (`app/routes/admin/product-review.tsx`) shows the shade swatch, number and name per child.

### Phase 4 — Storefront [M1]–[M6]

- `storefront/api.ts`: the `color_shade` axis arrives through the existing axis derivation. Groups expose `shade_option_id`.
- `BuyBox.tsx`, when a `color_shade` axis exists:
  - **Colour row** becomes filter chips: "الكل" plus each colour with its count, as in the canvas. Picking a chip selects the first in-stock shade of that colour. "الكل" clears the colour pick.
  - **Selected line:** shade swatch + "الدرجة: 102 · أحمر ناري" + "رقم الدرجة 102".
  - **Shade grid:** 40 px circles (44 px on mobile, 6 per row), number under each. Selected ring 2 px white + 4 px action. Out of stock: 45% opacity with a white diagonal line; still selectable to show "نفدت هذه الدرجة — اختر درجة أخرى".
  - Show all shades, never "+N".
  - Price box, stock line and add-to-cart follow the selected shade. Gallery images switch by `shade_option_id` (fallback to colour, then product).
- `ProductDetails.tsx`: hide `SHADE_SPEC_CODES` rows when the product has shades. Add the row "الدرجة المختارة".
- `ProductCard.tsx`:
  - when `shade_count > 0`, show up to 5 shade dots plus "N درجة";
  - prefix "من" when `has_price_range`;
  - the button reads "اختر الدرجة";
  - simple products keep today's card.
- Cart, checkout, order pages, vendor orders, returns: labels come from `fn_option_key_label` automatically. Verify each screen shows "أحمر · 102 أحمر ناري".
- Compare page: show the selected/first shade label where colour is shown today.

### Phase 5 — QA checklist (before each deploy)

- Non-shade leaf, e.g. a T-shirt with colour + size: create, edit and buy exactly as before. The duplicate colour is still blocked.
- Shade leaf:
  - 2 colours × 3 shades, with different prices, one out of stock;
  - card, product page, deep link `?v=`, cart, checkout, order detail, vendor order, return request.
- Simple → options → simple conversion with autosave and reload.
- Admin edits a shade product: reason on step 5, stepper jump, notification to the seller.
- Clone a shade product: options are duplicated, not shared.
- Search by shade number and name.
- Old orders whose options were later deleted still show labels.
- Screens at 390 px and desktop, Arabic and English.

## Out of scope (ask the owner later)

- Merging existing one-product-per-shade listings into one product (could be an admin merge tool).
- Shade finder, skin-tone photos, try-on.

## Rules for the implementer

- No `.env` or secrets in output. No SQL against production. No deploy. Work on a branch.
- Keep the current visual system (`app/styles/tokens.css`, Cairo, flat colours, no gradients except the existing multicolour swatch).
- Reuse existing components (`SelectMenu`, `ColorPicker`, `Input`, `Button`, `Stepper`, dialogs). No new UI libraries.
- Add unit tests for `children.ts` conversion helpers and the shade payload, and SQL tests or a dry-run script for `fn_save_children` shade rules.
