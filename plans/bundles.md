# Bundles (الباندلز) - build plan and progress log

Owner approved 2026-12-23: build everything, match the design closely, publish live overnight without asking.
Resume times: 11:21 and 16:22 (Cairo) if the usage limit stops the work.

- Design files + screenshots: E:/etsawaa-fix/bundles-design (`*.dc.html`, `shots/*.png`; `python body.py 0 <Name>` prints a short version).
- Live DB SQL helper: `bash /e/etsawaa-fix/tools/q.sh < file.sql` (read/apply on live). Migrations are applied by hand, then `bash deploy/deploy.sh`.

## Owner rules
- Existing products of one store only; at least 2 pieces; same product may be in several bundles, and repeated in one (qty).
- Bundle price must be lower than the total at current prices (cheapest allowed choices). Enforced on the server.
- The merchant picks the allowed variants per product; the shopper picks a variant for EVERY piece.
- Admin approval: approve / ask for changes / reject. End date optional. A sold-out product makes it "غير متوفر".
- Shown on: /bundles (main menu), home, store page, product page, cart. Word is "باندل", never "باقة". No emoji.

## Architecture
- `bundles`, `bundle_items` (product, qty, position), `bundle_item_variants` (allowed variants), `cart_bundles` (qty + one variant per piece).
- An order stores one `order_items` row per piece group with its share of the bundle price, so stock, commission,
  refunds and vendor orders keep working unchanged. New columns on order_items: bundle_id, bundle_line, bundle_name_ar/en, bundle_qty, regular_unit_piastres.
- Charged price = least(bundle price, current total of the chosen pieces). No event discount on top. Bundle lines count as on_sale for coupons.

## Progress
- [x] DB migration 20261223000010_bundles.sql applied live 2026-12-23 (test: E:/etsawaa-fix/bundles-design/dry.sh)
- [x] Seller: list, products selection bar, editor
- [x] Buyer: listing, detail, home, store, product, cart drawer/cart/checkout
- [x] Admin: list + review
- [x] Order pages/emails/documents show the bundle name
- [x] Tests, typecheck, lint, visual check desktop + mobile
- [ ] Commit, push, deploy, live check, memory + app session note
