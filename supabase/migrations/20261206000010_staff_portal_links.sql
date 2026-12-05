BEGIN;

-- Owner request (2026-12-05): each employee links their employee-portal account to their
-- etsawaa.com account. The portal knows which employee brought each store (by store link);
-- the site keeps a synced copy so the stores page shows who added, approved and last acted.
-- Rows are written only by the server (service role) after the portal confirms them.

CREATE TABLE public.staff_portal_links (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  portal_employee_id uuid NOT NULL UNIQUE,
  portal_name text NOT NULL,
  portal_role text,
  linked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.vendor_staff_attribution (
  vendor_id uuid PRIMARY KEY REFERENCES public.vendors(id) ON DELETE CASCADE,
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  added_by_name text NOT NULL,
  portal_employee_id uuid,
  portal_business_id uuid,
  onboarded_on date,
  synced_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.staff_portal_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vendor_staff_attribution ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_portal_links, public.vendor_staff_attribution FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.staff_portal_links, public.vendor_staff_attribution TO authenticated;
GRANT ALL ON public.staff_portal_links, public.vendor_staff_attribution TO service_role;

CREATE POLICY staff_portal_links_read ON public.staff_portal_links FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.has_permission('vendors.view'));
CREATE POLICY vendor_staff_attribution_read ON public.vendor_staff_attribution FOR SELECT TO authenticated
  USING (public.has_permission('vendors.view'));

-- The last action a staff member or administrator took on each store (review, edit, documents,
-- grace, suspension...). The store owner's own edits are not counted.
CREATE FUNCTION public.fn_vendor_last_staff_actions(p_vendor_ids uuid[])
RETURNS TABLE(vendor_id uuid, actor uuid, actor_name text, actor_avatar text, action text, acted_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission('vendors.view') THEN
    RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT DISTINCT ON (x.vid) x.vid, a.actor, p.full_name, p.avatar_url, a.action, a.created_at
  FROM public.audit_logs a
  CROSS JOIN LATERAL (
    SELECT CASE
      WHEN a.entity = 'vendors' THEN a.entity_id
      WHEN a.entity = 'vendor_documents' THEN coalesce(a.after->>'vendor_id', a.before->>'vendor_id')
    END AS vid_text
  ) e
  CROSS JOIN LATERAL (SELECT e.vid_text::uuid AS vid WHERE e.vid_text ~* '^[0-9a-f-]{36}$') x
  JOIN public.profiles p ON p.id = a.actor AND p.role IN ('staff', 'admin')
  JOIN public.vendors v ON v.id = x.vid AND v.owner_id IS DISTINCT FROM a.actor
  WHERE a.entity IN ('vendors', 'vendor_documents')
    AND x.vid = ANY (p_vendor_ids)
  ORDER BY x.vid, a.created_at DESC;
END $$;
REVOKE ALL ON FUNCTION public.fn_vendor_last_staff_actions(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_vendor_last_staff_actions(uuid[]) TO authenticated, service_role;

COMMIT;
