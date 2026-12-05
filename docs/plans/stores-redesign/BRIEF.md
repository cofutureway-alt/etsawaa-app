# Admin stores redesign: two-phase vendor review (brief for Codex)

Project: `H:\z etsawaa\01-Main-Website` (React Router v7 + self-hosted Supabase). Branch: `main`. The last commit (cd623d8) is an
unrelated security remediation; do not revert or rewrite it.

**This is a MERGE into the existing admin, not a rebuild.** Keep every existing capability of `app/routes/admin/vendors.tsx`,
`app/routes/admin/vendors_.$id.tsx` and `vendors_.$id.edit.tsx` (edit, ban/unban, hide/unhide, penalty, documents review,
level/commission, store-change requests, everything). Reorganize and extend them; do not delete features.

The owner approved the design in `docs/plans/stores-redesign/`:
- `Main.dc.html` = the stores list page. `StorePage.dc.html` = the store detail page. `Statuses.dc.html` = the status model.
- These are design mockups (HTML + a small JS class with sample data). Read the markup and the `renderVals()` logic to get layout,
  wording and behaviour. Reproduce the look with the site's own components/tokens (`app/styles/tokens.css`, Cairo, brand red
  `#be0404`), lucide icons, no emoji. All Arabic UI text goes in `app/lib/i18n/ar.ts` + `en.ts` in simple standard Arabic.

## Hard rules
- Never read or print `.env*`, keys or tokens. No deploy, no SSH, no SQL against production. New migrations only
  (`supabase/migrations/2026120600000N_*.sql`); never edit existing migration files. Write `.sql`/`.sh` with LF line endings.
- Commit your work on `main` in small commits with clear messages. Do not push.
- Run `npm run typecheck` and the existing test suite (`npm test`), and add tests for new logic.

## 1. Phase 1 — a store sells only after its national ID is approved (the main bug)
Today `fn_admin_review_vendor(approve)` activates a store without checking the national ID document, and several staff accounts
approved stores within minutes while the ID was still pending or missing.
- New/updated SQL: approving a vendor must approve its latest `vendor_documents` row of type `national_id` in the same transaction
  and set the vendor `active`. Refuse approval if there is no national ID document. One button = accept ID + activate.
- Three decisions with a reason (reason required for 2 and 3):
  1. approve (ID verified, store active, grace for phase 2 starts now: `grace_started_at=now()`, `grace_until=now()+grace days setting`),
  2. return for edits (existing `rejected` status = «أُعيد للتعديل»; the ID doc becomes rejected with the reason; the vendor
     sees the reason in onboarding and can resubmit, which puts them back in the review queue),
  3. final reject (add a new vendor status value `declined` if needed; merchant sees a message and cannot resubmit; check every
     place that switches on vendor status — storefront, vendor layout/onboarding, admin — so `declined` is handled).
- Keep using the `vendors.review` permission (admins always allowed).
- Notification: `vendor.submitted` must reach admins AND staff who have `vendors.review` (check `app/lib/messaging/catalog.ts`
  and the dispatcher; it currently reaches admins only in practice). Also an email to the admins.
- Existing active stores whose national ID is not verified (7 in production) are NOT suspended automatically. In the list and
  store page they get a clear warning «فُعّل بدون بطاقة مقبولة» and appear under the «بانتظار مراجعة البطاقة» filter so the
  owner can review them with the same three buttons (approve keeps it active).

## 2. Phase 2 — «موثّق» means commercial register + tax card only
- Verification (`verification_status`) is about `commercial_register` and `tax_card` documents only, not the national ID.
  `fn_admin_verify_vendor` must require both documents verified.
- Migration for existing data: stores currently `verified` without verified CR + tax card become `unverified` with a fresh grace
  (`grace_until = now() + 90 days`) so NO store stops selling because of this change. Verify what happens at grace expiry today
  (cron/job/check) and make sure the migration cannot trigger it. Drafts never have a running grace.
- Admin can edit `grace_until` at any time from the store page (date input, +30, +90, save). Add an RPC
  `fn_admin_set_vendor_grace(p_vendor_id, p_until)` guarded by `vendors.verify` (or reuse one if it exists), audited.

## 3. Stores list page (`/admin/vendors`) — see `Main.dc.html`
- KPI cards on top (all stores, awaiting your review, selling now, incomplete registration, products published, and — finance
  only — sales and our commission). Clicking a card applies its filter.
- Alert bar when stores await ID review, with «ابدأ المراجعة».
- Filters instead of tabs: stage chips (الكل / بانتظار مراجعة البطاقة / يبيع الآن / تسجيل غير مكتمل / أُعيد للتعديل / موقوف /
  مرفوض), search (name, slug, governorate, owner phone/email), verification select (موثّق / لم يوثّق / تنتهي مهلته خلال 30 يومًا /
  انتهت المهلة), governorate, activity (has sales / no published products / products awaiting review), sort (newest, oldest,
  most sales, most commission, most orders, most published products, nearest grace end). Filters live in the URL query.
- Rows (CSS grid, not a wide table): store (logo/initial, name links to the store page, governorate), stage + note
  (draft: «توقف عند «<step>» (3 من 5)»), phase-2 column («غير موثّق · لم يرفع المستندات · تنتهي المهلة <date> · متبقي N يومًا»
  with a bar; expired in red), products as «57 منشور» + «3 مسودة · 1 تنتظر المراجعة» (never «0 من 0»), orders, sales, our
  commission, registration date, actions.
- Actions per row: «لمحة» (expands an inline summary under the row, no side panel) and one primary button that changes with the
  stage: «راجع البطاقة» / «تذكير بالإكمال» / «تذكير بالتوثيق» / «التفاصيل» → opens the store page.
- Reminder = three channels, each its own button: WhatsApp, SMS (both through the existing Rasvio integration in
  `app/lib/messaging/*`), and Email from our address (existing email sender in `app/lib/email/*`). Prefilled Arabic text per
  reminder type (complete registration / upload CR+tax card before <date>). Log every send. Used in the row, the store page and
  the bulk bar.
- Bulk bar on multi-select: send reminder (3 channels), extend grace, export selected.
- «تصدير القائمة» exports ALL vendors (not just the visible page/filter) as CSV with UTF-8 BOM (Excel Arabic). Server-side.
  Financial columns only for users allowed to see finance (below).
- Pagination or "load more" if needed; queries must be aggregated server-side (no N+1).
- Fully responsive: on phones the grid becomes cards (name, stage, phase-2 line, products, numbers, the two buttons); filters
  collapse into a sheet/accordion; the KPI cards wrap; nothing scrolls sideways except where intentional. Test at 375px.

## 4. Store detail page (`/admin/vendors/:id`) — see `StorePage.dc.html`
Extend the existing page (keep its current sections/actions):
- Header: logo, name, stage badge, governorate, registration date, contact (call / WhatsApp), edit, open storefront when live.
- Number cards: published products (with draft / pending counts), completed orders, sales, our commission (+ % of sales),
  registration steps «x من 5».
- Registration: the 5 onboarding steps (labels from `vendorOnboarding.steps.*`) with every field marked «مكتمل» or «ناقص»,
  read from the autosaved draft (`fn_vendor_autosave` data on `vendors` + `vendor_documents`), the step they stopped at, last
  autosave time (`updated_at`). Show what was filled (store name, slug, categories, logo, banner, description, welcome message,
  personal data, ID card, CR, tax card, contract). For drafts: the 3 reminder buttons.
- National ID review panel: front/back images (signed URLs from the private bucket, click to enlarge), uploaded date, status,
  and the three decisions with preset reasons + free text. Highlighted when awaiting review.
- Phase 2 panel: CR + tax card status (view/approve/reject when uploaded), grace start/end, days left bar, editable end date.
- Products and orders by status with links to the existing admin product/order lists filtered by this vendor.
- Timeline (registration events, submissions, decisions, grace changes, first order) from existing data/audit log.
- Commission & level card; sensitive actions (hide from search, penalty, suspend) grouped separately, each asks for a reason.

## 5. Finance visibility — sales, orders count, commission, profit
Sales amounts, order counts, our commission/profit must be visible ONLY to admins (`role='admin'`) and to staff whose staff role
is «مدير المبيعات» (`roles.slug = 'role_e6608e8dbb'`). Implement as a new permission key `vendors.finance` (add to
`app/lib/permissions.ts` catalog with an Arabic label, and grant it to that role in a migration by slug; admins pass
automatically). Enforce in the LOADER and in SQL/RPC results (do not send the numbers to unauthorized users and hide them in UI);
the CSV export and KPI cards follow the same rule. Product counts stay visible to everyone with `vendors.view`.

## 6. Done means
- Typecheck + tests pass; new tests cover: approve refuses without ID, approve verifies ID + activates + starts grace, return/reject
  set the right states, verify requires CR+tax, grace RPC permission, finance fields absent for a staff user without
  `vendors.finance`, export includes all vendors.
- Write `docs/plans/stores-redesign/RESULT.md`: what changed, file list, migrations in apply order, anything not done.
