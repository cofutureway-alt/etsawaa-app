begin;

-- H-04 / H-05 / H-06: final objects are written only after server scanning.
REVOKE INSERT, UPDATE ON storage.objects FROM anon, authenticated;
REVOKE INSERT ON public.contact_messages FROM anon, authenticated;
DROP POLICY IF EXISTS media_owner_insert ON storage.objects;
DROP POLICY IF EXISTS media_owner_update ON storage.objects;
CREATE OR REPLACE FUNCTION public.fn_storage_evidence_mutable(p_bucket text,p_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT NOT EXISTS (SELECT 1 FROM public.vendor_documents WHERE bucket=p_bucket AND path=p_name AND status='verified');
$$;
REVOKE ALL ON FUNCTION public.fn_storage_evidence_mutable(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_storage_evidence_mutable(text,text) TO authenticated, service_role;
DROP POLICY IF EXISTS audit_evidence_delete ON storage.objects;
CREATE POLICY audit_evidence_delete ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated USING (public.fn_actor_active() AND public.fn_storage_evidence_mutable(bucket_id,name));
DROP POLICY IF EXISTS audit_evidence_update ON storage.objects;
CREATE POLICY audit_evidence_update ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.fn_actor_active() AND public.fn_storage_evidence_mutable(bucket_id,name)) WITH CHECK (public.fn_storage_evidence_mutable(bucket_id,name));

-- Use the caller's existing table ACLs and RLS for every reference.
CREATE OR REPLACE FUNCTION public.fn_media_usage(p_path text) RETURNS TABLE(ref_type text, ref_label text)
    LANGUAGE sql SECURITY INVOKER
    SET search_path TO 'public'
    AS $$
  select 'category' as ref_type, coalesce(name_ar, slug_ar) as ref_label
    from public.categories where thumb_path = p_path and deleted_at is null
  union all
  select 'brand', coalesce(name_ar, slug_ar)
    from public.brands where thumb_path = p_path and deleted_at is null
  union all
  select 'attribute_option', coalesce(label_ar, code)
    from public.attribute_options where image_path = p_path and deleted_at is null
  union all
  select 'product', coalesce(nullif(name_ar, ''), name_en)
    from public.products where deleted_at is null
     and id in (select product_id from public.product_media where path = p_path)
  union all
  select 'variant_image', coalesce(nullif(name_ar, ''), name_en)
    from public.products where deleted_at is null
     and id in (select v.product_id from public.variants v where v.image_path = p_path and v.deleted_at is null)
  union all
  select 'blog_post', coalesce(nullif(title_ar, ''), title_en)
    from public.blog_posts where coalesce(cover_path, '') = p_path
  union all
  select 'banner', coalesce(nullif(title_ar, ''), title_en, image_path)
    from public.banners where image_path = p_path
  union all
  select 'profile_avatar', coalesce(nullif(full_name, ''), 'user')
    from public.profiles where avatar_url = p_path
  union all
  select 'profile_banner', coalesce(nullif(full_name, ''), 'user')
    from public.profiles where banner_url = p_path
  union all
  select 'vendor_logo', coalesce(store_name_ar, store_name_en)
    from public.vendors where coalesce(logo_path, '') = p_path or coalesce(banner_path, '') = p_path
  limit 50;
$$;
REVOKE ALL ON FUNCTION public.fn_media_usage(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_media_usage(text) TO authenticated, service_role;

commit;
