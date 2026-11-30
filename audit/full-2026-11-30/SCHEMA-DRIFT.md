# Static migration/snapshot reconciliation

Authority: `prod-schema.sql`, SHA-256 `46b1d49ebf0e5e7398925652569ae696adb96a4baa21b87b8cda8286f0c4593c`.

164 migration files were inspected/indexed for permanent CREATE TABLE/FUNCTION/VIEW/POLICY/INDEX declarations, grants, recent changes and relevant ALTER/DROP/RENAME effects. The snapshot was checked for all application write relations/RPCs, top-level selected/filtered/ordered columns, computed-field exceptions, privileges and table constraints. This is an object/contract reconciliation, **not a replay of every migration or proof of migration-history rows**. The public/storage schema dump does not include `supabase_migrations` history or table data. Function-body changes made through dynamic `pg_get_functiondef`/string replacements cannot be certified solely by checking CREATE declarations; relevant final definitions were read in the snapshot instead.

## Present in production snapshot

| Repo effect | Snapshot evidence | Result |
|---|---|---|
| `20261130100000_onboarding_six_steps.sql:5`–`:8`: step CHECK/autosave accepts 1–6 | S:8653 `vendors_onboarding_step_check ... onboarding_step <= 6`; S:11155 `if p_step not between 1 and 6 then` | Present; no claim that step-6 autosave fails because an older migration/schema used 5. |
| `20261130130000_vendor_documents_position_grant.sql:13`: position INSERT and restricted side CHECK | S:29544 `GRANT INSERT("position") ON TABLE public.vendor_documents TO authenticated;`; S:17553 `vendor_documents_position_check` | Present; original incident is corrected in this snapshot. |
| `20261109000036_option_labels.sql:18`–`:27`: computed fields on variants/order_items | S:13296, 13305, 13314, 13323 define `option_label_ar/en(public.order_items/public.variants)`; grants at S:28404–28433 | Present. PostgREST computed fields explain `option_label_ar/en` in selects. They are not missing physical-column defects. |
| `20261129100000_commission_simplify.sql`: inherited/category commission helpers | S:11492 `fn_vendor_effective_commission`; S:11617 `fn_vendor_line_commission`; overloaded admin setter at S:2829 | Current helpers/overloads present; migration-history application cannot be inferred from object existence alone. |
| `20261129120000_audit_fixes.sql`: current search/ad/email/security changes | Snapshot includes current functions such as S:9977 `fn_search_products`, S:10504 `fn_set_preferred_locale`, plus auth/ad queue objects and current privileged product guard S:7500 | Relevant final objects were checked. This is not a claim that every data/backfill effect of the file can be verified. |

## Apparent object drift that is explained by migration operations

- `fn_charge_pickup_core` (S:4741) and `fn_post_earnings_core` (S:7358) have no literal `CREATE FUNCTION ..._core` in the migration text, but **are created by renames**, `20261104000023_kashier_payment_modes.sql:84` and `:87`. They are not unexplained production-only functions.
- Old policy `vendor_documents_owner` is absent, as intended: `20261104000010_vendor_verification_suspension.sql:36` drops it and creates separate owner read/insert/delete policies. Current snapshot S:25045–25065 contains those policies.
- Migration-scoped `pg_temp` helper functions are intentionally absent from a public/storage dump. They are session-local data-maintenance utilities, not un-applied permanent schema.
- No unexplained missing permanent CREATE object or unexplained permanent public table/view/function was established after accounting for these operations. This does **not** certify every column default, grant, function-body patch or data migration as identical to a clean sequential replay. Use the snapshot for the report's positive/negative production assertions.

## Real application/contract mismatches

- Review policies allow mutations, but authenticated table ACLs do not: C-03. The migrations also grant review SELECT without the required mutation privileges (`20261031000005_phase04_storefront.sql:166`), so this is not evidence that an extra grant migration is merely unapplied.
- `tags.sort` is selected as an ordering key in code but neither a physical column nor computed function exists: M-01. No migration adding that column was found; do not repair this by assuming production missed a known migration.
- `fn_create_order` passes a composite coupon row to the UUID-only `c_scope_ok`: C-02. The erroneous call is also in repo migration `20261126000080_wallet_exchange_review_fixes.sql:596`/`:618`. This is an internal SQL call contract problem, not an absent application RPC.
- Admin vendor direct UPDATE writes columns outside authenticated grants, and no administrator UPDATE policy exists: H-01. Treat the app's admin role and PostgreSQL's authenticated role separately.

## What a schema-only dump cannot establish

- Bucket rows: whether `media`, `documents`, `contact`, `downloads` exist; their actual public flags, max sizes, MIME limits and lifecycle settings. S:17683–17706 defines the **columns** that store settings, not their values. Migration INSERT statements are intentions, not proof of current production values.
- Settings JSON, legal version/current markers, roles/permission lists, catalog seeds and admin accounts. Snapshot DDL can contain a policy/function that depends on a missing or changed data row.
- External schemas/objects not dumped: full Auth/GoTrue triggers/configuration, extensions, scheduled jobs and migration history. References/FKs to Auth are not proof that every external configuration is correct.
- PostgREST schema-cache freshness, installed service versions, owner-role memberships/default privileges outside the included schemas, actual application release matching the checkout, or infrastructure ACLs. Listed default PUBLIC EXECUTE decisions use the ACLs in this supplied dump; deployed behavior remains unqueried.

No additional drift finding was fabricated from these unavailable data/configuration values.
