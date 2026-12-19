begin;

-- Review pass fixes:
-- P0 (g1 #65 + f #17): v_storefront_products called fn_vendor_featured_slots, whose
-- EXECUTE was revoked in 20261218000080 -> anon/authenticated selects failed.
-- Replace the call with an inline level-rewards check (same boolean, no helper call).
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
          WHERE ((hp.product_id = p.id) AND (hp.section = 'featured'::text) AND ((hp.starts_at IS NULL) OR (hp.starts_at <= now())) AND ((hp.ends_at IS NULL) OR (hp.ends_at > now()))))) OR ((p.featured_until IS NOT NULL) AND (p.featured_until > now())) OR (p.featured_by_vendor AND (EXISTS (SELECT 1 FROM public.level_rewards lr WHERE lr.level_id = v.level_id AND lr.reward_type = 'featured_products' AND coalesce(lr.featured_count, 0) > 0))) OR (EXISTS ( SELECT 1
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

-- Review pass fix (L64 + v_storefront_brands): restore anon EXECUTE on the bounded
-- ar_norm() helper, because the v_storefront_brands view calls it as the querying role.
grant execute on function public.ar_norm(text) to anon;

-- Review pass fix (L41): vendors must not read request-level refund events (admin
-- notes, totals) either; keep own-customer and staff visibility only.
drop policy if exists refund_events_read on public.refund_events;
create policy refund_events_read on public.refund_events for select
  using (
    (select public.has_permission('refunds.view'))
    or (select public.has_permission('orders.view'))
    or public.fn_refund_owned_by_me(refund_request_id)
  );

-- Review pass fix (#62): vendor RPCs that authorized on owner_id only must also
-- reject demoted/non-operational stores.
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
  perform public.fn_assert_my_store_operational();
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
  perform public.fn_assert_my_store_operational();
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

CREATE OR REPLACE FUNCTION public.fn_vendor_set_team_listing(p_listed boolean, p_hide_products boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v public.vendors;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v from public.vendors where owner_id = auth.uid();
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
  if not public.fn_vendor_team_owned(v.owner_id) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.vendors
     set team_listed = coalesce(p_listed, false),
         team_products_hidden = coalesce(p_hide_products, false)
   where id = v.id;
  perform public.fn_audit('vendor.team_listing', 'vendors', v.id::text,
    jsonb_build_object('team_listed', v.team_listed, 'team_products_hidden', v.team_products_hidden),
    jsonb_build_object('team_listed', coalesce(p_listed, false), 'team_products_hidden', coalesce(p_hide_products, false)));
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_vendor_cancel_packaging_order(p_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_order public.packaging_orders%rowtype;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_order from public.packaging_orders where id = p_order_id for update;
  if not found or v_order.vendor_id is distinct from public.own_vendor_id() then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_order.status <> 'pending_payment' or v_order.paid_piastres > 0 then
    return jsonb_build_object('ok', false, 'reason', 'not_cancellable');
  end if;
  update public.packaging_orders set status = 'cancelled', cancelled_at = now(), cancel_reason = 'cancelled_by_seller', updated_at = now()
   where id = p_order_id;
  perform public.fn_packaging_restock(p_order_id);
  perform public.fn_packaging_event(p_order_id, null, 'cancelled', 'Cancelled by the seller before payment');
  return jsonb_build_object('ok', true);
end $function$
;

CREATE OR REPLACE FUNCTION public.fn_vendor_cancel_ad_order(p_number text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  update public.ad_orders set status = 'cancelled'
   where number = p_number and vendor_id = public.own_vendor_id() and status = 'pending_payment';
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_cancellable'); end if;
  return jsonb_build_object('ok', true);
end $function$
;

-- Review pass fix (#88): notify admins when a grace-expired store re-uploads documents.
create or replace function public.fn_vendor_resubmit_verification()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_vendor public.vendors%rowtype; v_count int; v_rejected boolean;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_vendor from public.vendors where owner_id = auth.uid() for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
  if v_vendor.verification_status not in ('unverified', 'needs_changes', 'rejected', 'grace_expired') then
    return jsonb_build_object('ok', false, 'reason', 'not_needed');
  end if;
  select count(*), bool_or(status = 'rejected') into v_count, v_rejected from (
    select distinct on (type) status from public.vendor_documents
    where vendor_id = v_vendor.id and type in ('commercial_register', 'tax_card')
    order by type, created_at desc, id desc
  ) docs;
  if v_count <> 2 then return jsonb_build_object('ok', false, 'reason', 'business_upload_required'); end if;
  if v_rejected then return jsonb_build_object('ok', false, 'reason', 'rejected_documents_left'); end if;
  if v_vendor.verification_status = 'grace_expired' then
    -- documents wait for an admin; the store stays not sellable, but admins are
    -- told once a day so a resubmission does not sit unreviewed.
    if not exists (
      select 1 from public.notifications n
       where n.type = 'vendor.submitted'
         and n.payload->>'vendor_id' = v_vendor.id::text
         and n.created_at > now() - interval '1 day'
    ) then
      insert into public.notifications (user_id, type, payload)
      select p.id, 'vendor.submitted', jsonb_build_object(
        'vendor_id', v_vendor.id, 'store_name_ar', v_vendor.store_name_ar,
        'store_name_en', v_vendor.store_name_en, 'status', 'grace_expired',
        'link', '/admin/vendors/' || v_vendor.id,
        'review_fanout_done', '1', 'fanout', case when p.role = 'staff' then '1' else '0' end)
      from public.profiles p
      where p.status <> 'blocked' and (p.role = 'admin' or
        (p.role = 'staff' and public.fn_user_has_permission(p.id, 'vendors.review')));
    end if;
    return jsonb_build_object('ok', true, 'queued', true);
  end if;
  update public.vendors set verification_status = 'submitted', verification_note = null where id = v_vendor.id;
  return jsonb_build_object('ok', true);
end $function$;

-- Review pass fix (L4/L83): terms acceptance is tied to the current terms document.
CREATE OR REPLACE FUNCTION public.fn_legal_status()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_terms public.legal_documents%rowtype;
  v_seller public.legal_documents%rowtype;
  v_vendor public.vendors%rowtype;
begin
  if v_uid is null then return null; end if;
  select * into v_terms from public.legal_documents where kind = 'terms' and is_current;
  select * into v_seller from public.legal_documents where kind = 'seller_agreement' and is_current;
  select * into v_vendor from public.vendors where owner_id = v_uid;
  return jsonb_build_object(
    'terms', jsonb_build_object('version', v_terms.version,
      'accepted', v_terms.id is null or exists (select 1 from public.legal_acceptances where user_id = v_uid and kind = 'terms' and document_id = v_terms.id),
      'accepted_at', (select max(accepted_at) from public.legal_acceptances where user_id = v_uid and kind = 'terms' and (v_terms.id is null or document_id = v_terms.id))),
    'seller_agreement', jsonb_build_object(
      'required', v_vendor.id is not null and not v_vendor.agreement_waived and v_vendor.status in ('pending', 'active', 'suspended'),
      'version', v_seller.version,
      'accepted', v_vendor.id is null or v_vendor.agreement_waived or v_seller.id is null
                  or exists (select 1 from public.legal_acceptances where user_id = v_uid and kind = 'seller_agreement'),
      'accepted_at', (select max(accepted_at) from public.legal_acceptances where user_id = v_uid and kind = 'seller_agreement')));
end $function$

;

commit;
