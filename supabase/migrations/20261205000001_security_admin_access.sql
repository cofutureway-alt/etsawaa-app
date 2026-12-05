BEGIN;

-- The dashboard already reads financial statistics via the admin-only RPC.
-- Keep the legacy views available to internal owners and service-only consumers.
REVOKE ALL ON public.v_admin_daily_sales, public.v_admin_kpis, public.v_admin_top_vendors
  FROM PUBLIC, anon, authenticated;

-- Prepare the server-side audit writer before deploying the new callers.
GRANT INSERT ON public.audit_logs TO service_role;

COMMIT;
