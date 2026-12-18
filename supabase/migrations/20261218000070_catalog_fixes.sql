begin;

-- #8 F-ed052cb53a: reject repeated axes/options and cap the combination count
CREATE OR REPLACE FUNCTION public.fn_generate_variants(p_product_id uuid, p_axes jsonb, p_defaults jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user        uuid := auth.uid();
  v_vendor_id   uuid;
  v_status      text;
  v_axis        jsonb;
  v_attr        record;
  v_opt         uuid;
  v_combos      jsonb;   -- array of arrays of option uuids
  v_new_combos  jsonb;
  v_combo       jsonb;
  v_key         text;
  v_exists      text;    -- 'live' | 'tombstone'
  v_inserted    integer := 0;
  v_removed     integer := 0;
  v_skipped     jsonb := '[]'::jsonb;
  v_price       integer := nullif(p_defaults ->> 'price_piastres', '')::int;
  v_sale        integer := nullif(p_defaults ->> 'sale_price_piastres', '')::int;
  v_i           integer;
  v_j           integer;
  v_sorted      text;
  v_seen_attrs  uuid[] := '{}'::uuid[];
  v_total       bigint := 1;
  v_n_opts      integer;
  v_max_combos  constant integer := 200;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  select vendor_id, status into v_vendor_id, v_status from public.products where id = p_product_id;
  if v_vendor_id is null then
    raise exception 'product not found';
  end if;
  if not exists (select 1 from public.vendors where id = v_vendor_id and owner_id = v_user) then
    raise exception 'not allowed: not your product' using errcode = '42501';
  end if;
  if v_status not in ('draft', 'rejected') then
    raise exception 'variants are locked for products in status %', v_status;
  end if;
  if v_sale is not null and v_price is not null and v_sale >= v_price then
    raise exception 'sale price must be lower than the price';
  end if;

  -- validate axes against the leaf template (variant axes, admin dictionary)
  if jsonb_typeof(p_axes) <> 'array' then
    raise exception 'axes must be an array';
  end if;
  for v_axis in select * from jsonb_array_elements(p_axes) loop
    if jsonb_typeof(v_axis -> 'option_ids') is distinct from 'array' then
      raise exception 'axis option_ids must be an array';
    end if;
    select * into v_attr from public.attribute_defs
      where id = (v_axis ->> 'attribute_id')::uuid and is_variant_axis and deleted_at is null;
    if v_attr.id is null then
      raise exception 'attribute % is not a variant axis of the template', v_axis ->> 'attribute_id';
    end if;
    if not public.fn_attr_in_template(
      v_attr.id,
      (select leaf_category_id from public.products where id = p_product_id)
    ) then
      raise exception 'attribute % is not linked to this category', v_attr.code;
    end if;
    if jsonb_array_length(v_axis -> 'option_ids') > 200 then
      raise exception 'too many variant combinations (max %)', v_max_combos;
    end if;
    for v_opt in select jsonb_array_elements_text(v_axis -> 'option_ids')::uuid loop
      if not exists (
        select 1 from public.attribute_options
        where id = v_opt and attribute_id = v_attr.id and deleted_at is null
      ) then
        raise exception 'option % is not an option of attribute %', v_opt, v_attr.code;
      end if;
    end loop;
    if jsonb_array_length(v_axis -> 'option_ids') = 0 then
      raise exception 'axis % has no selected options', v_attr.code;
    end if;
    -- F-ed052cb53a: one row per attribute, no repeated option, bounded product
    if v_attr.id = any(v_seen_attrs) then
      raise exception 'axis % is repeated', v_attr.code;
    end if;
    v_seen_attrs := v_seen_attrs || v_attr.id;
    select count(distinct value), count(*) into v_n_opts, v_i
      from jsonb_array_elements_text(v_axis -> 'option_ids') value;
    if v_n_opts <> v_i then
      raise exception 'axis % repeats an option', v_attr.code;
    end if;
    v_total := v_total * v_n_opts;
    if v_total > v_max_combos then
      raise exception 'too many variant combinations (max %)', v_max_combos;
    end if;
  end loop;

  -- cartesian product of the selected options (ordered by axis order)
  v_combos := jsonb_build_array('[]'::jsonb);
  for v_axis in select * from jsonb_array_elements(p_axes) loop
    v_new_combos := '[]'::jsonb;
    for v_i in 0..jsonb_array_length(v_combos) - 1 loop
      for v_opt in select jsonb_array_elements_text(v_axis -> 'option_ids')::uuid loop
        v_new_combos := v_new_combos || jsonb_build_array(
          (select coalesce(jsonb_agg(value order by value), '[]'::jsonb)
             from jsonb_array_elements(v_combos -> v_i) value) || to_jsonb(v_opt)
        );
      end loop;
    end loop;
    v_combos := v_new_combos;
  end loop;

  -- diff against the desired set
  if jsonb_array_length(p_axes) = 0 then
    -- no axes: ensure exactly one plain row (TV case, option_key='')
    if not exists (select 1 from public.variants where product_id = p_product_id and option_key = '') then
      insert into public.variants (product_id, option_key, option_ids, price_piastres, sale_price_piastres)
      values (p_product_id, '', '{}', v_price, v_sale);
      v_inserted := v_inserted + 1;
    end if;
  else
    -- insert missing combos (skip tombstoned ones — never resurrect silently)
    for v_i in 0..jsonb_array_length(v_combos) - 1 loop
      v_combo := v_combos -> v_i;
      -- option_key is the sorted id list, joined (canonical combination key)
      select string_agg(el #>> '{}', ',' order by el #>> '{}')
        into v_sorted
        from jsonb_array_elements(v_combo) el;
      select case
        when exists (select 1 from public.variants where product_id = p_product_id and option_key = v_sorted and deleted_at is null) then 'live'
        when exists (select 1 from public.variants where product_id = p_product_id and option_key = v_sorted) then 'tombstone'
        else 'new' end
      into v_exists;
      if v_exists = 'new' then
        insert into public.variants (product_id, option_key, option_ids, price_piastres, sale_price_piastres)
        values (
          p_product_id,
          v_sorted,
          (select coalesce(array_agg((el #>> '{}')::uuid order by el #>> '{}'), '{}'::uuid[]) from jsonb_array_elements(v_combo) el),
          v_price, v_sale
        );
        v_inserted := v_inserted + 1;
      elsif v_exists = 'tombstone' then
        v_skipped := v_skipped || to_jsonb(v_sorted);
      end if;
    end loop;

    -- tombstone live rows outside the desired set (UI confirms before calling)
    with desired as (
      select string_agg(el #>> '{}', ',' order by el #>> '{}') as k
      from jsonb_array_elements(v_combos) arr, jsonb_array_elements(arr) el
      group by arr
    )
    update public.variants set deleted_at = now()
    where product_id = p_product_id and deleted_at is null and option_key <> ''
      and option_key not in (select k from desired);
    get diagnostics v_removed = row_count;
  end if;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, 'variants.generate', 'products', p_product_id::text,
          jsonb_build_object('inserted', v_inserted, 'removed', v_removed, 'skipped', v_skipped));

  return jsonb_build_object('inserted', v_inserted, 'removed', v_removed, 'skipped', v_skipped);
end $function$
;

-- #59 #60 F-a3607205df F-dad2dcdfe9: same status gate as fn_save_variants, product row locked
CREATE OR REPLACE FUNCTION public.fn_restore_variants(p_product_id uuid, p_keys text[])
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_n integer := 0;
  v_status text;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  select p.status into v_status
    from public.products p join public.vendors v on v.id = p.vendor_id
   where p.id = p_product_id and v.owner_id = v_user
   for update of p;
  if v_status is null then
    raise exception 'not allowed: not your product' using errcode = '42501';
  end if;
  if v_status not in ('draft', 'rejected') then
    raise exception 'variants are locked for products in status %', v_status;
  end if;
  update public.variants set deleted_at = null
  where product_id = p_product_id and deleted_at is not null and option_key = any(p_keys)
    and not exists (
      select 1 from public.variants live
      where live.product_id = variants.product_id and live.option_key = variants.option_key and live.deleted_at is null
    );
  get diagnostics v_n = row_count;
  return v_n;
end $function$
;

-- #61 #66 #67 F-af7db1cdad F-115b8d5d5a F-40a84f4486: moderation columns are admin-owned
CREATE OR REPLACE FUNCTION public.fn_products_guard_privileged()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  if current_user <> 'authenticated' or public.has_permission('products.edit') then
    return new;
  end if;
  -- F-af7db1cdad: a permanently rejected product is locked for the vendor
  if tg_op = 'UPDATE' and old.rejected_final then
    raise exception 'product_rejected_final: this product was rejected permanently' using errcode = 'P0001';
  end if;
  if tg_op = 'INSERT' then
    new.featured_permanent := false;
    new.featured_until     := null;
    new.featured_by_vendor := false;
    new.event_hidden       := false;
    new.published_at       := null;
    new.submitted_at       := null;
    new.rejection_reason   := null;
    new.admin_note         := null;
    new.source             := 'vendor';
    new.deleted_at         := null;
    new.rejected_final     := false;
    new.review_note        := null;
    new.reviewed_at        := null;
    new.reviewed_by        := null;
    new.created_at         := now();
  else
    new.featured_permanent := old.featured_permanent;
    new.featured_until     := old.featured_until;
    new.featured_by_vendor := old.featured_by_vendor;
    new.event_hidden       := old.event_hidden;
    new.published_at       := old.published_at;
    new.submitted_at       := old.submitted_at;
    new.rejection_reason   := old.rejection_reason;
    new.admin_note         := old.admin_note;
    new.source             := old.source;
    new.created_at         := old.created_at;
    new.vendor_id          := old.vendor_id;
    new.rejected_final     := old.rejected_final;
    new.review_note        := old.review_note;
    new.reviewed_at        := old.reviewed_at;
    new.reviewed_by        := old.reviewed_by;
    new.deleted_at         := old.deleted_at;
  end if;
  return new;
end
$function$
;

-- #118 F-751beb29bd: owner-only, and the target store must be operational
CREATE OR REPLACE FUNCTION public.fn_vendor_reopen_product(p_product_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_product public.products%rowtype;
  v_vstatus text;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act
  perform public.fn_assert_my_store_operational();
  if v_user is null then raise exception 'not allowed' using errcode = '42501'; end if;
  -- owner only; store staff cannot unpublish products
  select p.* into v_product from public.products p
   where p.id = p_product_id and p.deleted_at is null
     and exists (select 1 from public.vendors v where v.id = p.vendor_id and v.owner_id = v_user);
  if v_product.id is null then raise exception 'not allowed: not your product' using errcode = '42501'; end if;
  select v.status into v_vstatus from public.vendors v where v.id = v_product.vendor_id;
  if v_vstatus = 'suspended' then
    raise exception 'store_suspended' using errcode = 'P0001';
  end if;
  if v_vstatus in ('rejected', 'declined') then
    raise exception 'onboarding_locked' using errcode = 'P0001';
  end if;
  if v_product.status not in ('approved', 'pending') then
    return jsonb_build_object('ok', false, 'reason', 'not_reopenable', 'status', v_product.status);
  end if;

  update public.products set status = 'draft', submitted_at = null, updated_at = now() where id = p_product_id;
  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (v_user, 'product.reopened', 'products', p_product_id::text,
          jsonb_build_object('status', v_product.status),
          jsonb_build_object('status', 'draft', 'was_live', v_product.status = 'approved'));
  return jsonb_build_object('ok', true, 'from', v_product.status);
end $function$
;

-- #17 F-2d4a5d7a20: the public view must not return event-hidden or refused-event products
-- (CREATE OR REPLACE keeps the existing anon/authenticated SELECT grants)
CREATE OR REPLACE VIEW public.v_storefront_products AS
 SELECT p.id,
    p.slug_ar,
    p.slug_en,
    p.name_ar,
    p.name_en,
    p.short_ar,
    p.short_en,
    p.leaf_category_id,
    cat.name_ar AS category_name_ar,
    cat.name_en AS category_name_en,
    cat.slug_ar AS category_slug_ar,
    cat.slug_en AS category_slug_en,
    p.brand_id,
    b.name_ar AS brand_name_ar,
    b.name_en AS brand_name_en,
    p.vendor_id,
    v.slug AS vendor_slug,
    v.store_name_ar,
    v.store_name_en,
    v.logo_path AS vendor_logo_path,
    lvl.name_ar AS level_name_ar,
    lvl.name_en AS level_name_en,
    lvl.icon AS level_icon,
    img.path AS main_image_path,
    pr.min_price_piastres,
    pr.min_sale_price_piastres,
    pr.has_sale,
    GREATEST(COALESCE(evp.percent, 0), COALESCE(evc.percent, 0)) AS event_percent,
        CASE
            WHEN (COALESCE(evp.percent, 0) >= COALESCE(evc.percent, 0)) THEN evp.max_piastres
            ELSE evc.max_piastres
        END AS event_max_piastres,
    st.stock_total,
    r.rating_avg,
    r.rating_count,
    (p.featured_permanent OR (EXISTS ( SELECT 1
           FROM public.product_home_picks hp
          WHERE ((hp.product_id = p.id) AND (hp.section = 'featured'::text) AND ((hp.starts_at IS NULL) OR (hp.starts_at <= now())) AND ((hp.ends_at IS NULL) OR (hp.ends_at > now()))))) OR ((p.featured_until IS NOT NULL) AND (p.featured_until > now())) OR (p.featured_by_vendor AND (public.fn_vendor_featured_slots(p.vendor_id) > 0)) OR (EXISTS ( SELECT 1
           FROM (public.ad_campaigns ac
             LEFT JOIN public.ad_packages ap ON ((ap.id = ac.package_id)))
          WHERE ((ac.product_id = p.id) AND (ac.status = 'active'::text) AND (ac.ends_at > now()) AND ((ap.placement = 'featured_product'::text) OR (ac.placement = ANY (ARRAY['home_section'::text, 'category_featured'::text]))))))) AS is_featured,
    p.event_hidden AS is_event_hidden,
    (EXISTS ( SELECT 1
           FROM public.v_active_event_vendors aev
          WHERE ((aev.vendor_id = v.id) AND (aev.status = 'refused'::text)))) AS vendor_event_refused,
    ((NOT p.event_hidden) AND (NOT (EXISTS ( SELECT 1
           FROM public.v_active_event_vendors aev
          WHERE ((aev.vendor_id = v.id) AND (aev.status = 'refused'::text)))))) AS is_listable,
    p.published_at,
    p.created_at,
        CASE
            WHEN (EXISTS ( SELECT 1
               FROM public.variant_groups gs
              WHERE ((gs.product_id = p.id) AND (gs.deleted_at IS NULL) AND (gs.shade_option_id IS NOT NULL)))) THEN COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', so.id, 'hex', so.color_hex, 'label_ar', concat_ws(' '::text, so.shade_code, so.label_ar), 'label_en', concat_ws(' '::text, so.shade_code, so.label_en), 'image', ( SELECT m.path
                       FROM public.variant_group_media m
                      WHERE (m.group_id = sg.id)
                      ORDER BY m."position"
                     LIMIT 1)) ORDER BY sg.sort) AS jsonb_agg
               FROM (public.variant_groups sg
                 JOIN public.attribute_options so ON ((so.id = sg.shade_option_id)))
              WHERE ((sg.product_id = p.id) AND (sg.deleted_at IS NULL) AND (EXISTS ( SELECT 1
                       FROM public.variants vs
                      WHERE ((vs.group_id = sg.id) AND (vs.deleted_at IS NULL) AND vs.is_active))))), '[]'::jsonb)
            ELSE COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', x.id, 'hex', x.color_hex, 'label_ar', x.label_ar, 'label_en', x.label_en, 'image', x.image) ORDER BY x.sort) AS jsonb_agg
               FROM ( SELECT DISTINCT ON (g.color_option_id) o.id,
                        o.color_hex,
                        o.label_ar,
                        o.label_en,
                        g.sort,
                        ( SELECT m.path
                               FROM public.variant_group_media m
                              WHERE (m.group_id = g.id)
                              ORDER BY m."position"
                             LIMIT 1) AS image
                       FROM (public.variant_groups g
                         JOIN public.attribute_options o ON ((o.id = g.color_option_id)))
                      WHERE ((g.product_id = p.id) AND (g.deleted_at IS NULL) AND (EXISTS ( SELECT 1
                                FROM public.variants vv
                               WHERE ((vv.group_id = g.id) AND (vv.deleted_at IS NULL) AND vv.is_active))))
                      ORDER BY g.color_option_id, g.sort) x), '[]'::jsonb)
        END AS colors,
    pr.min_regular_piastres,
    pr.max_discount_percent,
    (COALESCE(( SELECT sum(oi.qty) AS sum
           FROM (public.order_items oi
             JOIN public.orders o ON ((o.id = oi.order_id)))
          WHERE ((oi.product_id = p.id) AND (o.status <> ALL (ARRAY['cancelled'::text, 'pending_payment'::text])))), (0)::bigint))::integer AS sold_count,
    ( SELECT sv.id
           FROM public.variants sv
          WHERE ((sv.product_id = p.id) AND (sv.deleted_at IS NULL) AND sv.is_active AND (( SELECT count(*) AS count
                    FROM public.variants c2
                   WHERE ((c2.product_id = p.id) AND (c2.deleted_at IS NULL) AND c2.is_active)) = 1))
         LIMIT 1) AS single_variant_id,
    ( SELECT (count(*))::integer AS count
           FROM public.variant_groups sc
          WHERE ((sc.product_id = p.id) AND (sc.deleted_at IS NULL) AND (sc.shade_option_id IS NOT NULL) AND (EXISTS ( SELECT 1
                    FROM public.variants vs2
                   WHERE ((vs2.group_id = sc.id) AND (vs2.deleted_at IS NULL) AND vs2.is_active))))) AS shade_count,
    COALESCE(( SELECT (max(v5.price_piastres) > min(v5.price_piastres))
           FROM public.variants v5
          WHERE ((v5.product_id = p.id) AND (v5.deleted_at IS NULL) AND v5.is_active AND (v5.price_piastres IS NOT NULL))), false) AS has_price_range
   FROM ((((((((((public.products p
     JOIN public.vendors v ON ((v.id = p.vendor_id)))
     LEFT JOIN public.categories cat ON ((cat.id = p.leaf_category_id)))
     LEFT JOIN public.brands b ON ((b.id = p.brand_id)))
     LEFT JOIN public.vendor_levels lvl ON ((lvl.id = v.level_id)))
     LEFT JOIN LATERAL ( SELECT pm.path
           FROM public.product_media pm
          WHERE ((pm.product_id = p.id) AND (pm.kind = 'image'::text))
          ORDER BY pm."position"
         LIMIT 1) img ON (true))
     LEFT JOIN LATERAL ( SELECT min(
                CASE
                    WHEN ((COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now()) AND (v2.sale_price_piastres < v2.price_piastres) AND ((COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL) OR (COALESCE(v2.sale_ends_at, p.sale_ends_at) > now())) AND (v2.sale_price_piastres IS NOT NULL)) THEN LEAST(v2.price_piastres, v2.sale_price_piastres)
                    ELSE v2.price_piastres
                END) AS min_price_piastres,
            min(
                CASE
                    WHEN ((COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now()) AND (v2.sale_price_piastres < v2.price_piastres) AND ((COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL) OR (COALESCE(v2.sale_ends_at, p.sale_ends_at) > now())) AND (v2.sale_price_piastres IS NOT NULL)) THEN v2.sale_price_piastres
                    ELSE NULL::integer
                END) AS min_sale_price_piastres,
            bool_or(((COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now()) AND (v2.sale_price_piastres < v2.price_piastres) AND ((COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL) OR (COALESCE(v2.sale_ends_at, p.sale_ends_at) > now())) AND (v2.sale_price_piastres IS NOT NULL))) AS has_sale,
            min(v2.price_piastres) AS min_regular_raw,
            (array_agg(v2.price_piastres ORDER BY
                CASE
                    WHEN ((COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now()) AND (v2.sale_price_piastres < v2.price_piastres) AND ((COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL) OR (COALESCE(v2.sale_ends_at, p.sale_ends_at) > now())) AND (v2.sale_price_piastres IS NOT NULL)) THEN v2.sale_price_piastres
                    ELSE v2.price_piastres
                END, v2.price_piastres))[1] AS min_regular_piastres,
            (COALESCE(max(
                CASE
                    WHEN ((COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now()) AND (v2.sale_price_piastres < v2.price_piastres) AND ((COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL) OR (COALESCE(v2.sale_ends_at, p.sale_ends_at) > now())) AND (v2.sale_price_piastres IS NOT NULL)) THEN round(((((v2.price_piastres - v2.sale_price_piastres))::numeric * (100)::numeric) / (v2.price_piastres)::numeric))
                    ELSE NULL::numeric
                END), (0)::numeric))::integer AS max_discount_percent
           FROM public.variants v2
          WHERE ((v2.product_id = p.id) AND (v2.deleted_at IS NULL) AND v2.is_active AND (v2.price_piastres IS NOT NULL))) pr ON (true))
     LEFT JOIN LATERAL ( SELECT COALESCE(sum(v3.stock), (0)::bigint) AS stock_total
           FROM public.variants v3
          WHERE ((v3.product_id = p.id) AND (v3.deleted_at IS NULL) AND v3.is_active)) st ON (true))
     LEFT JOIN LATERAL ( SELECT round(avg(rw.rating), 1) AS rating_avg,
            (count(*))::integer AS rating_count
           FROM public.reviews rw
          WHERE ((rw.product_id = p.id) AND (rw.status = 'published'::text))) r ON (true))
     LEFT JOIN LATERAL ( SELECT d.percent,
            d.max_discount_piastres AS max_piastres
           FROM (public.v_active_event_vendors aev
             JOIN public.event_discounts d ON ((d.event_id = aev.event_id)))
          WHERE ((aev.vendor_id = p.vendor_id) AND (aev.status = 'accepted'::text) AND (d.scope = 'product'::text) AND (d.ref_id = p.id))
          ORDER BY d.percent DESC
         LIMIT 1) evp ON (true))
     LEFT JOIN LATERAL ( SELECT d.percent,
            d.max_discount_piastres AS max_piastres
           FROM (public.v_active_event_vendors aev
             JOIN public.event_discounts d ON ((d.event_id = aev.event_id)))
          WHERE ((aev.vendor_id = p.vendor_id) AND (aev.status = 'accepted'::text) AND (d.scope = 'category'::text) AND public.fn_category_within(p.leaf_category_id, d.ref_id))
          ORDER BY d.percent DESC
         LIMIT 1) evc ON (true))
  WHERE ((p.status = 'approved'::text) AND (p.deleted_at IS NULL) AND (v.status = 'active'::text) AND (v.verification_status <> 'grace_expired'::text) AND (NOT v.hidden_from_listings) AND (NOT (v.team_products_hidden AND (EXISTS ( SELECT 1
           FROM public.profiles team_owner
          WHERE ((team_owner.id = v.owner_id) AND (team_owner.role = ANY (ARRAY['admin'::text, 'staff'::text])))))))
    -- #17 F-2d4a5d7a20: exclude event-hidden products and refused-event vendors
    AND (NOT p.event_hidden)
    AND (NOT (EXISTS ( SELECT 1
           FROM public.v_active_event_vendors aev
          WHERE ((aev.vendor_id = v.id) AND (aev.status = 'refused'::text))))));

-- #90 #115 X-76af92c93f F-1397e03283: event price matches checkout; p_attrs bounded
CREATE OR REPLACE FUNCTION public.fn_search_products(p_q text DEFAULT NULL::text, p_category uuid DEFAULT NULL::uuid, p_brand uuid DEFAULT NULL::uuid, p_attrs jsonb DEFAULT NULL::jsonb, p_price_min integer DEFAULT NULL::integer, p_price_max integer DEFAULT NULL::integer, p_rating numeric DEFAULT NULL::numeric, p_in_stock boolean DEFAULT NULL::boolean, p_sort text DEFAULT 'recommended'::text, p_page integer DEFAULT 1, p_per_page integer DEFAULT 24, p_seed text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_q text;
  v_cat_path text;
  v_total integer := 0;
  v_where_core text;
  v_items jsonb;
  v_facet_brands jsonb;
  v_facet_categories jsonb;
  v_facet_attrs jsonb;
  v_where text;
  v_cat_cond text := '';
  v_brand_cond text := '';
  v_price_cond text := '';
  v_rating_cond text := '';
  v_stock_cond text := '';
  v_attr_cond text := '';
  v_price_expr text := 'coalesce(case when has_sale then min_sale_price_piastres end, min_price_piastres)';
  -- #90 X-76af92c93f: event_max_piastres caps the DISCOUNT (as fn_create_order does)
  v_event_price_expr text := 'case when event_percent > 0 then (' || v_price_expr || ')::bigint - least('
    || 'trunc((' || v_price_expr || ')::numeric * event_percent / 100)::bigint,'
    || ' coalesce(event_max_piastres::bigint, (' || v_price_expr || ')::bigint)) else '
    || v_price_expr || ' end';
  v_attrs jsonb := coalesce(p_attrs, '[]'::jsonb);
  v_attr_elem jsonb;
  v_off integer := greatest(coalesce(p_page, 1) - 1, 0) * least(coalesce(p_per_page, 24), 60);
  v_limit integer := least(coalesce(p_per_page, 24), 60);
  v_order text;
  v_seed text;
  v_recommended_order text;
begin
  -- #115 F-1397e03283: bound the filter input before it reaches the dynamic WHERE
  if jsonb_typeof(v_attrs) is distinct from 'array' then
    v_attrs := '[]'::jsonb;
  end if;
  if jsonb_array_length(v_attrs) > 10 then
    raise exception 'too many attribute filters (max 10)';
  end if;
  for v_attr_elem in select * from jsonb_array_elements(v_attrs) loop
    if jsonb_typeof(v_attr_elem -> 'option_ids') = 'array'
       and jsonb_array_length(v_attr_elem -> 'option_ids') > 50 then
      raise exception 'too many option filters (max 50)';
    end if;
  end loop;

  v_q := btrim(coalesce(p_q, ''));
  if char_length(v_q) > 80 then
    v_q := left(v_q, 80);
  end if;

  -- an unvalidated seed never reaches the ORDER BY text
  if coalesce(p_seed, '') ~ '^[a-z0-9]{1,16}$' then
    v_seed := p_seed;
  else
    v_seed := null;
  end if;
  v_recommended_order := 'is_featured desc, md5(id::text || '
    || quote_literal(coalesce(nullif(v_seed, ''), to_char(now(), 'YYYYMMDDHH24'))) || ')';

  if p_category is not null then
    select path into v_cat_path from public.categories where id = p_category;
    if v_cat_path is null then
      return jsonb_build_object('total', 0, 'page', greatest(coalesce(p_page,1),1), 'per_page', v_limit,
        'items', '[]'::jsonb, 'facets', jsonb_build_object());
    end if;
  end if;

  v_where_core := ' min_price_piastres is not null and is_listable';
  v_where := v_where_core;

  if v_q <> '' then
    v_where := v_where || format($q$
      and (
        public.fn_search_match(concat_ws(' ', name_ar, name_en, brand_name_ar, brand_name_en,
          category_name_ar, category_name_en, store_name_ar, store_name_en), %L)
        or public.fn_tsv_match(id, %L)
        or name_ar %% %L
        or name_en %% %L
        or public.fn_search_shade_hit(id, concat_ws(' ', name_ar, name_en, brand_name_ar, brand_name_en,
          category_name_ar, category_name_en, store_name_ar, store_name_en), %L) is not null
      )$q$, v_q, v_q, v_q, v_q, v_q);
  end if;
  if p_category is not null then
    v_cat_cond := format(
      ' (leaf_category_id = %L::uuid or exists (
         select 1 from public.categories sc
         where sc.id = leaf_category_id and sc.path like %L))',
      p_category::text, v_cat_path || '/%');
    v_where := v_where || ' and' || v_cat_cond;
  end if;
  if p_brand is not null then
    v_brand_cond := format(' and brand_id = %L::uuid', p_brand::text);
    v_where := v_where || v_brand_cond;
  end if;
  if p_price_min is not null or p_price_max is not null then
    if p_price_min is not null then
      v_price_cond := v_price_cond || format(' %s >= %s', v_price_expr, p_price_min::text);
    end if;
    if p_price_max is not null then
      v_price_cond := v_price_cond || (case when v_price_cond <> '' then ' and' else '' end)
        || format(' %s <= %s', v_price_expr, p_price_max::text);
    end if;
    v_where := v_where || ' and' || v_price_cond;
  end if;
  if p_rating is not null and p_rating >= 1 then
    v_rating_cond := format(' (rating_avg >= %s and rating_count > 0)', p_rating::text);
    v_where := v_where || ' and' || v_rating_cond;
  end if;
  if coalesce(p_in_stock, false) then
    v_stock_cond := ' stock_total > 0';
    v_where := v_where || ' and' || v_stock_cond;
  end if;

  -- attribute facet conditions: every selected attribute must have ≥1 match
  for v_attr_elem in select * from jsonb_array_elements(v_attrs) loop
    if jsonb_typeof(v_attr_elem->'option_ids') = 'array'
       and jsonb_array_length(v_attr_elem->'option_ids') > 0 then
      v_attr_cond := v_attr_cond || format(
        ' exists (select 1 from public.product_facets pf
           where pf.product_id = id and pf.attribute_id = %L::uuid
             and pf.option_id::text = any(array(select jsonb_array_elements_text(%L))))',
        v_attr_elem->>'attribute_id', v_attr_elem->'option_ids');
    end if;
  end loop;
  if v_attr_cond <> '' then
    v_attr_cond := ' and' || v_attr_cond;
    v_where := v_where || v_attr_cond;
  end if;

  execute 'select count(*) from public.v_storefront_products where' || v_where into v_total;

  v_order := case p_sort
    when 'recommended' then v_recommended_order
    when 'newest'     then 'is_featured desc, published_at desc nulls last'
    when 'price_asc'  then v_event_price_expr || ' asc nulls last, published_at desc'
    when 'price_desc' then v_event_price_expr || ' desc nulls last, published_at desc'
    when 'rating'     then 'rating_avg desc nulls last, rating_count desc, published_at desc'
    when 'best_selling' then 'sold_count desc, rating_avg desc nulls last, published_at desc'
    when 'discount'   then 'max_discount_percent desc, published_at desc'
    else v_recommended_order
  end;

  execute format($f$
    select coalesce(jsonb_agg(to_jsonb(t.*) order by %s), '[]'::jsonb)
    from (
      select vp.*, %s as event_price_piastres,
        case when %L <> '' then public.fn_search_shade_hit(vp.id, concat_ws(' ', vp.name_ar, vp.name_en, vp.brand_name_ar, vp.brand_name_en,
          vp.category_name_ar, vp.category_name_en, vp.store_name_ar, vp.store_name_en), %L) end as shade_hit
      from public.v_storefront_products vp
      where%s
      order by %s offset %s limit %s
    ) t
  $f$, v_order, v_event_price_expr, v_q, v_q, v_where, v_order, v_off::text, v_limit::text)
    into v_items;

  -- ---- facets -------------------------------------------------------------
  -- brands: base minus the brand filter, logo included for the facet dropdown
  execute format($f$
    select coalesce(jsonb_agg(to_jsonb(f.*) order by f.count desc nulls last, f.name_ar nulls last), '[]'::jsonb)
    from (
      select brand_id as id, brand_name_ar as name_ar, brand_name_en as name_en,
             (select b.thumb_path from public.brands b where b.id = brand_id) as thumb_path,
             count(*)::int as count
      from public.v_storefront_products
      where%s
      group by brand_id, brand_name_ar, brand_name_en
      having brand_id is not null
    ) f
  $f$, v_where_core || v_attr_cond)
    into v_facet_brands;

  -- categories: children of the current node (or level-1 roots), unfiltered
  execute format($f$
    select coalesce(jsonb_agg(to_jsonb(f.*) order by f.count desc nulls last, f.name_ar nulls last), '[]'::jsonb)
    from (
      select sc.id, sc.name_ar as name_ar, sc.name_en as name_en, sc.slug_ar, sc.slug_en,
             count(vp.id)::int as count
      from (%s) sc
      left join public.v_storefront_products vp
        on vp.min_price_piastres is not null and vp.is_listable
       and (vp.leaf_category_id = sc.id
            or exists (select 1 from public.categories dsc
                       where dsc.id = vp.leaf_category_id and dsc.path like sc.path || '/%%'))
      group by sc.id, sc.name_ar, sc.name_en, sc.slug_ar, sc.slug_en
    ) f
  $f$,
    case when p_category is null
      then 'select * from public.v_storefront_categories where depth = 1'
      else format('select * from public.categories c where c.is_active and c.deleted_at is null and c.parent_id = %L::uuid', p_category::text)
    end
  ) into v_facet_categories;

  -- attribute options: defs effective for the scope; counts on the base
  -- minus ALL attribute filters (stable counts while multi-selecting)
  execute format($f$
    select coalesce(jsonb_agg(to_jsonb(f.*) order by f.attribute_sort, f.option_sort), '[]'::jsonb)
    from (
      select distinct fd.attribute_id, fd.code, fd.label_ar, fd.label_en, fd.type, fd.unit, fd.sort as attribute_sort,
             fo.option_id, fo.label_ar as option_label_ar, fo.label_en as option_label_en,
             fo.color_hex, fo.sort as option_sort, coalesce(fc.count, 0)::int as count
      from (select distinct fd.attribute_id, fd.code, fd.label_ar, fd.label_en, fd.type, fd.unit, fd.sort from public.v_storefront_facet_defs fd where %2$s) fd
      join public.v_storefront_facet_options fo on fo.attribute_id = fd.attribute_id
      left join (
        select pf.attribute_id, pf.option_id, count(*)::int as count
        from public.product_facets pf
        where exists (
          select 1 from public.v_storefront_products vp2
          where vp2.id = pf.product_id and (%1$s)
        )
        group by pf.attribute_id, pf.option_id
      ) fc on fc.attribute_id = fd.attribute_id and fc.option_id = fo.option_id
      where true
    ) f
  $f$,
    v_where_core || v_brand_cond,
    case when p_category is null then 'true' else
      format('(fd.leaf_category_id = %L::uuid or exists (
        select 1 from public.categories sc2
        where sc2.id = fd.leaf_category_id and sc2.path like %L))',
        p_category::text, v_cat_path || '/%')
    end
  ) into v_facet_attrs;

  return jsonb_build_object(
    'total', v_total,
    'page', greatest(coalesce(p_page, 1), 1),
    'per_page', v_limit,
    'items', coalesce(v_items, '[]'::jsonb),
    'facets', jsonb_build_object(
      'brands', coalesce(v_facet_brands, '[]'::jsonb),
      'categories', coalesce(v_facet_categories, '[]'::jsonb),
      'attributes', coalesce(v_facet_attrs, '[]'::jsonb)
    )
  );
end $function$
;

commit;
