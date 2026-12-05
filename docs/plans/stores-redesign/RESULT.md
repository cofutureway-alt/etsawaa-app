# Stores redesign result

## Delivered

- Store approval verifies the current national ID uploads, activates the store, and starts the configured grace period in a single transaction. First activation also requires the seller agreement. Returning an application records the reason for the merchant and allows resubmission. A final decline records the reason and closes onboarding.
- Previously activated stores without an approved ID stay in operation and appear in the ID review queue with the legacy warning. Submissions and resubmissions notify admins and staff with `vendors.review`. The migration enables the admin email route for this event.
- Business verification requires the current commercial register and tax card to be verified. The existing `expire-vendor-grace` job runs on its `10 3 * * *` schedule, sends reminders at 14 and 3 days, and pauses sales when grace expires. Extensions and verification restore the variants tracked by the expiry job. Stores downgraded from verified and selling stores whose past deadline would newly be enforced receive 90 days. Drafts and applications pending first approval have no running grace.
- The stores page has aggregate KPIs, URL filters and sort, paginated rows that become cards on phones, inline summaries, and selected-store actions. WhatsApp, SMS, and email use prefilled Arabic reminders and record each delivery attempt. The server exports all stores or just the selection as an Excel-compatible UTF-8 CSV. **Add store** opens the existing vendor account creation flow. The new merchant completes onboarding before the store enters review.
- Store details show autosaved fields, signed document previews, review decisions, editable grace dates, product and order breakdowns, and a timeline. The five admin registration steps combine the separate contract and submission screens from the seller wizard. Existing editing, level, commission, penalties, suspension, visibility, store-change requests, ads, and seller profile links are available under their permissions.
- Vendor financial reporting requires admin access or `vendors.finance` on the sales manager staff role `role_e6608e8dbb`. SQL and loaders omit sales, order counts, commissions, and related financial summaries from unauthorized responses. CSVs and the linked seller profile follow the same rule.

## Migration order

1. `supabase/migrations/20261206000001_vendor_review_phases.sql` adds the review states, transactional ID approval, approval guards, grace, expiry, reminders, and the existing-data transition.
2. `supabase/migrations/20261206000002_admin_vendor_reporting.sql` grants the finance permission by role slug and adds the reporting, bulk grace, and messaging changes.

Both new migrations use LF line endings.

## Verification

- `npm run typecheck` passed.
- `npm test` passed all 277 tests. The focused PGlite and helper tests also passed after the final migration adjustments. They cover missing IDs, stale uploads, approval and grace, return and resubmission, final decline, business verification, expiry and extension, recipients, finance redaction, and full and selected exports.
- Chromium checked 16 fixture layouts at 375px and 1600px in Arabic and English. The checks covered overflow, desktop column alignment, URL filters, the review queue, inline summaries, reminder submissions, bulk grace, ID return, and date editing.
- The first test run triggered the app's existing `.env` fallback and attempted a read-only REST warm-up against the configured Supabase host. No credentials were printed. Final verification ran from a copy that excluded `.env` files, with Supabase pointed at loopback and temporary files on drive H.
- Migration execution was limited to local PostgreSQL fixtures. Live SMTP and Rasvio delivery and the resulting production data were outside the verification scope.

## Files

| Area | Files |
| --- | --- |
| Store admin | `app/routes/admin/vendors.tsx`, `app/routes/admin/vendors_.$id.tsx`, `app/routes/admin/vendors_.$id.edit.tsx`, `app/components/admin/StoreReviewUI.tsx`, `app/components/admin/VendorStorePanels.tsx`, `app/components/admin/CreateUserDialog.tsx`, `app/components/ui/icons.tsx` |
| Store data and actions | `app/features/admin/vendor-stores.ts`, `app/features/admin/vendor-stores.server.ts`, `app/lib/permissions.ts` |
| Linked admin pages | `app/routes/admin/orders.tsx`, `app/routes/admin/store-changes.tsx`, `app/routes/admin/user-profile.tsx`, `app/features/admin/user-profile.server.ts`, `app/features/admin/user-profile.shared.ts`, `app/components/admin/AdminVerificationPanel.tsx` |
| Merchant and storefront | `app/features/vendor/config.ts`, `app/features/vendor/onboarding/useOnboarding.ts`, `app/layouts/vendor.tsx`, `app/routes/vendor/dashboard.tsx`, `app/routes/vendor/onboarding.tsx`, `app/routes/vendor/verification.tsx`, `app/routes/api/upload.ts`, `app/features/storefront/api.ts`, `app/routes/store.tsx` |
| Localization and messaging | `app/lib/i18n/ar.ts`, `app/lib/i18n/en.ts`, `app/features/notifications/format.ts`, `app/lib/messaging/catalog.ts`, `app/lib/email/catalog.ts` |
| Database | `supabase/migrations/20261206000001_vendor_review_phases.sql`, `supabase/migrations/20261206000002_admin_vendor_reporting.sql` |
| Tests and handoff | `tests/vendor-stores-redesign.test.ts`, `package.json`, `docs/plans/stores-redesign/RESULT.md` |

## Local implementation commits

- `a8d8a63` Require ID approval before stores can sell
- `49e8a03` Add permissioned store reporting and regression tests
- `11d4467` Merge store filters, cards, export and reminders into the directory
- `981a41c` Extend store details with onboarding and verification controls
- `97b7ffe` Protect stores newly covered by the grace expiry job
- `171fa20` Complete inline store summaries and review compatibility
