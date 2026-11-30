# Fix plan: all 21 audit findings (for Codex)

Fix every finding in `audit/full-2026-11-30/REPORT.md`: C-01 to C-05, H-01 to H-10, and M-01 to M-06. The report holds the evidence for each one; read it first. `prod-schema.sql` in the same folder is the exact production schema, and it is the source of truth. Some migrations in the repo differ from it.

## Hard rules

1. **Where you work**
   - Work on a new git branch `audit-fixes-2026-11-30`, created from `main`.
   - Commit each finding (or a tight group) separately, with the finding id in the message.
   - Do not push. Do not merge.
2. **Production is off limits**
   - No ssh.
   - No network calls to etsawaa.com or api.etsawaa.com.
   - No deploys.
   - Never read or print `.env*`, keys, tokens or `subabase.txt`.
3. **Database changes**
   - Every database change is a **new** migration in `supabase/migrations/`, named `202612010000NN_audit_<short>.sql`. Never edit an existing migration.
   - Each migration must be idempotent: `create or replace`, `drop policy if exists`, `drop constraint if exists`, grants are absolute.
   - Each migration runs inside `begin; ... commit;`.
   - Use **LF line endings**: strip CR after writing.
   - Base every `create or replace function` on the **current body in `prod-schema.sql`**, not on an older migration, and change only what the fix needs.
4. **Keep behaviour.** Keep everything that works today. Don't refactor unrelated code. UI text goes in `app/lib/i18n/ar.ts` and `en.ts`, in simple standard Arabic, with no emoji.
5. **Temporary files and disk**
   - Put temporary files only under `audit/full-2026-11-30/tmp/`, and delete the folder at the end.
   - Drive C is almost full. Set `TEMP` and `TMP` to that folder.

## Testing: a real database, real roles (required)

Unit tests with mocks are what missed the original bug. Build a disposable local test database from the production schema, and prove every database fix against it as the real roles.

**The test runner**
- Write `scripts/test-audit-fixes-db.mjs`.
- Start a throwaway PostgreSQL with the binaries at `H:\z etsawaa\etsawaa employ new\node_modules\@embedded-postgres\windows-x64\native\bin` (`initdb.exe`, `postgres.exe`). Data dir goes under `audit/full-2026-11-30/tmp/pg`. Use port 55462 and trust auth.

**What it sets up before loading the snapshot**
- The roles `anon`, `authenticated`, `service_role` and `supabase_storage_admin` (plus any other role the dump grants to).
- A minimal `auth` schema with:
  - `auth.users(id uuid primary key, email text, …)`, with columns as needed;
  - `auth.uid()`, `auth.role()` and `auth.jwt()`, reading `current_setting('request.jwt.claims', true)`.
- The extensions the dump needs, or stubs for them.

**Then it**
- loads `prod-schema.sql`. Fix up only what cannot load locally, and record each workaround in a comment;
- applies the new `20261201*` migrations **in order, twice** (to prove they are idempotent).

**Seed data**
- An admin with the right permissions.
- A plain buyer with no store.
- An active seller with a product, variant and stock.
- A second seller.
- A draft seller.
- A coupon.
- An order group and a withdrawal.

**How each test runs**
- Every scenario runs as the real role: `set local role authenticated` with `request.jwt.claims` set to that user.
- Each scenario has a **positive** test (the allowed user succeeds) and a **negative** test (another user is refused).
- Required negative tests: the **buyer with no store** (C-05), another seller, and a blocked user (H-03).

**Also run**
- `npm run typecheck`, `npm test` and `npm run build`. All must pass.
- Add unit tests where the fix is in TypeScript.

## Fix direction per finding

Pick the smallest safe fix. Where the report already suggests one, follow it unless you find a better one, and if you do, explain why in the commit message.

**C-01: buyer checkout**
- Buyers can't read `vendors`, so the inner join drops every cart line.
- Do not open `vendors` for SELECT: it holds phones, addresses and commission.
- Find how the storefront already reads public store data (a view, an RPC or service role), and make the quote use the same safe path, with only the fields it needs (id, status, sellability).
- Prove it with: a plain buyer, no staff permissions, a cart with another seller's item, then quote and `fn_create_order` succeed.

**C-02: coupons**
- `fn_create_order` must pass the coupon id to `c_scope_ok`, at both call sites.
- Fix the commission-discount allocation so it applies the same scope and caps as the preview, as the report notes.
- Test: a scoped coupon, a fixed coupon and a percentage coupon each place an order, and the totals match the quote.

**C-03: reviews**
- Buyers can edit and delete only their own reviews, and only the allowed columns.
- Staff with review permission can moderate.
- Prefer narrowly scoped column grants with the existing policies, or small definer RPCs with the right checks.

**C-04: vendor insert**
- Revoke whole-table INSERT on `vendors` from `authenticated`.
- Drafts are created only by `fn_vendor_autosave`, which is security definer.
- Also add a BEFORE INSERT safety net that forces privileged columns to safe defaults unless the caller is an admin or service role.

**C-05: NULL ownership**
- In every function that compares against `own_vendor_id()` or a nullable flag, use `is distinct from` or `coalesce(..., false)`, and reject a null store explicitly.
- Search the **whole snapshot** for this pattern, not only the four named functions, and fix every case.
- Lock the target row (`for update`) where status is read and then changed.

**H-01: admin vendor edits**
- Use an admin-checked definer RPC, or an admin UPDATE policy plus column grants.
- The admin edit page must report a zero-row update as a failure.

**H-02: onboarding submit**
- Onboarding submit must refuse stores that are not `draft`, `pending` or `rejected`, both in the action and in SQL.

**H-03: blocked users**
- Check the profile's blocked status:
  - in the app's viewer or guard for mutations;
  - in the order and other exposed RPCs (a shared helper is fine).

**H-04: uploads that skip the scanner**
- Uploads to `documents`, `media`, `contact` and the like must go only through the scanning server path.
- Example approach: after the scan, the server stores the file with the service-role client, and authenticated users lose direct INSERT/UPDATE on those buckets' objects.
- Make sure every upload feature still works:
  - avatar;
  - logo and banner;
  - product images and video;
  - documents;
  - contact attachments;
  - review media.

**H-05: verified documents in storage**
- Objects referenced by a verified `vendor_documents` row cannot be updated or deleted by the owner (storage policy).

**H-06: media usage endpoint**
- Return only references the caller may see, or require admin.

**H-07: OTP**
- Count attempts and consume the code atomically: a single UPDATE … RETURNING, or a row lock.

**H-08: double cancel and withdrawal race**
- Lock the row with `select … for update` and re-check the status inside the same transaction before stock restore and before withdrawal approve or cancel.

**H-09: variant save**
- Do not overwrite stock that changed since the editor loaded. Send the original stock, and adjust by the difference, or refuse on a conflict with a clear message.

**H-10: variant discount dates**
- The quote and the guest quote must use the same per-variant discount window logic as the SQL order total. Add a test that both agree.

**M-01: tags**
- Order by an existing column.

**M-02: default address**
- Make setting the default a single atomic operation (an RPC, or one statement), and fail on a stale id.

**M-03: admin financial reports**
- One consistent period for all figures, labelled correctly.
- Count only earned commission (from delivered or completed groups, excluding cancelled and refunded ones).
- Total on the server, not client-side over limited rows.

**M-04: notification emails**
- Failed or interrupted sends are retried with a bounded number of attempts and backoff, plus a stale-claim timeout.
- Add a running guard per tick.

**M-05: bulk printing**
- Fetch the data in batches or in parallel with a concurrency limit.

**M-06: video proxy**
- Support `Range` and stream instead of buffering whole videos.

## Deliverable

When everything is done, write `audit/full-2026-11-30/FIX-REPORT.md` in English. It must contain:

- **Per finding:**
  - what changed (files, migrations);
  - how it was proven: the test name and the positive and negative results;
  - anything left undone, and why.
- **The ordered list of new migrations** to apply in production.
- **Manual live checks** worth doing after deploy.
- **The output summary** of the DB test runner, `npm test`, typecheck and build.
