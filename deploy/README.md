# Production (etsawaa.com)

- **Where:** VPS 77.216.145.160, folder `/opt/etsawaa` (Docker container `etsawaa-app`, no public port).
- **In front:** Cloudflare (proxied, SSL mode Full) → `supabase-caddy` → `etsawaa-app:3000`.
  Caddy site config: `/opt/supabase/volumes/proxy/caddy/etsawaa.caddy` (imported by the Supabase Caddyfile; `tls internal`).
- **Secrets:** only in `/opt/etsawaa/.env` on the server (owner uid 1000, mode 600). Never commit them.
- **Deploy:** `bash deploy/deploy.sh` (Git Bash). Builds locally with `SITE_URL=https://etsawaa.com`, uploads `build/` only.
- **Logs:** `ssh … 'docker logs --tail 100 etsawaa-app'`
- **Windows builds:** `scripts/fix-build-paths.mjs` (postbuild) rewrites the baked `build\client` path so assets resolve on Linux.

## Security remediation release order

1. Apply `20261205000001_security_admin_access` and `20261205000002_scope_settings_writes`. The first migration closes the old financial views and gives the application service role the audit insert grant. The current dashboard already reads through `fn_admin_dashboard`.
2. Deploy the application and verify an authorized operation records its audit event using the viewer's ID. Verify the password and invitation flows in staging. A custom Rasvio endpoint, if used, now comes from the server's `RASVIO_API_BASE` setting. The default endpoint stays the same.
3. Apply `20261205000003_restrict_audit_rpc` after the new application is active. Keep that restriction in place during a rollback and use an application version with the new audit writer.
   Apply `20261205000004_scope_order_document_logging` next. The RPC signature stays the same. Verify that staff and vendors can log documents within their existing scope.
4. In the separately managed GoTrue deployment, enable `GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_CURRENT_PASSWORD=true` after staging confirms ordinary password changes, email recovery and invitations. The application forwards the current password for an ordinary change. The GoTrue setting also protects calls made directly to the Auth API.
5. Apply `20261205000005_bind_phone_recovery_factor` once the app sends the account ID with phone reset code checks. Validate request and confirmation with a verified recovery number in staging before enabling the Rasvio recovery channel. The application release is compatible with the older RPC while the migration is pending.
