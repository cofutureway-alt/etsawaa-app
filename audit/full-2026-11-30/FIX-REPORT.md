# Audit fix report — 2026-11-30

All 21 findings are fixed on `audit-fixes-2026-11-30`, created from `main`. Changes are committed locally in finding-specific commits or closely related groups. No push, merge, deployment, SSH session, production database connection, or request to the production web/API origins was made. No environment files or credential files were read. The pre-existing change to this folder's `.gitignore` is preserved and excluded from the fix commits.

## Verification boundary

`scripts/test-audit-fixes-db.mjs` starts the prescribed native PostgreSQL binaries on `127.0.0.1:55462`, with trust authentication and its disposable data directory under this audit's `tmp/pg`. It refuses an occupied port and checks `data_directory` before loading anything. The server is stopped and its data removed in `finally`.

The runner loads the complete supplied `prod-schema.sql`, including its 330 functions and original policies and ACLs, then applies all 13 new migrations in filename order **twice**. It rejects CR line endings and missing transaction boundaries. Existing migrations and the snapshot are unchanged.

Local bootstrap/workarounds, also documented in the runner:

- Create the dump's roles, including `anon`, `authenticated`, `service_role` with `BYPASSRLS`, `supabase_storage_admin`, `dashboard_user`, and `supabase_admin`.
- Supply minimal `auth.users`/`auth.sessions` tables and `auth.uid()`, `auth.role()`, and `auth.jwt()` backed by synthetic `request.jwt.claims`.
- Install real local `pg_trgm` and `pgcrypto` extensions. The schema-scoped snapshot omits their extension declarations.
- Remove only psql's `restrict`/`unrestrict` metacommands and the duplicate `CREATE SCHEMA public` statement when sending the snapshot through the local wire driver.
- Reuse the already installed `pg` driver beside the prescribed embedded PostgreSQL installation; no package download is needed.

Application scenarios use `SET LOCAL ROLE authenticated` and synthetic claims for the appropriate buyer, seller, moderator, administrator, or blocked account. Anon and service-only boundaries are tested as those actual roles. PostgreSQL's RLS, ACLs, triggers, functions, stock, money, and transaction locks are real. Seeds and independent trigger-isolation checks use the fixture owner explicitly; the latter roll back and are not presented as authenticated authorization proofs.

Checkout, guest pricing, and tags call the actual application helpers through a small SQL adapter. It adapts PostgREST's relational JSON shape only. A separate catalog check examines effective authenticated EXECUTE privileges and finds no unguarded exposed definer mutations.

`scripts/audit-local-only.cjs` blocks sensitive-file reads and external socket connections during verification. `TEMP` and `TMP` point to this audit's temporary directory. Vite's transient configuration directory was redirected there during verification and restored afterward. Npm checks used loopback URLs and synthetic placeholder configuration.

## Per-finding changes and evidence

Migration numbers below refer to the ordered list in the next section. DB test names begin with their finding ID in `scripts/test-audit-fixes-scenarios.mjs`; TypeScript tests are in `tests/full-audit-fixes.test.ts` and included in `npm test`.

### C-01 — Buyer checkout

- **Changed:** migration 01 extends the existing `v_storefront_stores` projection with `can_sell`, using a narrowly granted boolean helper. `app/features/checkout/pricing.server.ts` removes the private vendor inner join and reads names/sellability through that projection. Raw vendor grants remain private.
- **Proof:** `C-01 no-store buyer: app quote and order succeed; raw vendors invisible and anon order refused` — PASS. A buyer with no store/permissions sees one sellable cart line, quotes 10,100 piastres, and creates the order. Raw vendor SELECT returns zero rows; anon order creation is denied. The real-role test also caught and resolved an initial helper EXECUTE privilege problem.
- **Remaining:** no implementation work. Browser/gateway smoke checks are listed below.

### C-02 — Coupon order creation and allocation

- **Changed:** migration 02 replaces the snapshot's order/coupon bodies. Both product-allocation scope calls now receive the coupon UUID. Companion product discounts use their own scope; commission allocation uses the same exclusions, reduced commission basis, per-line rounding and total cap in preview and placement. Fixed discounts cannot exceed the eligible subtotal.
- **Proof:** `C-02 fixed/percent/scoped/exclusion/capped commission/companion: quote=order; invalid/ineligible refused` — PASS. All five coupon fixtures place orders; saved discount/total equal the actual application quote. Foreign scoped lines receive zero discount. Invalid and ineligible coupons are refused.
- **Remaining:** none in the requested fix.

### C-03 — Review mutation privileges

- **Changed:** migration 03 grants only review rating/title/body/media/status UPDATE plus DELETE, preserving owner/moderator RLS. Migration 07 also enforces active-profile mutation policy.
- **Proof:** `C-03 own review edit/delete and moderation succeed; foreign mutations and privileged column refused` — PASS. Buyer edit/delete and separately permissioned staff publication succeed. Another seller's edit/delete has no effect; changing `customer_id` is denied.
- **Remaining:** none.

### C-04 — Privileged vendor insertion

- **Changed:** migration 04 revokes authenticated whole-table INSERT and adds a BEFORE INSERT trigger resetting verification, level, commission, publishing, merchandising and suspension fields to safe draft defaults unless the caller has the trusted administrative permission or service role. `fn_vendor_autosave` remains the draft creation path.
- **Proof:** `C-04 autosave safe draft; direct insert refused; independent insert safety trigger resets privilege fields` — PASS. Authenticated autosave creates a safe draft; direct privileged INSERT is denied. A separate rolled-back fixture-owner insertion with user claims independently verifies the trigger resets unsafe fields.
- **Remaining:** none.

### C-05 — NULL authorization and validation

- **Changed:** migrations 05/07 repair the four unsafe owner/actor checks and lock transition targets. The whole snapshot's `own_vendor_id()` references and negative boolean checks were reviewed. Existing equality predicates in WHERE/EXISTS already fail closed; functions that already reject absent vendors retain those checks. Additional fixes make product submission ownership null-safe and make missing leaf-validation flags reject in `fn_save_product` and `fn_submit_product`. `fn_store_private_preview` also uses distinct ownership comparison. Replaced bodies derive from the supplied snapshot, preserving earlier focused fixes when migration 07 adds the active-actor assertion.
- **Proof:** `C-05 no-store buyer, foreign seller, blocked JWT: four RPCs refused; own operations succeed` — PASS. All three negative identities are rejected by all four operations against usable target states. Owner fulfillment, status advance, shipping request and withdrawal cancellation succeed. These negatives would expose the original NULL bypass rather than merely encounter an unrelated invalid transition.
- **Remaining:** none.

### H-01 — Admin vendor edits

- **Changed:** migration 06 adds `fn_admin_edit_vendor`, checked by `vendors.edit`, with an explicit field allowlist and not-found result. `app/routes/admin/vendors_.$id.edit.tsx` uses it and treats unsuccessful/zero-target results as failures. The timestamp remains trigger-owned.
- **Proof:** `H-01 admin vendor edits succeed; buyer/foreign/blocked, privileged patch and stale id refused` — PASS. Featured/social edits succeed for admin. Unauthorized users, verification-field injection and an unknown vendor ID fail.
- **Remaining:** no implementation work; UI save feedback can be smoke-tested after deployment.

### H-02 — Onboarding submission state

- **Changed:** migrations 06/07 lock the vendor and require draft/pending/rejected status inside `fn_vendor_onboard`. `app/features/vendor/onboarding/server.ts` enforces the same submission gate. `useOnboarding.ts` and both locale dictionaries explain the locked state.
- **Proof:** `H-02 draft onboarding succeeds; active, suspended and no-store/blocked submissions refused` — PASS. A valid draft with both ID sides submits; active/suspended stores with ID evidence cannot use onboarding as a profile-edit bypass. No-store and blocked callers also fail.
- **Remaining:** none.

### H-03 — Blocked accounts

- **Changed:** `app/lib/auth/guards.ts` refuses blocked viewers. Migration 07 adds a shared current-profile assertion to exposed mutation entrypoints and restrictive INSERT/UPDATE/DELETE policies on public tables. Order and variant-save assertions are included in their focused migrations 02/10. Read-only operations retain their existing rules.
- **Proof:** `H-03 active buyer order/profile write succeeds; blocked JWT order/cart/autosave/profile mutations refused` and the catalog audit — PASS. TypeScript test `H-03 getViewer returns an active viewer and rejects a blocked profile with an outstanding session` — PASS.
- **Remaining:** none in account enforcement; real Auth token/session behavior remains a post-deploy smoke check.

### H-04 — Scanner bypass

- **Changed:** migration 08 revokes direct anon/authenticated final-object INSERT/UPDATE and direct contact-message INSERT. Scanned writes use server storage in `app/routes/api/upload.ts`, `app/features/media/server-api.ts`, and `app/features/auth/google-profile.server.ts`. `app/routes/api/contact-upload.ts` signs only quarantine paths. `app/routes/contact.tsx` scans and promotes to fresh final inbox paths before inserting a message; a quarantine token cannot overwrite a final object.
- **Proof:** `H-04 service writes all upload buckets/contact messages; anon/authenticated final INSERT/UPDATE bypass refused` — PASS. TypeScript test `H-04 scanned library uploads use server storage for image/video/document; infected uploads never reach storage` — PASS. A local clamd-protocol emulator and intercepted Storage transport exercise clean image/video/PDF library uploads, avatar/refund image endpoints, review media, KYC documents, and contact promotion. Storage writes carry only the synthetic server credential. Infected library/contact submissions produce no final upload or message. Logo/banner/product images share the exercised library path.
- **Remaining:** no code work. Actual gateway bucket configuration and the installed scanner require the manual live checks below; no external scanner/storage service was contacted.

### H-05 — Verified evidence integrity

- **Changed:** migration 08 adds restrictive storage UPDATE/DELETE policies checking verified `vendor_documents` references, including bucket and path. Direct UPDATE is additionally revoked by H-04.
- **Proof:** `H-05 owner can remove unused documents; verified evidence deletion/overwrite and foreign deletion refused` — PASS. Unused owned objects remain removable. Verified and foreign objects cannot be deleted. A separate rolled-back temporary UPDATE grant proves the restrictive policy still blocks verified-object overwrite independently of H-04's revoked privilege. The Storage API deletion GUC is used in tests, so its generic direct-SQL deletion safeguard does not mask the policy proof.
- **Remaining:** none.

### H-06 — Private media references

- **Changed:** migration 08 changes the snapshot's `fn_media_usage` to invoker security. `app/features/media/server-api.ts` calls it through the caller client, so existing table ACLs/RLS govern every reference.
- **Proof:** `H-06 caller RLS: own and admin references visible; foreign private profile/draft product labels hidden` — PASS. Owner/admin references remain useful; buyers and other sellers receive no private labels; anon cannot execute. The TypeScript caller-client/error-propagation test also passes.
- **Remaining:** none.

### H-07 — Atomic phone codes

- **Changed:** migration 09 provides service-only issuance/verification RPCs. Issuance serializes by phone, enforces cooldown/budgets and closes older codes. Verification locks the row, increments wrong attempts and consumes a correct code atomically. `app/lib/messaging/otp.server.ts` calls them; `app/routes/auth/forgot.tsx` also rate-limits reset-code verification.
- **Proof:** `H-07 atomic OTP: one concurrent correct consumer, five counted guesses, issuance budget; user roles denied` — PASS. Eight correct concurrent checks yield exactly one success; twelve wrong checks count exactly five attempts. Concurrent issuance yields one code; cooldown, three-per-ten-minute and ten-per-day budgets reject excess issuance. Authenticated/anon direct verification and authenticated issuance are denied. TypeScript tests verify RPC use and fail-closed errors.
- **Remaining:** none in code/atomicity; provider delivery remains a manual sandbox check.

### H-08 — Transition races

- **Changed:** migrations 05/07 lock the parent order before the vendor group, and lock withdrawal rows before decisions. Stock restoration rechecks current status. Whole-order admin cancellation skips already-cancelled groups, preventing restoration again after an earlier group cancellation.
- **Proof:** `H-08 cancellation race restores stock once; approve/cancel withdrawals has one winner; foreign actors refused` — PASS. Four concurrent group cancellations restore one unit once; buyer whole-order cancellation racing admin group cancellation also restores once. Cancelling the remainder of a partially cancelled order preserves the first group's stock. Withdrawal approve/cancel has one winner and a refund only for a cancelled result. Foreign decision access is refused.
- **Remaining:** none.

### H-09 — Stale variant stock

- **Changed:** migration 10 compares `original_stock` under the inventory row lock and raises `stock_conflict` on stale/missing baselines for existing variants. Wizard `children.ts` sends the loaded baseline; `product-wizard.tsx` adopts successful baselines and shows the localized conflict even for an autosave. Fresh stock adjustments retain existing behavior.
- **Proof:** `H-09 purchase between editor load/save: stale seller/admin writes refused; fresh save and owner adjustment succeed` — PASS. An actual buyer purchase occurs between load and save. Seller/admin stale writes fail without restoring sold stock; a foreign seller fails; fresh seller/admin saves succeed. The TypeScript payload-baseline regression passes.
- **Remaining:** none.

### H-10 — Variant discount dates

- **Changed:** `app/features/checkout/pricing.server.ts` uses variant-first start/end fallback matching SQL. `app/routes/api/cart.ts` uses the same authoritative pricing helper for guest lines, including event rules and sellability.
- **Proof:** `H-10 variant expired/future/active windows: buyer and guest quotes equal SQL order totals; unavailable variant excluded` — PASS. All three windows agree with saved SQL order totals; an inactive variant is excluded. TypeScript tests also cover exact end boundaries, independent fallback, missing product dates and lower-price selection.
- **Remaining:** none.

### M-01 — Wizard tags

- **Changed:** `app/features/products/wizard-loader.server.ts` orders by `name_ar`, then `id`, and surfaces query errors.
- **Proof:** `M-01 real-role tag ordering returns catalogue; deleted tag excluded` — PASS using the actual loader helper against role-scoped SQL. The TypeScript test verifies ordering and the error path instead of silently returning an empty catalogue.
- **Remaining:** none.

### M-02 — Default addresses

- **Changed:** migration 11 adds transactional `fn_save_address`, serializes per user, validates/locks existing targets before clearing defaults, and enforces one default with a partial unique index. It deterministically repairs historical duplicate defaults. `app/routes/account/addresses.tsx` uses this operation for both saves and default changes and checks its result.
- **Proof:** `M-02 atomic default/save: own success; foreign/stale/invalid writes preserve prior default; concurrent invariant` — PASS. Valid saves succeed; stale/foreign IDs and failed inserts preserve the prior default. Concurrent setters leave exactly one default. Blocked callers fail.
- **Remaining:** none.

### M-03 — Financial reporting

- **Changed:** migration 12 adds permission-checked server aggregates. `app/routes/admin/reports.tsx` uses one 30-day UTC calendar window for its period figures/daily series; commission uses earned ledger entries from delivered live groups, excluding cancelled and fully/partially refunded orders. `app/routes/admin/withdrawals.tsx` uses complete server totals, explicitly labelled all-time. New text is in both locale dictionaries.
- **Proof:** `M-03 server reports: earned live period ledger only, 30 daily points, all-row withdrawal totals; non-admin denied` — PASS. Earned commission is included; old/test/refunded entries are excluded. The daily series has exactly 30 points. Adding 1,100 withdrawal requests changes the server totals by exactly 1,100, independent of page size. Buyers, sellers, narrow staff and blocked users cannot run the aggregate RPCs.
- **Remaining:** none in aggregation; compare live operational records manually after deployment.

### M-04 — Notification retries

- **Changed:** migration 13 separates successful send time from a claim token/lease, adds five-attempt backoff and five-minute stale-claim recovery, and rejects obsolete completions. `app/lib/email/notify-worker.server.ts` uses the queue RPCs and a `try/finally` running guard. Email retries preserve the existing single text-message attempt rather than duplicating SMS/WhatsApp.
- **Proof:** `M-04 leases: service success, backoff, stale reclaim, old-token rejection and five-attempt bound; user claim denied` — PASS. TypeScript tests verify overlapping ticks and that two failed email attempts cause only one text-message attempt.
- **Remaining:** no code work. Delivery is at least once: a crash after provider acceptance but before completion can resend after lease expiry. Actual provider interruption/recovery should be checked in a sandbox.

### M-05 — Bulk printing

- **Changed:** `app/routes/order-print.tsx` uses `app/lib/map-concurrent.ts` with a limit of four, preserving input order and each document's existing authorization/render/log path.
- **Proof:** TypeScript test `M-05 bounded parallel map preserves order, caps in-flight renders and rejects failures` — PASS. Measured in-flight work reaches the configured test limit without exceeding it; ordered results are preserved. A refused render rejects the batch and invalid concurrency is rejected.
- **Remaining:** no implementation work. Browser print composition and real large-batch latency are manual checks; no production timing claim is made.

### M-06 — Video proxy

- **Changed:** `app/lib/media-cache.server.ts` streams video/large responses, forwards Range/If-Range and cancellation, and retains upstream 206/416/range headers. Warmup buffers only known small images and cancels video/unknown-size responses. `app/routes/api/media.ts` returns the streamed response.
- **Proof:** TypeScript tests `M-06 video Range proxy streams without buffering and forwards cancellation, If-Range, 206 and 416` and `M-06 warmup cancels video/unknown-size objects instead of reading whole bodies` — PASS. The upstream video `arrayBuffer()` deliberately throws if called; the proxy still streams the requested bytes. Forbidden upstream responses are rejected and warmup cancels video bodies.
- **Remaining:** no implementation work. Storage/CDN range behavior and browser seeking remain manual checks.

## Ordered new migrations

Apply all of these, in order, before running the matching application release. Coordinate the old worker/upload paths during that release; the earlier application cannot use the newly restricted direct-upload path. This report performs no production action.

1. `supabase/migrations/20261201000001_audit_checkout_projection.sql`
2. `supabase/migrations/20261201000002_audit_coupon_allocation.sql`
3. `supabase/migrations/20261201000003_audit_review_privileges.sql`
4. `supabase/migrations/20261201000004_audit_vendor_insert.sql`
5. `supabase/migrations/20261201000005_audit_ownership_and_locks.sql`
6. `supabase/migrations/20261201000006_audit_vendor_admin_onboarding.sql`
7. `supabase/migrations/20261201000007_audit_blocked_mutations.sql`
8. `supabase/migrations/20261201000008_audit_scanned_storage.sql`
9. `supabase/migrations/20261201000009_audit_atomic_phone_codes.sql`
10. `supabase/migrations/20261201000010_audit_stock_conflicts.sql`
11. `supabase/migrations/20261201000011_audit_atomic_addresses.sql`
12. `supabase/migrations/20261201000012_audit_financial_aggregates.sql`
13. `supabase/migrations/20261201000013_audit_notification_retry.sql`

Every file uses LF, is wrapped in `begin; ... commit;`, and passed both applications to the full local snapshot. No existing migration was edited.

## Final command output summary

All required commands passed against the completed changes:

```text
node scripts/test-audit-fixes-db.mjs                  exit 0
PASS full production public/storage schema loaded (330 functions; original RLS/ACLs)
PASS migration pass 1: 13 migrations
PASS migration pass 2: 13 migrations
PASS catalog audit: no unguarded authenticated definer mutations
DB audit scenarios: 19 passed, 0 failed

npm test                                            exit 0
tests 259; pass 259; fail 0; cancelled 0; skipped 0; todo 0

npm run typecheck                                   exit 0
react-router typegen && tsc

npm run build                                       exit 0
Client and server builds completed.
Server build: built in 8.36s
postbuild: fix-build-paths: 1 file(s) normalized
```

The 259 tests include 12 new TypeScript regressions. The build emitted nonfatal bundle/import/annotation warnings. `git diff --check` passed. The disposable database and the entire audit `tmp/` folder were removed after recording these results; the original Vite temporary-directory location was restored. Only the pre-existing audit `.gitignore` edit remains outside the committed fixes.

## Manual live checks after an independently authorized deployment

1. Refresh the PostgREST schema cache and exercise checkout as a plain buyer with no store: another seller's cart item, scoped/fixed/percentage/commission/companion coupons, variant sale boundaries, guest peek, and matching final totals.
2. Edit/delete an owned review; moderate with only review permission. Confirm another buyer/seller is refused. Save admin store featured/social fields and verify a stale target produces failure feedback.
3. Submit a draft with both ID sides; reject active/suspended onboarding submissions. Retest outstanding blocked JWTs on protected mutations and direct RPCs.
4. Confirm bucket existence, visibility, MIME/size limits and quarantine lifecycle. Exercise avatar and Google avatar, logo/banner, product images/video, PDF/KYC, contact and review media. Verify clean promotion, infected/scanner-unavailable rejection, denied direct final writes, and verified evidence overwrite/delete refusal. The schema-only snapshot cannot establish bucket row configuration.
5. In an isolated provider sandbox, race OTP requests, attempt reuse/exhaustion, cancel orders, approve/cancel withdrawals and buy while a variant editor is open. Confirm one stock/ledger effect and clear stock-conflict feedback.
6. Compare the 30-day UTC report and earned commission with live ledger samples, including old/test/cancelled/refunded orders; verify all-time withdrawal totals independently of the displayed 200 rows.
7. Interrupt the notification worker and simulate transient provider failure. Confirm retry backoff, stale-lease recovery, final failed visibility and successful send timestamps; confirm email retries do not repeat text delivery.
8. Print a large authorized batch and include an unauthorized order; verify order/copy/log accounting and RTL/mobile print layout. Seek through a large public video and inspect 206, 416, Content-Range, request cancellation and bounded server memory through the actual reverse proxy/CDN.

These are integration/configuration checks, not claims of production execution. Local tests use synthetic identities, an SQL shape adapter and intercepted Storage/provider transports; they do not run the production Auth, PostgREST, Storage gateway, malware engine, SMTP, payment provider, CDN or browser.
