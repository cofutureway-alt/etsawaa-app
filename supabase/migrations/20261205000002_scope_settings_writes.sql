BEGIN;

-- End-user writes are scoped to the settings each panel section owns.
-- Cross-domain, unrecognized and integration-critical keys are admin-only.
CREATE FUNCTION public.fn_can_write_setting(p_key text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT public.is_admin() OR CASE
    WHEN p_key IN ('site.general', 'settings.design', 'media')
      THEN public.has_permission('settings.general')
    WHEN p_key IN ('vendors', 'verification', 'wallet', 'pickup', 'returns',
                   'packaging', 'shipping_rules', 'site.social', 'site.contact')
      THEN public.has_permission('settings.sections')
    WHEN p_key = 'documents' THEN public.has_permission('settings.documents')
    ELSE false
  END;
$$;
REVOKE ALL ON FUNCTION public.fn_can_write_setting(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_can_write_setting(text) TO authenticated;

ALTER POLICY settings_write_permissioned ON public.settings
  WITH CHECK (public.fn_can_write_setting(key));
ALTER POLICY settings_update_permissioned ON public.settings
  USING (public.fn_can_write_setting(key)) WITH CHECK (public.fn_can_write_setting(key));
ALTER POLICY settings_delete_permissioned ON public.settings
  USING (public.fn_can_write_setting(key));

COMMIT;
