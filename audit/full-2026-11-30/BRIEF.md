# Full audit of etsawaa.com: brief for Codex

You are auditing the Etsawaa marketplace (React Router 7 SSR + self-hosted Supabase) in this repository. **This is an audit only: find and prove problems, do not fix them.**

## Why

Today (2026-11-30), every seller document upload on the live site failed with "permission denied for table vendor_documents".
- The cause: a new column (`position`) was added to an insert in `app/routes/api/upload.ts`.
- INSERT on `vendor_documents` is column-scoped for `authenticated` (see `supabase/migrations/20261103000014_kyc_and_usage_guards.sql`), and nobody added the new column to the grant.
- Unit tests passed and nothing caught it.

The owner wants to know if more problems like this exist anywhere, and if anything else is broken in the full seller, buyer and admin journeys.

## Hard rules

- Do not modify any file outside `audit/full-2026-11-30/`. No code fixes, no commits, no git operations that change state.
- Never read or print `.env*`, keys, tokens or `subabase.txt`. Don't connect to production (no ssh, no network calls to etsawaa.com or api.etsawaa.com, no database access). Don't deploy.
- The production schema is provided as a read-only snapshot: `audit/full-2026-11-30/prod-schema.sql` (pg_dump `--schema-only` of `public` and `storage`, including GRANTs, RLS policies, functions, triggers and constraints). Treat it as the truth for production; migrations in `supabase/migrations` may differ from it.
- Drive C is almost full. Write temp files only under `audit/full-2026-11-30/tmp/`, and delete that folder at the end.
- You may run local read-only commands: `npm run typecheck`, `npm test` or `npx vitest run`, `npm run build` (only if it writes inside the repo), and grep.

## Part 1. The same class of bug (highest priority, be exhaustive)

For every place the app writes to the database as the signed-in user (the anon/authenticated client, not the service role):
- `.from(x).insert / update / upsert / delete`;
- `.rpc(...)`;
- storage `.upload / .remove / .move`;

Check them against the production snapshot:
1. **Column grants.** Every column written by insert/update/upsert must be granted to `authenticated` (or `anon` where relevant) for that privilege. Remember that `upsert` needs both INSERT and UPDATE on the columns.
2. **Table privileges.** For example, a DELETE call on a table with no DELETE grant.
3. **RLS.** Is there a policy for that command that the real caller passes? Example: a vendor inserting rows for their own store while in `draft` status.
4. **RPCs.**
   - The function exists in the snapshot with the same name and argument names/types the code passes.
   - EXECUTE is granted to the calling role.
5. **Check constraints and enums.** Values the code sends must satisfy the CHECK constraints and enum types in the snapshot. Examples: status strings, types, steps.
6. **Storage.** Bucket names and path prefixes used in code must be allowed by `storage.objects` policies and bucket settings (size and mime limits) in the snapshot.
7. **Columns that don't exist.** Code selecting or writing columns that don't exist in production.
8. **Drift.** Migrations in the repo whose effects are missing from the snapshot (not applied), and objects in the snapshot that no migration creates.

Output a table of every write site: file:line, table/RPC, role, verdict (OK / BROKEN / RISK), and evidence (the exact grant, policy or constraint line).

## Part 2. Full journeys

Trace each journey through the code (routes, loaders/actions, components, server helpers, SQL functions). For each step, list what can fail: errors shown to the user, silent failures, wrong data, missing permission, missing validation, race conditions, or broken edge cases.

**Seller**
- sign up, onboarding (all 6 steps), document upload/replace/delete, submit for review;
- verification, store settings, logo/banner upload;
- add/edit product with images, video and variants, product approval;
- stock, orders received, order status changes, returns/exchanges, payouts/commission, notifications.

**Buyer**
- register/login (email, phone OTP, Google), browse, search, category, product page;
- cart, checkout, address, payment, place order;
- order list/detail, cancel, return/exchange, reviews, wishlist, account profile and avatar upload.

**Admin**
- login and guards, dashboard;
- vendors (review, documents, approve/reject/suspend), products (approval, edit);
- orders (view, status, refunds), returns, users, categories/attributes, settings, messages/emails, reports.

## Part 3. Security

- Authorization in every loader/action and API route:
  - Can a user read or change another user's or another store's data by changing an id?
  - Are admin routes protected server-side?
- Service-role usage: where it bypasses RLS, is there a proper check first?
- File uploads: type sniffing, size limits, virus scan fail-closed, path traversal, signed URL exposure of private documents.
- XSS (`dangerouslySetInnerHTML`, rich text sanitization), open redirects (`next=` params), CSRF on state-changing endpoints, rate limits on OTP/login.
- RLS gaps in the snapshot:
  - tables with RLS disabled;
  - policies that are too broad (for example `using (true)` on sensitive tables);
  - SECURITY DEFINER functions without auth checks or without a fixed `search_path`.
- Secrets or the service key reaching the client bundle.

## Part 4. Speed

- N+1 queries in loaders, sequential awaits that could be parallel, and missing indexes for common filters (compare queries with indexes in the snapshot).
- Large client bundles and heavy pages, missing pagination, and images without sizes or lazy loading.
- Cache headers.

## Deliverable

Write the report as **`audit/full-2026-11-30/REPORT.md`, in English**. Structure:

1. **Summary.** The count of findings by severity.
2. **Findings**, ordered by severity: Critical (live feature broken or data/security exposure), High, Medium, Low. Each finding has:
   - an id;
   - a title;
   - the journey (seller/buyer/admin/all);
   - the area (permissions/upload/products/checkout/orders/security/speed/...);
   - `file:line` evidence, plus the exact snapshot line for DB issues;
   - why it fails, with the concrete user action that triggers it;
   - the suggested fix (described, not applied);
   - confidence (Confirmed / Likely / Needs live check).
3. **The Part 1 write-site table.**
4. **A short list of the checks you could not do statically** and that need a live test.

Only report real problems with evidence. No style nitpicks. If something looks wrong but you are not sure, mark it "Needs live check" rather than guessing.
