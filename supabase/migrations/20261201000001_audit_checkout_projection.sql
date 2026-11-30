begin;

-- C-01: extend the existing public storefront projection; no raw vendor grants.
CREATE OR REPLACE FUNCTION public.fn_storefront_can_sell(p_vendor uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT public.vendor_can_sell(p_vendor) AND NOT public.fn_packaging_order_cap_reached(p_vendor)
   AND EXISTS(SELECT 1 FROM public.vendors WHERE id=p_vendor AND NOT hidden_from_listings);
$$;
REVOKE ALL ON FUNCTION public.fn_storefront_can_sell(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_storefront_can_sell(uuid) TO anon,authenticated,service_role;

CREATE OR REPLACE VIEW public.v_storefront_stores AS
 SELECT v.id,
    v.slug,
    v.store_name_ar,
    v.store_name_en,
    v.short_desc_ar,
    v.short_desc_en,
    v.logo_path,
    v.banner_path,
    v.status,
    (v.is_featured OR v.featured_permanent OR ((v.featured_until IS NOT NULL) AND (v.featured_until > now())) OR (EXISTS ( SELECT 1
           FROM public.ad_campaigns ac
          WHERE ((ac.vendor_id = v.id) AND (ac.status = 'active'::text) AND (ac.ends_at > now()))))) AS is_featured,
    v.hidden_from_listings,
    ((v.status = 'active'::text) AND (NOT v.hidden_from_listings)) AS is_listable,
    v.category_ids,
    lvl.name_ar AS level_name_ar,
    lvl.name_en AS level_name_en,
    lvl.icon AS level_icon,
    r.rating_avg,
    r.rating_count,
    pc.product_count,
    aev.event_id AS refused_event_id,
    aev.name_ar AS refused_event_name_ar,
    aev.name_en AS refused_event_name_en,
    lvl.color AS level_color,
    ((v.status = 'active'::text) AND (NOT v.hidden_from_listings) AND (v.team_listed OR (NOT (EXISTS ( SELECT 1
           FROM public.profiles team_owner
          WHERE ((team_owner.id = v.owner_id) AND (team_owner.role = ANY (ARRAY['admin'::text, 'staff'::text])))))))) AS in_store_lists
,
    public.fn_storefront_can_sell(v.id) AS can_sell
   FROM ((((public.vendors v
     LEFT JOIN public.vendor_levels lvl ON ((lvl.id = v.level_id)))
     LEFT JOIN LATERAL ( SELECT round(avg(rw.rating), 1) AS rating_avg,
            (count(*))::integer AS rating_count
           FROM public.reviews rw
          WHERE ((rw.vendor_id = v.id) AND (rw.status = 'published'::text))) r ON (true))
     LEFT JOIN LATERAL ( SELECT (count(*))::integer AS product_count
           FROM public.products p
          WHERE ((p.vendor_id = v.id) AND (p.status = 'approved'::text) AND (p.deleted_at IS NULL))) pc ON (true))
     LEFT JOIN public.v_active_event_vendors aev ON (((aev.vendor_id = v.id) AND (aev.status = 'refused'::text))))
  WHERE (v.status = ANY (ARRAY['active'::text, 'suspended'::text]));

commit;
