begin;

-- C-04: drafts are created by fn_vendor_autosave only.
REVOKE INSERT ON public.vendors FROM authenticated;
CREATE OR REPLACE FUNCTION public.fn_vendor_insert_defaults() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF coalesce(auth.role(), '') = 'service_role' OR public.has_permission('vendors.create') THEN RETURN NEW; END IF;
  NEW.status := 'draft'; NEW.verification_status := 'unverified';
  NEW.verification_note := NULL; NEW.rejection_reason := NULL; NEW.reviewed_by := NULL; NEW.reviewed_at := NULL;
  NEW.level_id := NULL; NEW.is_featured := false; NEW.featured_permanent := false; NEW.featured_until := NULL;
  NEW.commission_mode := 'inherit'; NEW.commission_fixed_percent := NULL;
  NEW.allow_direct_publish := false; NEW.can_change_order_status := true;
  NEW.hidden_from_listings := false; NEW.team_listed := false; NEW.team_products_hidden := false;
  NEW.ban_reason := NULL; NEW.hidden_reason := NULL; NEW.suspension_reason := NULL; NEW.suspended_at := NULL;
  NEW.grace_until := NULL; NEW.grace_started_at := NULL;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.fn_vendor_insert_defaults() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS audit_vendor_insert_defaults ON public.vendors;
CREATE TRIGGER audit_vendor_insert_defaults BEFORE INSERT ON public.vendors FOR EACH ROW EXECUTE FUNCTION public.fn_vendor_insert_defaults();

commit;
