# Journey, authorization and performance coverage

This is a static trace of the checkout and supplied production schema. Expected validation/provider failures below are **not** additional findings. Findings are counted only in REPORT.md. Each SQL reference uses original `prod-schema.sql` line numbers. Runtime UI, deliveries and provider behavior were not exercised.

## Seller

| Step | Trace / authority | Failure paths and audit result |
|---|---|---|
| Sign up / upgrade from customer | `routes/auth/register.tsx:51`, `features/auth/verified-signup.server.ts:11`, `routes/vendor/onboarding.tsx:34` | Signup schema, current terms version, phone duplication and provider errors surface. Email code completion can promote vendor intent; ordinary customers can enter onboarding. Provider email/phone delivery and Auth triggers outside the public dump need live testing. C-04 exposes an alternative unsafe direct draft INSERT. |
| 1. Store details, categories, slug, logo/banner | `features/vendor/onboarding/useOnboarding.ts:199`, `server.ts:123`, `fn_vendor_autosave` S:11144 | Required names/categories are client-validated; drafts are autosaved through authenticated definer RPC and owned by `auth.uid()`. Slug uniqueness/FKs can reject a save; UI shows generic save failure. Media-library paths are caller scoped. Scanner/storage outage can block logo/banner uploads. Bucket configuration is unavailable. |
| 2. Contact/address | `useOnboarding.ts:211`, `server.ts:131`, `fn_vendor_onboard` S:11696 | Client validates details; submit checks governorate/area relationship. Inactive-area filtering is applied in the loader, but data races with catalog changes still require a user-facing retry. RPC rejects invalid area/category casts. H-02 applies if submission is used after activation. |
| 3. ID front/back | `routes/vendor/onboarding.tsx:127`, `features/vendor/id-sides.ts:49`, `onboarding/server.ts:139`, `routes/api/upload.ts:131` | Server submit checks both sides, upload reads file signatures, validates MIME and size, scans, converts and stores position 1/2. Snapshot grant now includes position; draft vendor passes row policy. DB RPC only checks existence of a national-ID row (S:11672 and 11714); do not assume the route's stronger two-side requirement is independently enforced by SQL. H-04/H-05 undermine the final object boundary. |
| 4. Optional commercial/tax documents | `routes/vendor/onboarding.tsx:136`, `useOnboarding.ts:223`, `routes/api/upload.ts:102` | Optional step has no completion gate by design. Configured document deadline/size can reject uploads. Size/MIME bucket limits cannot be read from schema-only snapshot. Replacement inserts first and removes the old unverified row afterward; cleanup failure can retain duplicates rather than fail the successful new upload. |
| 5. Terms/signature | `useOnboarding.ts:224`, `:275`, `fn_vendor_onboard` S:11707, `fn_vendor_terms_acceptance` S:12737 | Client and SQL require a typed signature and configured version. Acceptance recording depends on matching a legal document/version row (data, not in dump); missing matching data needs runtime verification. |
| 6. Review/submit/resume | `useOnboarding.ts:247`, `onboarding/server.ts:139`, `fn_vendor_onboard` S:11656 | RPC validates required data; action maps ID/terms/area errors. Review/direct mode and grace behavior are data-driven. Autosave supports steps 1–6 (S:11155); completion still stores step 5 in the submit function (S:11779), but pending completion UI is driven by vendor status/`done`, so this is not counted as a proven broken journey. H-02: action and RPC allow active-store overwrites. |
| Document preview/replace/delete | `routes/api/document.ts:21`, `upload.ts:131`, `:160`, policies S:25045, 25054, 25243, 25250 | Private signed URL has a 60-second TTL and private/no-store headers. Other users cannot mint it via the owner policy; vendor viewers can use the admin-read policy. Verified row deletion is refused. H-05 shows storage UPDATE/DELETE bypasses this integrity guarantee. Replacement cleanup errors are not propagated. |
| Verification / store settings / logos | `routes/vendor/verification.tsx:50`, `store.tsx:90`, `fn_vendor_resubmit_verification` S:12486 | Suspended-store write guard; owner fields have grants. Active edits use change requests and admin decisions, except H-02's onboarding bypass. Admin editor is broken under H-01. Verification APIs can report domain errors; actual document review requires visible stored files. |
| Product create/edit / media / video | `routes/vendor/product-wizard.tsx:103`, `features/products/components/product-wizard.tsx:252`, `fn_save_product` S:9550 | Route guards and owner/admin checks present; suspended store and permanently rejected products refused. Media routes validate declared allowlist/size and scan; rich text sanitized at render. New draft save, children save and submit are separate requests, so earlier successful saves survive a later failure; UI reports the failing phase. M-01 removes tags. H-04 permits direct storage bypass. |
| Variants / prices / stock | `wizard-loader.server.ts:249`, `wizard/children.ts:163`, `fn_save_children` S:9336 | Positive prices, sale ordering, negative stock, duplicate combos/colors and mixed missing axes checked. Global SKU/live combination unique indexes present (S:20538, 20545). H-09 overwrites stock from stale full form. SQL/TypeScript date divergence in H-10. |
| Product approval | `product-wizard.tsx:237`, `fn_submit_product` S:10630; admin `product-review.tsx:225` | Product completeness, ownership, selling gate and required attributes checked. Admin decision takes expected submitted timestamp to detect stale review. Store policy/insert exposure C-04 remains separate. Provider/publication state should be checked with customer accounts, including grace expiry. |
| Orders received / fulfillment | `routes/vendor/orders.tsx:40`, `:74`, `:84`; S:11883, 12570, 9155 | Orders page RPC projects vendor data and scopes by own store; order-print snapshot excludes buyer phone/email/address. Allowed transition ladder/shipping approval checked. C-05 bypasses ownership for a no-store customer through exposed RPCs; H-08 covers unchecked concurrent state changes. |
| Returns / exchanges | Buyer request S:8998; admin decision S:1212; exchange S:7972; vendor safe read S:8187 | Request locks order, checks ownership/delivery/window/remaining qty; unique request/item constraint S:18797 prevents repeated IDs in a request. Exchange creation checks replacement sellability, uses refund credit transactionally, and records hold/leftover destination. No automatic gateway refund was assumed: execution records manual/original method or credits store wallet. C-05 allows unauthorized delivery/status changes upstream of these gates. |
| Wallet / commission / payouts | `routes/vendor/wallet.tsx:37`, `:90`, `:99`; S:9209, 4430, 3675 | Withdrawal amount/method/pending guard and balance hold present; financial ledger has action uniqueness. C-05 invalidates payout cancellation ownership; H-08 affects cancellation/approval concurrency. Commission edits use dedicated admin RPCs. Financial reports differ from the earned ledger (M-03). |
| Notifications | `features/notifications/api.ts:37`, `lib/email/notify-worker.server.ts:40` | Read markers are column granted and user scoped. In-app owner read is enforced. M-04 loses failed email deliveries permanently. Live SMS/WhatsApp/mail routing, template rows, provider balances and worker availability remain untested. |

## Buyer

| Step | Trace / authority | Failure paths and audit result |
|---|---|---|
| Register / email login / email OTP | `routes/auth/register.tsx:51`, `login.tsx:41`, `verify.tsx:61` | Password/phone/email schemas, current terms and signup-phone checks present. Login failure account/IP counters and resend limiter present. Auth rejects wrong/expired code. Full Auth configuration is outside public/storage dump. Login on an unconfirmed email resends through a different branch (login:93); provider throttle effectiveness needs live verification. |
| Phone codes / password recovery | `routes/api/phone-code.ts:22`, `auth/phone.tsx:18`, `auth/forgot.tsx:64`, `lib/messaging/otp.server.ts:59` | Verification endpoint checks origin and session, own-account phone for verify purpose, and rate limits. Phone screen is an optional verification step, not passwordless phone sign-in; phone login resolves email and uses password. H-07 affects code attempt budgets/single-use reset. Recovery-link Auth behavior is not included in schema snapshot. |
| Google / linking / completion | `routes/auth/google.ts:18`, `google-callback.tsx:13`, `google-link.ts`, `complete.tsx:78` | PKCE exchange; same-email linking check; name/photo copied best effort; remote photo host allowlist, no redirects and scan path present. `safeNext` rejects protocol-relative/control/backslash destinations. Terms/profile completion mutation privileges match. Live provider callback/identity settings not tested. |
| Browse / search / category / stores | `features/storefront/api.ts:232`, `:258`, `server-listing.ts:46`, `routes/product.tsx`, `store-access.server.ts:11`; S:9977, 10202, 10573 | Public search RPCs exist with named arguments and anon grants; input limits and safe public projections/filtering present. Inactive/private store preview checks active identity and owner/team/member. Public fields/constraints match. Query-plan costs/data volume need runtime plans. No missing-column finding for computed `option_label_*` (see drift notes). |
| Product / variants / cart | `routes/product.tsx`, `api/cart.ts:55`; S:4506 and cart mutation RPCs | Variant chooser and quantity caps; signed cart operations derive ownership from UID; guest cart is rehydrated from live public rows and later merged. Computed label functions satisfy the apparently missing column names. Guest quote ignores variant-specific windows (H-10). Some secondary label fetches ignore errors; not counted as a current failure because computed fields exist. |
| Checkout / addresses / shipping | `checkout.server.ts:42`, `:115`, `pricing.server.ts:97`, `routes/account/addresses.tsx:62` | C-01 makes other-seller cart lines disappear; H-10 mismatches quotes; M-02 loses defaults. Placement revalidates address/phones/area and SQL prices/stock. Per-phone proof depends on messaging availability by design. H-03 leaves blocked profiles able to mutate. Optional saved pin propagation/geographic boundary differences require UI tests, not an asserted permission failure. |
| Coupons / place order | `checkout.server.ts:215`, `api/coupon.ts:44`; S:5197 | Server-built variant identities/prices for preview; signed-in coupon uses caller UID, guest uses service client, rate limited. SQL ownership, stock locks, attempt conflict and UUID checks present. C-02 fails coupon placement after successful preview. Same-attempt concurrent submission behavior under the unique attempt key needs integration testing. |
| Payment / retry / return / webhook | `features/checkout/kashier.server.ts:255`, `:282`, `:301`, `routes/api/webhooks/kashier.ts:17`, `routes/order.tsx:40` | Signature/mode verification precedes service confirmation; browser return query is not payment proof. Reconciliation follows an RLS-scoped order read. SQL payment confirmation locks order, checks amount/mode and deduplicates successful refs; late capture opens refund (S:5041). Session persistence update errors at `kashier.server.ts:314` are not surfaced; duplicate payment/reconciliation/provider behavior and real keys must be verified later, without reading credentials during this audit. |
| Order list/detail/track/print | `features/orders/api.ts:93`, `:120`, `routes/account/order-detail.tsx:29`, `routes/order-print.tsx:56` | Buyer orders/items/groups protected by RLS; changing a number/ID does not provide arbitrary order reads. Vendor print additionally scopes group ID. No generic parent-layout-only protection was assumed. M-05 serializes bulk print. C-05 separately makes order status mutation insecure despite safe reads. |
| Cancel | `account/order-detail.tsx:85`, `order.tsx:137`; S:4287 | Ownership, nonshipping statuses, nonempty reason, parent lock, coupon release and wallet restoration present. Paid card part opens an approved manual refund request. H-08: group status helper does not share the same locking discipline. |
| Return / exchange | `routes/account/return-new.tsx:49`, `:83`; S:8998, 7972 | Owner/order/delivery/window checks; remaining quantity computed across open/refunded requests; replacements typed and capped; evidence kept private via signed URL route. Runtime multi-group returns, returned quantities and difference payment remain to test. No duplicate-item overrefund claimed because unique constraint exists. |
| Reviews | `account/order-detail.tsx:70`, `product.tsx:124`; S:10753 | New review RPC validates delivered owned order item, rating and own media path. C-03 breaks edit/delete/moderation. Review media goes through normal scan path but direct storage bypass H-04 remains. |
| Wishlist / recent | `api/wishlist.ts:18`, `:34`, `api/recent.ts:53`, `:74`, `:83` | Caller-based RPCs and owner table policies/grants present; no cross-user mutation found at these call sites. Guest local state/merge behavior needs browser testing. |
| Account/profile/avatar | `routes/account/profile.tsx:90`, `routes/api/profile-media.ts:21`, `routes/api/upload.ts:41` | Profile own-field grants exist, role immutable under policy, avatar/banner path prefix bound to UID. Scanner outages show upload errors; profile image changes do not imply media-library ownership for unrelated paths. H-03 ignores account block at general upload; H-06 exposes private reference metadata. |

## Admin

| Step | Trace / authority | Failure paths and audit result |
|---|---|---|
| Login / shell / dashboard | `lib/auth/guards.ts:152`, `:188`, `features/admin/nav.ts:116`, `layouts/admin.tsx:28`, `routes/admin/dashboard.tsx:49` | Server guards present for admin loaders/actions inspected (see export inventory below), including explicit detail permissions. Role/permission data resolved from DB context. Unknown paths require wildcard permission. Blocked profiles rejected in panel guards. Customer and no-store direct RPC tests are still essential (C-05). |
| Vendors / documents / approve / reject / suspend | `routes/admin/vendors.tsx:112`, `user-profile.tsx:81`, `vendors_.$id.edit.tsx:94`; S:2400, 2533, 3193, 3443 | Review/verification/suspension RPCs require matching DB permissions; rejection note validation present. Document signed reads require vendors.view; test a verifier role with intended view grants. H-01 blocks edit UI; C-04 permits self-assigned insert fields; H-02 bypasses change review. |
| Products / review / edit | `routes/admin/product-review.tsx:173`, `product-edit.tsx:73`, `products.tsx:205` | Guard, products.edit checks and DB owner/editor gates present. Approval includes expected submitted version. Edit is a sequence of product/children/log RPCs; a later failure can retain earlier successful changes. M-01 tags; H-09 inventory overwrite. Product rich text sanitized in admin preview too. |
| Orders / notes / status / refunds | `routes/admin/order-detail.tsx:88`, `orders.tsx:82`, `refunds.tsx:139` | DB edit/manage permissions used; internal notes restricted by RLS. Service payment operations follow verified results or authorized reads. C-05 authorization and H-08 concurrency affect status mutations. SQL original refunds record manual execution; no unimplemented automatic gateway payout is asserted. |
| Returns / exchanges / customer wallets | `refunds.tsx:139`, `customer-wallets_.$id.tsx:79`; S:1212, 1554, 7972 | Permission-gated refund decision/execution, transactional exchange and ledger helpers; runtime external movement/provider settlement cannot be proven. Wallet adjustments use operation IDs. Requested/returned quantity constraints and service-only internal helpers were considered. |
| Users / roles / account editing | `routes/admin/users.tsx:113`, `user-profile.tsx:81`, `roles.tsx:66`, `features/admin/create-user.server.ts:47` | Role/permission edits admin-only. Service Auth creation is preceded by creatable-role permission check at create-user:74; editAccount service mutations require admin at user-profile:94. FK/duplicate phone/Auth failure can return partial workflow errors; real Auth trigger and invite delivery require live tests. |
| Categories / brands / tags / attributes / sizes / zones | `routes/admin/catalog/*` actions; `routes/admin/zones.tsx:71` | Server admin guard plus catalog-specific policies/functions; all direct-write columns and RPC signatures inventoried. Attribute option relationships/category scopes, size types, active flags and constraints inspected. Brand category writes are separate upsert/delete calls and can partially complete on failure, explicitly reported by the action. M-01 affects wizard consumption of tags. |
| Settings / legal / content / merchandising | `routes/admin/settings.tsx:51`, `sections.tsx:109`, `legal.tsx:60`, `pages.tsx:41`, `banners.tsx:61`, `mega-menu.tsx:51` | Route permissions and settings-key/JSON RPC checks present. Legal publish version/data cannot be confirmed from schema-only dump. Rich HTML sanitized before public/admin rendering. Service keys are not intentionally exported by Vite's explicit public defines. |
| Messages / email templates / inbox | `routes/admin/messages.tsx:83`, `email-templates.tsx:30`, `contact-thread.tsx:59` | Origin/permission checks on email studio/messages; service data selection restricted; raw messaging credentials fetched only for admin and not included wholesale in client DTOs. Signed contact attachment reads follow contact.manage guard, but H-04 permits bypass of the submission scanner. Notification event worker has M-04. |
| Reports / withdrawals | `routes/admin/reports.tsx:34`, `withdrawals.tsx:33`, `:78` | Explicit admin-only checks on financial routes beyond permission menu visibility. M-03 wrong totals/periods and potentially truncated aggregates. H-08 withdrawal-state race; C-05 cancellation RPC bypass. |

## Cross-cutting security observations

- `api/document.ts:19` validates a simple `u/UUID/filename` shape; signed URL minting uses caller RLS, 60 seconds, private/no-store response. No cross-user private-document read was demonstrated. Object integrity is H-05.
- `api/media.ts:20` rejects traversal and limits proxy paths to public namespaces. Google photo fetch uses HTTPS host allowlist, disables redirects and has a timeout (`google-profile.server.ts:47`–`:57`). Arbitrary remote fetch is not exposed through these paths.
- `sanitize.ts:102` sanitizes rich content immediately before render; product/admin HTML uses it; SEO JSON-LD goes through escaping helpers. `safeNext` has explicit protocol-relative/backslash/control checks. No confirmed XSS/open-redirect finding from these sinks.
- Session cookies are httpOnly/Secure in production/SameSite=Lax (`supabase/server.ts:81`); several especially sensitive endpoints explicitly check origin. Many other form actions, including login, do not. Cross-site and same-site-subdomain CSRF should be tested with the actual proxy/router/browser; absence of an explicit check alone is not counted as an exploit demonstrated by this audit.
- Broad `USING(true)` policies were inspected. Most concern catalog/reference/legal rows intended for public reads. Sensitive contact INSERT and vendor INSERT are findings H-04/C-04. No dumped table has RLS disabled, and no SECURITY DEFINER function lacks fixed search_path. Fixed search_path does not correct a NULL authorization predicate.
- SQL functions without caller checks were separated from service-only internal helpers and trigger-only functions. Public execution of a trigger function does not make it a callable arbitrary table mutation. `fn_recently_viewed_prune` exposes a user-ID prune helper, but it only removes rows beyond the normally enforced 20-row limit; no material normal-state data loss was established. `fn_audit` accepts arbitrary action/entity text from authenticated callers while fixing actor to their UID; inventory marks this trust limitation RISK, not a proven admin impersonation.
- Source boundaries were inspected for service-role client exports and explicit Vite defines. Only public URL/anon values are deliberately inlined; no actual credential/bundle content was read. A deployed-bundle secret scan therefore remains unperformed.

## Speed / sizes / indexes / caching

- Confirmed serial N+1: bulk print M-05. Checkout uses multiple sequential pricing/reference stages after earlier parallel loaders; fix correctness before measuring it. Viewer context and request-scoped session reuse already reduce repeated auth calls; this is not reported as a missing optimization.
- Important query indexes exist: cart user+updated_at S:19600; orders user+created S:19971 and user+status 19978; group vendor+created 19761; order item/group/refund joins 19796–19824 and 20279–20328; notifications user/unread/email-queue 19915–19929; phone codes phone+created 20069; live SKU/variant uniqueness 20538–20545. No missing-index performance claim is made without actual query plans/data volume.
- Several lists cap the latest 30/50/200 rows without offering an arbitrary-history path, and statistics fetch rows without aggregation/paging (M-03). Page counts/API max-rows are runtime configuration, not schema. Search/listing RPC itself has server limit/page parameters.
- Existing build metadata only: `heic-to-...js` 3,224,693 bytes; Arabic locale 328,212; admin chunk 253,516; English locale 253,234; entry client 216,047; Leaflet 150,065; product wizard 73,491. These are **old build artifacts**, uncompressed sizes and not a fresh network waterfall. HEIC conversion and Leaflet are dynamically loaded; their presence is not evidence that the home page eagerly downloads them. No unsupported bundle-size finding is counted.
- Shared media images set dimensions and lazy loading (`features/media/components/MediaImage.tsx:24`); LCP warmup and public immutable media caching exist. M-06 concerns transient buffering/range behavior, not the bounded 64 MB cache.
- Sensitive document responses and print output explicitly use private/no-store or no-store headers. Root mixes public settings with signed-in team-specific data (`root.tsx:64`); actual HTML/data cache headers through reverse proxy/CDN must be tested. No cache-poisoning/data-leak claim is made solely from source-level missing headers.

## Loader/action export inventory

The following mechanically enumerated **function declarations** supplement the journey traces. `NO INLINE GUARD` means no matching guard string in that body, not a finding: public loaders, signature-verified webhooks, delegated handlers and print authorization helpers are expected here. Const exports/re-exports and service helpers are accounted for in the journey/write tables rather than misclassified as unguarded private routes.

```text
app/routes/account/addresses.tsx:36 loader requirePanelAccess
app/routes/account/addresses.tsx:62 action requirePanelAccess
app/routes/account/notifications.tsx:19 loader requirePanelAccess
app/routes/account/notifications.tsx:34 action requirePanelAccess
app/routes/account/order-detail.tsx:21 loader guard, requirePanelAccess, auth.getUser
app/routes/account/order-detail.tsx:59 action requirePanelAccess
app/routes/account/orders.tsx:16 loader requirePanelAccess
app/routes/account/overview.tsx:20 loader requirePanelAccess
app/routes/account/profile.tsx:28 loader requirePanelAccess
app/routes/account/profile.tsx:69 action requirePanelAccess, auth.getUser
app/routes/account/recent.tsx:20 loader requirePanelAccess
app/routes/account/recent.tsx:42 action requirePanelAccess
app/routes/account/return-new.tsx:23 loader requirePanelAccess
app/routes/account/return-new.tsx:48 action requirePanelAccess
app/routes/account/returns.tsx:14 loader requirePanelAccess
app/routes/account/reviews.tsx:20 loader requirePanelAccess
app/routes/account/reviews.tsx:29 action requirePanelAccess
app/routes/account/wallet.tsx:42 loader requirePanelAccess
app/routes/account/wishlist.tsx:22 loader requirePanelAccess
app/routes/admin/ads.tsx:58 loader requirePanelAccess
app/routes/admin/ads.tsx:112 action requirePanelAccess
app/routes/admin/badges.tsx:33 loader requirePanelAccess
app/routes/admin/badges.tsx:56 action requirePanelAccess
app/routes/admin/banners.tsx:44 loader requirePanelAccess, getViewer
app/routes/admin/banners.tsx:61 action requirePanelAccess
app/routes/admin/blog.tsx:48 loader requirePanelAccess, getViewer
app/routes/admin/blog.tsx:69 action requirePanelAccess, getViewer
app/routes/admin/catalog/attributes.tsx:43 loader requirePanelAccess
app/routes/admin/catalog/attributes.tsx:120 action guard, requirePanelAccess
app/routes/admin/catalog/brand-edit.tsx:38 loader requirePanelAccess
app/routes/admin/catalog/brand-edit.tsx:68 action requirePanelAccess
app/routes/admin/catalog/brands.tsx:37 loader requirePanelAccess
app/routes/admin/catalog/brands.tsx:93 action requirePanelAccess
app/routes/admin/catalog/categories.tsx:43 loader requirePanelAccess
app/routes/admin/catalog/categories.tsx:78 action guard, requirePanelAccess
app/routes/admin/catalog/size-types.tsx:27 loader requirePanelAccess
app/routes/admin/catalog/size-types.tsx:53 action requirePanelAccess
app/routes/admin/catalog/tags.tsx:26 loader requirePanelAccess
app/routes/admin/catalog/tags.tsx:40 action guard, requirePanelAccess
app/routes/admin/contact-thread.tsx:23 loader requirePanelAccess, requirePermission
app/routes/admin/contact-thread.tsx:59 action requirePanelAccess, requirePermission
app/routes/admin/contact.tsx:23 loader requirePanelAccess, requirePermission
app/routes/admin/coupons.tsx:54 loader requirePanelAccess
app/routes/admin/coupons.tsx:90 action requirePanelAccess, getViewer
app/routes/admin/customer-wallets.tsx:30 loader requirePanelAccess
app/routes/admin/customer-wallets_.$id.tsx:63 loader requirePanelAccess
app/routes/admin/customer-wallets_.$id.tsx:79 action requirePanelAccess
app/routes/admin/dashboard.tsx:49 loader requirePanelAccess
app/routes/admin/document-settings.tsx:25 loader requirePanelAccess
app/routes/admin/document-settings.tsx:34 action requirePanelAccess
app/routes/admin/email-templates.tsx:17 loader requirePanelAccess, requirePermission
app/routes/admin/email-templates.tsx:30 action sameOriginRequest, requirePanelAccess, requirePermission, rateLimit
app/routes/admin/error-logs.tsx:15 loader requirePanelAccess, requirePermission
app/routes/admin/events.tsx:40 loader requirePanelAccess
app/routes/admin/events.tsx:75 action requirePanelAccess
app/routes/admin/legal.tsx:25 loader requirePanelAccess
app/routes/admin/legal.tsx:60 action requirePanelAccess
app/routes/admin/levels.tsx:40 loader requirePanelAccess
app/routes/admin/levels.tsx:88 action requirePanelAccess
app/routes/admin/logs.tsx:47 loader requirePanelAccess
app/routes/admin/media-settings.tsx:18 loader requirePanelAccess
app/routes/admin/media-settings.tsx:27 action requirePanelAccess, auth.getUser
app/routes/admin/media.tsx:14 loader requirePanelAccess
app/routes/admin/mega-menu.tsx:30 loader requirePanelAccess, getViewer
app/routes/admin/mega-menu.tsx:51 action requirePanelAccess
app/routes/admin/messages.tsx:28 loader requirePanelAccess, requirePermission
app/routes/admin/messages.tsx:83 action sameOriginRequest, requirePanelAccess, requirePermission, rateLimit
app/routes/admin/order-detail.tsx:27 loader requirePanelAccess
app/routes/admin/order-detail.tsx:88 action requirePanelAccess
app/routes/admin/orders.tsx:43 loader requirePanelAccess
app/routes/admin/orders.tsx:82 action requirePanelAccess
app/routes/admin/packaging-order.tsx:25 loader requirePanelAccess
app/routes/admin/packaging-order.tsx:42 action requirePanelAccess
app/routes/admin/packaging-orders.tsx:27 loader requirePanelAccess
app/routes/admin/packaging.tsx:34 loader requirePanelAccess
app/routes/admin/packaging.tsx:52 action requirePanelAccess
app/routes/admin/pages.tsx:31 loader requirePanelAccess
app/routes/admin/pages.tsx:41 action requirePanelAccess
app/routes/admin/penalties.tsx:45 loader requirePanelAccess
app/routes/admin/penalties.tsx:74 action requirePanelAccess
app/routes/admin/product-edit.tsx:32 loader requirePanelAccess, requirePermission
app/routes/admin/product-edit.tsx:73 action requirePanelAccess, requirePermission
app/routes/admin/product-review.tsx:42 loader guard, requirePanelAccess
app/routes/admin/product-review.tsx:173 action requirePanelAccess
app/routes/admin/products.tsx:73 loader requirePanelAccess
app/routes/admin/products.tsx:205 action requirePanelAccess
app/routes/admin/profile.tsx:17 loader requirePanelAccess
app/routes/admin/refunds.tsx:52 loader requirePanelAccess
app/routes/admin/refunds.tsx:139 action requirePanelAccess
app/routes/admin/reports.tsx:34 loader requirePanelAccess
app/routes/admin/reviews.tsx:36 loader requirePanelAccess
app/routes/admin/reviews.tsx:86 action requirePanelAccess
app/routes/admin/roles.tsx:38 loader requirePanelAccess
app/routes/admin/roles.tsx:66 action requirePanelAccess
app/routes/admin/sections.tsx:71 loader requirePanelAccess
app/routes/admin/sections.tsx:109 action requirePanelAccess
app/routes/admin/services.tsx:37 loader requirePanelAccess
app/routes/admin/services.tsx:78 action requirePanelAccess
app/routes/admin/settings.tsx:32 loader requirePanelAccess
app/routes/admin/settings.tsx:51 action requirePanelAccess
app/routes/admin/shipping.tsx:34 loader requirePanelAccess
app/routes/admin/shipping.tsx:67 action requirePanelAccess
app/routes/admin/store-changes.tsx:30 loader requirePanelAccess
app/routes/admin/store-changes.tsx:59 action requirePanelAccess
app/routes/admin/user-profile.tsx:39 loader requirePanelAccess
app/routes/admin/user-profile.tsx:81 action requirePanelAccess
app/routes/admin/users.tsx:47 loader requirePanelAccess
app/routes/admin/users.tsx:113 action requirePanelAccess
app/routes/admin/vendors.tsx:40 loader requirePanelAccess
app/routes/admin/vendors.tsx:112 action requirePanelAccess
app/routes/admin/vendors_.$id.edit.tsx:43 loader requirePanelAccess
app/routes/admin/vendors_.$id.edit.tsx:94 action requirePanelAccess
app/routes/admin/vendors_.$id.tsx:28 loader guard, requirePanelAccess
app/routes/admin/withdrawals.tsx:33 loader requirePanelAccess
app/routes/admin/withdrawals.tsx:78 action requirePanelAccess
app/routes/admin/zones.tsx:38 loader requirePanelAccess
app/routes/admin/zones.tsx:71 action requirePanelAccess
app/routes/api/ad-event.ts:14 action NO INLINE GUARD
app/routes/api/ad-stats.ts:7 loader NO INLINE GUARD
app/routes/api/admin-commission.ts:12 loader getViewer
app/routes/api/areas.ts:12 loader NO INLINE GUARD
app/routes/api/attribute-usage.ts:16 loader getViewer
app/routes/api/cart.ts:55 action getViewer
app/routes/api/compare-items.ts:20 loader NO INLINE GUARD
app/routes/api/contact-upload.ts:21 action rateLimit
app/routes/api/coupon.ts:44 action auth.getUser, rateLimit
app/routes/api/document.ts:21 loader getViewer
app/routes/api/exchange-options.ts:22 loader auth.getUser
app/routes/api/media-library.ts:35 loader guard
app/routes/api/media-library.ts:67 action guard
app/routes/api/media.ts:15 loader NO INLINE GUARD
app/routes/api/notifications.ts:13 loader getViewerContext
app/routes/api/notifications.ts:31 action getViewer
app/routes/api/order-status.ts:13 loader getViewer
app/routes/api/panel-product-suggest.ts:23 loader getViewer
app/routes/api/phone-code.ts:22 action sameOriginRequest, getViewer, rateLimit
app/routes/api/preferences-locale.ts:6 action sameOriginRequest
app/routes/api/product-quick.ts:11 loader NO INLINE GUARD
app/routes/api/profile-media.ts:21 action getViewer
app/routes/api/recent.ts:29 loader getViewer
app/routes/api/recent.ts:46 action getViewer
app/routes/api/reorder.ts:11 loader getViewer
app/routes/api/search-suggest.ts:7 loader NO INLINE GUARD
app/routes/api/upload.ts:41 action getViewer
app/routes/api/webhooks/auth-email.ts:8 action NO INLINE GUARD
app/routes/api/webhooks/kashier.ts:17 action NO INLINE GUARD
app/routes/api/webhooks/rasvio.ts:27 action NO INLINE GUARD
app/routes/api/wishlist-default-variant.ts:9 loader NO INLINE GUARD
app/routes/api/wishlist.ts:7 action getViewer
app/routes/auth/complete.tsx:26 loader getViewer
app/routes/auth/complete.tsx:51 action getViewer
app/routes/auth/forgot.tsx:25 loader NO INLINE GUARD
app/routes/auth/forgot.tsx:64 action rateLimit
app/routes/auth/google-callback.tsx:13 loader auth.getUser
app/routes/auth/google-link.ts:13 action auth.getUser
app/routes/auth/google.ts:18 action NO INLINE GUARD
app/routes/auth/login.tsx:22 loader NO INLINE GUARD
app/routes/auth/login.tsx:41 action NO INLINE GUARD
app/routes/auth/logout.ts:7 action NO INLINE GUARD
app/routes/auth/logout.ts:16 loader NO INLINE GUARD
app/routes/auth/phone.tsx:18 loader getViewer
app/routes/auth/register.tsx:21 loader getViewerContext
app/routes/auth/register.tsx:51 action NO INLINE GUARD
app/routes/auth/verify.tsx:18 loader NO INLINE GUARD
app/routes/auth/verify.tsx:61 action rateLimit
app/routes/blog.$slug.tsx:63 loader NO INLINE GUARD
app/routes/blog.tsx:29 loader NO INLINE GUARD
app/routes/brand.tsx:16 loader NO INLINE GUARD
app/routes/brands.tsx:38 loader NO INLINE GUARD
app/routes/cart.tsx:22 loader getViewer
app/routes/category.tsx:33 loader NO INLINE GUARD
app/routes/checkout.tsx:52 loader NO INLINE GUARD
app/routes/checkout.tsx:56 action checkoutAction
app/routes/compare.tsx:24 loader NO INLINE GUARD
app/routes/contact.tsx:32 loader getViewer
app/routes/contact.tsx:60 action rateLimit, getViewer
app/routes/home.tsx:38 loader getViewer
app/routes/legal-accept.tsx:24 loader getViewer
app/routes/legal-accept.tsx:43 action NO INLINE GUARD
app/routes/legal.tsx:19 loader NO INLINE GUARD
app/routes/not-found.tsx:8 loader NO INLINE GUARD
app/routes/order-print.tsx:28 loader NO INLINE GUARD
app/routes/order-track.tsx:32 loader getViewer
app/routes/order.tsx:40 loader getViewer
app/routes/order.tsx:123 action getViewer
app/routes/packaging-print.tsx:17 loader getViewer
app/routes/product.tsx:46 loader getViewer
app/routes/product.tsx:118 action NO INLINE GUARD
app/routes/products.tsx:13 loader NO INLINE GUARD
app/routes/robots[.txt].ts:5 loader NO INLINE GUARD
app/routes/root-redirect.ts:6 loader NO INLINE GUARD
app/routes/rss[.xml].ts:11 loader NO INLINE GUARD
app/routes/search.tsx:21 loader NO INLINE GUARD
app/routes/sell-sitemap-pdf.ts:13 loader NO INLINE GUARD
app/routes/sell.tsx:34 loader getViewerContext
app/routes/site-map.tsx:21 loader NO INLINE GUARD
app/routes/sitemap-file.ts:7 loader NO INLINE GUARD
app/routes/sitemap[.xml].ts:11 loader NO INLINE GUARD
app/routes/static-page.tsx:20 loader NO INLINE GUARD
app/routes/store.tsx:36 loader getViewer
app/routes/ui-preview.tsx:36 loader NO INLINE GUARD
app/routes/vendor/ads.tsx:63 loader requirePanelAccess
app/routes/vendor/ads.tsx:127 action requirePanelAccess
app/routes/vendor/agreement.tsx:20 loader requirePanelAccess
app/routes/vendor/categories.tsx:23 loader requirePanelAccess
app/routes/vendor/dashboard.tsx:22 loader requirePanelAccess
app/routes/vendor/events.tsx:29 loader requirePanelAccess
app/routes/vendor/events.tsx:49 action requirePanelAccess
app/routes/vendor/levels.tsx:27 loader requirePanelAccess
app/routes/vendor/media.tsx:18 loader requirePanelAccess
app/routes/vendor/onboarding.tsx:34 loader loadOnboardingData
app/routes/vendor/onboarding.tsx:38 action handleOnboardingAction
app/routes/vendor/orders.tsx:27 loader requirePanelAccess
app/routes/vendor/orders.tsx:62 action requirePanelAccess
app/routes/vendor/packaging-order.tsx:26 loader requirePanelAccess
app/routes/vendor/packaging-order.tsx:48 action requirePanelAccess
app/routes/vendor/packaging-orders.tsx:15 loader requirePanelAccess
app/routes/vendor/packaging.tsx:39 loader requirePanelAccess
app/routes/vendor/packaging.tsx:76 action requirePanelAccess
app/routes/vendor/penalties.tsx:18 loader requirePanelAccess
app/routes/vendor/print-history.tsx:18 loader requirePanelAccess
app/routes/vendor/product-wizard.tsx:38 loader requirePanelAccess
app/routes/vendor/product-wizard.tsx:103 action requirePanelAccess
app/routes/vendor/products.tsx:62 loader requirePanelAccess
app/routes/vendor/products.tsx:158 action requirePanelAccess
app/routes/vendor/profile.tsx:18 loader requirePanelAccess
app/routes/vendor/reports.tsx:22 loader requirePanelAccess
app/routes/vendor/reviews.tsx:20 loader requirePanelAccess
app/routes/vendor/services.tsx:41 loader requirePanelAccess
app/routes/vendor/services.tsx:91 action requirePanelAccess
app/routes/vendor/store.tsx:38 loader requirePanelAccess
app/routes/vendor/store.tsx:90 action requirePanelAccess
app/routes/vendor/verification.tsx:23 loader requirePanelAccess
app/routes/vendor/verification.tsx:45 action requirePanelAccess
app/routes/vendor/wallet.tsx:27 loader requirePanelAccess
app/routes/vendor/wallet.tsx:74 action requirePanelAccess
app/routes/vendors.tsx:20 loader NO INLINE GUARD
app/layouts/account.tsx:25 loader requirePanelAccess, getViewerContext
app/layouts/admin.tsx:28 loader guard, requirePanelAccess, getViewerContext
app/layouts/auth.tsx:10 loader NO INLINE GUARD
app/layouts/public.tsx:27 loader getViewer
app/layouts/vendor.tsx:19 loader requirePanelAccess, getViewerContext
```
