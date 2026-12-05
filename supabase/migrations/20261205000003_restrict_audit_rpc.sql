BEGIN;

-- Deploy the server-side audit writer before this migration. Database
-- operations continue to use the internal function as their definer owner.
REVOKE ALL ON FUNCTION public.fn_audit(text, text, text, jsonb, jsonb)
  FROM PUBLIC, anon, authenticated;

COMMIT;
