begin;

-- L8 F-c261964364: cap the saved size chart rows (the editor reads at most 30);
-- L99 X-7c6eaaa548 / L107 F-430b8d3df6: validate product media paths (safe shape and ownership).
CREATE OR REPLACE FUNCTION public.fn_save_product(p_product jsonb, p_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user      uuid := auth.uid();
  v_vendor    uuid;
  v_product   public.products%rowtype;
  v_is_new    boolean := p_id is null;
  v_is_admin  boolean := false;
  v_was_live  boolean := false;
  v_cat       uuid := nullif(p_product ->> 'leaf_category_id', '')::uuid;
  v_is_leaf   boolean;
  v_attr      record;
  v_val       jsonb;
  v_opt       uuid;
  v_specs     jsonb := '{}'::jsonb;
  v_opts      uuid[];
  v_allowed   uuid[];
  v_media     jsonb;
  v_i         integer;
  v_brand     uuid;
  v_sale_s    timestamptz;
  v_sale_e    timestamptz;
  v_chart     jsonb;
  v_path      text;
  v_existing  text[] := '{}';
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;

  if v_is_new then
    -- a suspended store can look but not act (enforced here, not only in the UI)
    perform public.fn_assert_my_store_operational();
    select id into v_vendor from public.vendors where owner_id = v_user;
    if v_vendor is null then
      raise exception 'not allowed: no store' using errcode = '42501';
    end if;
    if exists (select 1 from public.vendors where id = v_vendor and status = 'pending') then
      raise exception 'vendor_under_review: the store is still under review' using errcode = 'P0001';
    end if;
    insert into public.products (vendor_id, status) values (v_vendor, 'draft') returning * into v_product;
  else
    select * into v_product from public.products where id = p_id and deleted_at is null;
    if v_product.id is null then
      raise exception 'not allowed: product not found' using errcode = '42501';
    end if;
    select id into v_vendor from public.vendors where id = v_product.vendor_id and owner_id = v_user;
    if v_vendor is null then
      -- staff editing someone else's product: no status change, no store gate
      if not public.has_permission('products.edit') then
        raise exception 'not allowed: product not found' using errcode = '42501';
      end if;
      v_is_admin := true;
      v_vendor := v_product.vendor_id;
    else
      -- a suspended store can look but not act (enforced here, not only in the UI)
      perform public.fn_assert_my_store_operational();
      if v_product.rejected_final then
        raise exception 'product_rejected_final: this product was rejected permanently' using errcode = 'P0001';
      end if;
      -- under review or live: the first change pulls it back to draft so the
      -- seller never hits a lock when a reviewer decided at the same moment
      if v_product.status in ('pending', 'approved') then
        v_was_live := v_product.status = 'approved';
        update public.products
           set status = 'draft', submitted_at = null, published_at = null
         where id = v_product.id
         returning * into v_product;
        insert into public.audit_logs (actor, action, entity, entity_id, after)
        values (v_user, 'product.reopened', 'products', v_product.id::text,
                jsonb_build_object('status', 'draft', 'auto', true, 'was_live', v_was_live));
      elsif v_product.status not in ('draft', 'rejected') then
        raise exception 'product is locked in status %', v_product.status;
      end if;
    end if;
  end if;

  -- category: must be an active leaf
  if v_cat is not null then
    select not exists (select 1 from public.categories c where c.parent_id = v_cat and c.deleted_at is null)
      and exists (select 1 from public.categories c where c.id = v_cat and c.is_active and c.deleted_at is null)
      into v_is_leaf;
    if not coalesce(v_is_leaf, false) then
      raise exception 'category must be an active leaf category';
    end if;
  end if;

  -- a brand is usable when it is published, or when it is the pending proposal
  -- of this product's store (or staff is editing)
  v_brand := case when p_product ? 'brand_id' then nullif(p_product ->> 'brand_id', '')::uuid else v_product.brand_id end;
  if v_brand is not null and not exists (
       select 1 from public.brands b
        where b.id = v_brand
          and b.deleted_at is null
          and (
            (b.is_active and b.review_status = 'approved')
            or (not b.is_active and b.review_status = 'pending')
          )
     ) then
    raise exception 'brand not found';
  end if;
  if v_brand is not null
     and coalesce(v_cat, v_product.leaf_category_id) is not null
     and exists (select 1 from public.brand_categories x where x.brand_id = v_brand)
     and not exists (
       select 1 from public.brand_categories x
         join public.categories c on c.id = coalesce(v_cat, v_product.leaf_category_id)
        where x.brand_id = v_brand
          and (c.id = x.category_id or c.path like '%' || x.category_id::text || '%')) then
    raise exception 'brand_not_in_category';
  end if;

  v_sale_s := nullif(p_product ->> 'sale_starts_at', '')::timestamptz;
  v_sale_e := nullif(p_product ->> 'sale_ends_at', '')::timestamptz;
  if v_sale_s is not null and v_sale_e is not null and v_sale_e <= v_sale_s then
    raise exception 'sale schedule end must be after the start';
  end if;

  -- L8 F-c261964364: keep at most 30 size-chart rows before storing
  if p_product ? 'size_chart' then
    v_chart := nullif(p_product -> 'size_chart', 'null'::jsonb);
    if v_chart is not null and jsonb_typeof(v_chart) = 'object'
       and jsonb_typeof(v_chart -> 'rows') = 'array'
       and jsonb_array_length(v_chart -> 'rows') > 30 then
      v_chart := jsonb_set(v_chart, '{rows}', (
        select coalesce(jsonb_agg(x.e order by x.ord), '[]'::jsonb)
          from jsonb_array_elements(v_chart -> 'rows') with ordinality x(e, ord)
         where x.ord <= 30));
    end if;
  end if;

  update public.products set
    name_ar  = coalesce(p_product ->> 'name_ar',  v_product.name_ar),
    name_en  = coalesce(p_product ->> 'name_en',  v_product.name_en),
    desc_ar  = coalesce(p_product ->> 'desc_ar',  v_product.desc_ar),
    desc_en  = coalesce(p_product ->> 'desc_en',  v_product.desc_en),
    short_ar = coalesce(p_product ->> 'short_ar', v_product.short_ar),
    short_en = coalesce(p_product ->> 'short_en', v_product.short_en),
    leaf_category_id = coalesce(v_cat, v_product.leaf_category_id),
    brand_id = case when p_product ? 'brand_id' then nullif(p_product ->> 'brand_id', '')::uuid else v_product.brand_id end,
    is_fragile = coalesce((p_product ->> 'is_fragile')::boolean, v_product.is_fragile),
    shipping_mode = coalesce(p_product ->> 'shipping_mode', v_product.shipping_mode),
    shipping_class = coalesce(p_product ->> 'shipping_class', v_product.shipping_class),
    weight_g = coalesce((p_product ->> 'weight_g')::int, v_product.weight_g),
    dims = coalesce(p_product -> 'dims', v_product.dims),
    size_chart = case when p_product ? 'size_chart' then v_chart else v_product.size_chart end,
    sale_starts_at = coalesce(v_sale_s, v_product.sale_starts_at),
    sale_ends_at = coalesce(v_sale_e, v_product.sale_ends_at)
  where id = v_product.id
  returning * into v_product;

  -- some categories ship with the platform only (settings.shipping_rules) — shipping-rule
  if v_product.shipping_mode = 'vendor' and public.fn_vendor_shipping_blocked(v_product.leaf_category_id) then
    update public.products set shipping_mode = 'platform' where id = v_product.id returning * into v_product;
  end if;

  if coalesce(v_product.slug_ar, '') = '' and coalesce(v_product.name_ar, '') <> '' then
    update public.products set slug_ar = public.fn_product_slug(v_product.name_ar) where id = v_product.id;
  end if;
  if coalesce(v_product.slug_en, '') = '' and coalesce(v_product.name_en, '') <> '' then
    update public.products set slug_en = public.fn_product_slug(v_product.name_en) where id = v_product.id;
  end if;

  if p_product ? 'attributes' then
    delete from public.product_attribute_values where product_id = v_product.id;
    for v_val in select * from jsonb_array_elements(coalesce(p_product -> 'attributes', '[]'::jsonb)) loop
      select * into v_attr from public.attribute_defs
        where id = (v_val ->> 'attribute_id')::uuid and deleted_at is null;
      if v_attr.id is null then
        raise exception 'attribute % not found', v_val ->> 'attribute_id';
      end if;
      if v_product.leaf_category_id is null
         or not public.fn_attr_in_template(v_attr.id, v_product.leaf_category_id) then
        raise exception 'attribute % does not belong to the product category', v_attr.code;
      end if;
      -- option_ids (multi) or option_id (single); de-duplicated, order kept
      select coalesce(array_agg(x.id order by x.ord), '{}'::uuid[]) into v_opts
        from (select distinct on (e.v) nullif(e.v, '')::uuid id, e.ord
                from jsonb_array_elements_text(
                       case when jsonb_typeof(v_val -> 'option_ids') = 'array' then v_val -> 'option_ids'
                            when coalesce(v_val ->> 'option_id', '') <> '' then jsonb_build_array(v_val ->> 'option_id')
                            else '[]'::jsonb end) with ordinality e(v, ord)
               where nullif(e.v, '') is not null
               order by e.v, e.ord) x;
      v_opt := v_opts[1];
      if v_attr.type in ('enum', 'color') then
        if cardinality(v_opts) = 0 then
          continue; -- nothing chosen: no row (required specs are checked on submit)
        end if;
        if cardinality(v_opts) > 1 and not v_attr.is_multi then
          raise exception 'attribute % accepts a single option', v_attr.code;
        end if;
        if exists (
          select 1 from unnest(v_opts) o(id)
           where not exists (select 1 from public.attribute_options ao
                              where ao.id = o.id and ao.attribute_id = v_attr.id and ao.deleted_at is null)
        ) then
          raise exception 'value for % must come from the admin options', v_attr.code;
        end if;
        -- category scope: only the options the admin allowed for this category
        select ca.allowed_option_ids into v_allowed from public.category_attributes ca
         where ca.category_id = v_product.leaf_category_id and ca.attribute_id = v_attr.id;
        if v_allowed is not null and not (v_opts <@ v_allowed) then
          raise exception 'value for % is not offered in this category', v_attr.code;
        end if;
      else
        v_opts := null;
        if nullif(v_val ->> 'value_text', '') is null and nullif(v_val ->> 'value_text_en', '') is null and nullif(v_val ->> 'value_number', '') is null
           and nullif(v_val ->> 'value_bool', '') is null then
          continue; -- empty free-text / number: no row
        end if;
      end if;
      insert into public.product_attribute_values (product_id, attribute_id, option_id, option_ids, value_text, value_text_en, value_number, value_bool)
      values (
        v_product.id, v_attr.id, v_opt, case when v_opt is null then null else v_opts end,
        nullif(v_val ->> 'value_text', ''),
        left(nullif(btrim(v_val ->> 'value_text_en'), ''), 500),
        nullif(v_val ->> 'value_number', '')::numeric,
        nullif(v_val ->> 'value_bool', '')::boolean
      );
    end loop;

    delete from public.product_facets where product_id = v_product.id;
    insert into public.product_facets (product_id, attribute_id, option_id)
    select distinct v_product.id, pav.attribute_id, o.id
    from public.product_attribute_values pav
    join public.attribute_defs ad on ad.id = pav.attribute_id
    cross join lateral unnest(coalesce(pav.option_ids, array[pav.option_id])) o(id)
    where pav.product_id = v_product.id and ad.is_filterable and pav.option_id is not null;

    select coalesce(jsonb_object_agg(ad.code, jsonb_build_object(
      'type', ad.type,
      'unit', ad.unit,
      'value', case
        when pav.option_id is not null then jsonb_build_object(
          'option_id', pav.option_id,
          'label_ar', ao.label_ar, 'label_en', ao.label_en, 'color_hex', ao.color_hex)
          || case when ad.is_multi then jsonb_build_object('values', (
               select coalesce(jsonb_agg(jsonb_build_object('option_id', mo.id, 'label_ar', mo.label_ar,
                        'label_en', mo.label_en, 'color_hex', mo.color_hex) order by t.ord), '[]'::jsonb)
                 from unnest(coalesce(pav.option_ids, array[pav.option_id])) with ordinality t(id, ord)
                 join public.attribute_options mo on mo.id = t.id)) else '{}'::jsonb end
        when ad.type = 'number' then to_jsonb(pav.value_number)
        when ad.type = 'bool' then to_jsonb(pav.value_bool)
        else to_jsonb(pav.value_text) end
    )), '{}'::jsonb)
    into v_specs
    from public.product_attribute_values pav
    join public.attribute_defs ad on ad.id = pav.attribute_id
    left join public.attribute_options ao on ao.id = pav.option_id
    where pav.product_id = v_product.id;
    update public.products set specs = v_specs where id = v_product.id;
  end if;

  if p_product ? 'media' then
    -- L99 X-7c6eaaa548 / L107 F-430b8d3df6: only safe paths the caller owns (or
    -- already attached to this product, or staff with products.edit) may be stored.
    select coalesce(array_agg(path), '{}'::text[]) into v_existing
      from public.product_media where product_id = v_product.id;
    delete from public.product_media where product_id = v_product.id;
    v_i := 0;
    for v_media in select * from jsonb_array_elements(coalesce(p_product -> 'media', '[]'::jsonb)) loop
      v_path := v_media ->> 'path';
      if v_path is null
         or v_path !~ '^u/[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+$'
         or v_path like '%..%'
         or not (v_is_admin
                 or lower(split_part(v_path, '/', 2)) = v_user::text
                 or v_path = any(v_existing)) then
        raise exception 'bad_media_path: image path is not owned by this account' using errcode = 'P0001';
      end if;
      insert into public.product_media (product_id, kind, path, position)
      values (v_product.id, coalesce(v_media ->> 'kind', 'image'), v_path, v_i)
      on conflict (product_id, path) do nothing; -- dedupe-media
      v_i := v_i + 1;
    end loop;
  end if;

  if p_product ? 'tag_ids' then
    delete from public.product_tags where product_id = v_product.id;
    insert into public.product_tags (product_id, tag_id)
    select v_product.id, value::uuid
    from jsonb_array_elements_text(coalesce(p_product -> 'tag_ids', '[]'::jsonb)) value
    where exists (select 1 from public.tags where id = value::uuid and deleted_at is null);
  end if;

  if coalesce((p_product -> 'apply_defaults')::boolean, false) then
    update public.variants set
      price_piastres = coalesce(nullif(p_product ->> 'default_price_piastres', '')::int, price_piastres),
      sale_price_piastres = coalesce(nullif(p_product ->> 'default_sale_piastres', '')::int, sale_price_piastres)
    where product_id = v_product.id and deleted_at is null;
  end if;

  select * into v_product from public.products where id = v_product.id;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, case when v_is_new then 'product.create' when v_is_admin then 'product.admin_update' else 'product.update' end,
          'products', v_product.id::text,
          jsonb_build_object('status', v_product.status, 'name_ar', v_product.name_ar));

  return jsonb_build_object(
    'id', v_product.id,
    'slug_ar', v_product.slug_ar,
    'slug_en', v_product.slug_en,
    'status', v_product.status,
    'updated_at', v_product.updated_at
  );
end $function$
;

-- L91 F-f351a70b15: cap child groups (50) and variant rows (200) per product;
-- L99 X-7c6eaaa548 / L107 F-430b8d3df6: validate variant_group_media image paths.
CREATE OR REPLACE FUNCTION public.fn_save_children(p_product_id uuid, p_children jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_product public.products%rowtype;
  v_owner uuid;
  v_was_live boolean := false;
  c jsonb; s jsonb; img text;
  v_group uuid; v_variant uuid;
  v_keep_groups uuid[] := '{}'; v_keep_variants uuid[] := '{}';
  v_keys text[] := '{}';
  v_key text; v_ids uuid[]; v_sku text; v_sku_custom boolean; v_custom_txt text; v_old_sku text; v_old_custom boolean; v_color_code text; v_size_code text; v_i integer;
  v_price integer; v_sale integer; v_s0 timestamptz; v_s1 timestamptz;
  v_d0 timestamptz; v_d1 timestamptz; v_ram_code text;
  v_rprice integer; v_rsale integer; v_rs0 timestamptz; v_rs1 timestamptz;
  v_prefix text;
  v_new_variant boolean; v_live_stock integer;
  -- shades (owner 2026-12-10): categories with uses_shades carry a shade per child
  v_shades boolean; v_shade_attr uuid; v_shade uuid; v_shade_code text; v_shade_name text; v_shade_name_en text;
  v_shade_hex text; v_shade_sku text; v_shade_codes text[] := '{}';
  v_is_admin boolean := false;
  v_existing text[] := '{}';
  v_max_groups constant integer := 50;
  v_max_variants constant integer := 200;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select p.* into v_product from public.products p
   where p.id = p_product_id and p.deleted_at is null for update;
  if v_product.id is null then raise exception 'not allowed: product not found' using errcode = '42501'; end if;
  select owner_id into v_owner from public.vendors where id = v_product.vendor_id;
  if v_owner is distinct from v_user then
    -- staff editing someone else's product: no status change, no store gate
    if not public.has_permission('products.edit') then
      raise exception 'not allowed: product not found' using errcode = '42501';
    end if;
    v_is_admin := true;
  else
    -- a suspended store can look but not act (enforced here, not only in the UI)
    perform public.fn_assert_my_store_operational();
    if v_product.rejected_final then
      raise exception 'product_rejected_final: this product was rejected permanently' using errcode = 'P0001';
    end if;
    if v_product.status in ('pending', 'approved') then
      v_was_live := v_product.status = 'approved';
      update public.products
         set status = 'draft', submitted_at = null, published_at = null
       where id = v_product.id
       returning * into v_product;
      insert into public.audit_logs (actor, action, entity, entity_id, after)
      values (v_user, 'product.reopened', 'products', v_product.id::text,
              jsonb_build_object('status', 'draft', 'auto', true, 'was_live', v_was_live));
    elsif v_product.status not in ('draft', 'rejected') then
      raise exception 'product is locked in status %', v_product.status;
    end if;
  end if;
  v_prefix := 'ET-' || upper(substr(replace(p_product_id::text, '-', ''), 1, 6));
  v_shades := public.fn_category_uses_shades(v_product.leaf_category_id);
  select id into v_shade_attr from public.attribute_defs
   where code = 'color_shade' and category_id is null and deleted_at is null limit 1;
  if v_shade_attr is null then v_shades := false; end if;

  -- L91 F-f351a70b15: bound child groups and variant rows before touching rows
  if jsonb_array_length(coalesce(p_children, '[]'::jsonb)) > v_max_groups then
    raise exception 'too many child variants (max %)', v_max_groups;
  end if;
  if (select coalesce(sum(greatest(jsonb_array_length(coalesce(x->'sizes', '[]'::jsonb)), 1)), 0)
        from jsonb_array_elements(coalesce(p_children, '[]'::jsonb)) x) > v_max_variants then
    raise exception 'too many variants (max %)', v_max_variants;
  end if;

  -- L99 X-7c6eaaa548 / L107 F-430b8d3df6: paths already attached to this product stay valid
  select coalesce(array_agg(distinct p), '{}'::text[]) into v_existing
    from (
      select m.path as p from public.variant_group_media m
        join public.variant_groups g on g.id = m.group_id
       where g.product_id = p_product_id
      union all
      select pm.path from public.product_media pm where pm.product_id = p_product_id
    ) x;

  for c in select * from jsonb_array_elements(coalesce(p_children, '[]'::jsonb)) loop
    v_price := nullif(c->>'price_piastres', '')::integer;
    v_sale := nullif(c->>'sale_price_piastres', '')::integer;
    if v_price is not null and v_price <= 0 then raise exception 'price must be positive'; end if;
    if v_sale is not null and (v_price is null or v_sale >= v_price) then
      raise exception 'sale price must be lower than the price';
    end if;
    v_s0 := nullif(c->>'sale_starts_at', '')::timestamptz;
    v_s1 := nullif(c->>'sale_ends_at', '')::timestamptz;
    -- the window as typed (rows with their own sale price use it too)
    v_d0 := v_s0; v_d1 := v_s1;
    -- a discount with no start date starts now
    if v_sale is not null and v_s0 is null then v_s0 := now(); end if;
    if v_sale is null then v_s0 := null; v_s1 := null; end if;
    if v_s0 is not null and v_s1 is not null and v_s1 <= v_s0 then
      raise exception 'sale schedule end must be after the start';
    end if;

    v_group := nullif(c->>'id', '')::uuid;
    if v_group is not null and not exists (select 1 from public.variant_groups where id = v_group and product_id = p_product_id) then
      v_group := null;
    end if;
    if v_group is null then
      insert into public.variant_groups (product_id) values (p_product_id) returning id into v_group;
    end if;
    update public.variant_groups set
      color_option_id = nullif(c->>'color_option_id', '')::uuid,
      price_piastres = v_price, sale_price_piastres = v_sale,
      sale_starts_at = v_s0, sale_ends_at = v_s1,
      sort = coalesce(array_length(v_keep_groups, 1), 0), deleted_at = null
    where id = v_group;
    v_keep_groups := v_keep_groups || v_group;

    -- the child's shade: a product-scoped option of the global color_shade axis.
    -- The group keeps its option across saves (renaming a shade keeps the
    -- variants, carts and orders); a removed shade with the same number is reused.
    v_shade := null; v_shade_sku := '';
    if v_shades and jsonb_typeof(c->'shade') = 'object' then
      v_shade_code := left(btrim(translate(coalesce(c->'shade'->>'code', ''), '٠١٢٣٤٥٦٧٨٩', '0123456789')), 20);
      v_shade_name := left(btrim(coalesce(c->'shade'->>'name_ar', '')), 60);
      v_shade_name_en := left(btrim(coalesce(c->'shade'->>'name_en', '')), 60);
      v_shade_hex := upper(btrim(coalesce(c->'shade'->>'hex', '')));
      if v_shade_code = '' then raise exception 'shade_code_required'; end if;
      if v_shade_name = '' then raise exception 'shade_name_required'; end if;
      if v_shade_hex !~ '^#[0-9A-F]{6}$' then raise exception 'shade_hex_invalid'; end if;
      if nullif(c->>'color_option_id', '') is null then raise exception 'shade_needs_color'; end if;
      if lower(v_shade_code) = any(v_shade_codes) then
        raise exception 'duplicate_shade: each shade number can be used once';
      end if;
      v_shade_codes := v_shade_codes || lower(v_shade_code);
      select g.shade_option_id into v_shade from public.variant_groups g
        join public.attribute_options o on o.id = g.shade_option_id and o.product_id = p_product_id and o.attribute_id = v_shade_attr
       where g.id = v_group;
      if v_shade is null then
        select id into v_shade from public.attribute_options
         where attribute_id = v_shade_attr and product_id = p_product_id and lower(shade_code) = lower(v_shade_code)
           and not exists (select 1 from public.variant_groups g2 where g2.shade_option_id = attribute_options.id
                             and g2.deleted_at is null and g2.id = any(v_keep_groups) and g2.id <> v_group)
         order by deleted_at nulls first, created_at desc limit 1;
      end if;
      if v_shade is null then
        insert into public.attribute_options (attribute_id, product_id, code, shade_code, label_ar, label_en, color_hex, sort, is_custom, created_by)
        values (v_shade_attr, p_product_id, 'sh_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20), v_shade_code,
                v_shade_name, coalesce(nullif(v_shade_name_en, ''), v_shade_name), v_shade_hex,
                coalesce(array_length(v_keep_groups, 1), 0), true, v_user)
        returning id into v_shade;
      else
        update public.attribute_options set shade_code = v_shade_code, label_ar = v_shade_name,
               label_en = coalesce(nullif(v_shade_name_en, ''), v_shade_name), color_hex = v_shade_hex,
               sort = coalesce(array_length(v_keep_groups, 1), 0), deleted_at = null
         where id = v_shade;
      end if;
      v_shade_sku := upper(regexp_replace(v_shade_code, '[^A-Za-z0-9]', '', 'g'));
    end if;
    update public.variant_groups set shade_option_id = v_shade where id = v_group;

    delete from public.variant_group_media where group_id = v_group;
    v_i := 0;
    for img in select jsonb_array_elements_text(coalesce(c->'images', '[]'::jsonb)) loop
      -- L99 X-7c6eaaa548 / L107 F-430b8d3df6
      if img is null
         or img !~ '^u/[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+$'
         or img like '%..%'
         or not (v_is_admin
                 or lower(split_part(img, '/', 2)) = v_user::text
                 or img = any(v_existing)) then
        raise exception 'bad_media_path: image path is not owned by this account' using errcode = 'P0001';
      end if;
      insert into public.variant_group_media (group_id, path, position) values (v_group, img, v_i)
        on conflict (group_id, path) do nothing; -- dedupe-media
      v_i := v_i + 1;
      exit when v_i >= 12;
    end loop;

    select coalesce(upper(regexp_replace(coalesce(o.label_en, o.code), '[^A-Za-z0-9]', '', 'g')), '')
      into v_color_code from public.attribute_options o where o.id = nullif(c->>'color_option_id', '')::uuid;

    for s in select * from jsonb_array_elements(case when jsonb_array_length(coalesce(c->'sizes', '[]'::jsonb)) = 0
                                                    then '[{}]'::jsonb else c->'sizes' end) loop
      v_ids := array_remove(array[nullif(c->>'color_option_id', '')::uuid, v_shade, nullif(s->>'size_option_id', '')::uuid,
                                  nullif(s->>'ram_option_id', '')::uuid], null);
      select coalesce(string_agg(x::text, ',' order by x::text), '') into v_key from unnest(v_ids) x;
      if v_key = any(v_keys) then
        raise exception 'duplicate colour/size/RAM combination';
      end if;
      v_keys := v_keys || v_key;
      if coalesce((s->>'stock')::integer, 0) < 0 then raise exception 'stock cannot be negative'; end if;

      select upper(regexp_replace(coalesce(o.label_en, o.code), '[^A-Za-z0-9]', '', 'g'))
        into v_size_code from public.attribute_options o where o.id = nullif(s->>'size_option_id', '')::uuid;
      select upper(regexp_replace(coalesce(o.label_en, o.code), '[^A-Za-z0-9]', '', 'g'))
        into v_ram_code from public.attribute_options o where o.id = nullif(s->>'ram_option_id', '')::uuid;
      v_sku := v_prefix || coalesce('-' || nullif(left(v_color_code, 6), ''), '') || coalesce('-' || nullif(left(v_shade_sku, 8), ''), '')
               || coalesce('-' || nullif(left(v_size_code, 6), ''), '')
               || coalesce('-' || nullif(left(v_ram_code, 6), '') , '');

      -- a row may carry its own price (phones: each storage / RAM has its price);
      -- otherwise it takes the variant's price and sale
      if nullif(s->>'price_piastres', '') is not null then
        v_rprice := (s->>'price_piastres')::integer;
        v_rsale := nullif(s->>'sale_price_piastres', '')::integer;
        if v_rprice <= 0 then raise exception 'price must be positive'; end if;
        if v_rsale is not null and v_rsale >= v_rprice then raise exception 'sale price must be lower than the price'; end if;
        v_rs0 := case when v_rsale is null then null else coalesce(v_d0, now()) end;
        v_rs1 := case when v_rsale is null then null else v_d1 end;
        if v_rs0 is not null and v_rs1 is not null and v_rs1 <= v_rs0 then
          raise exception 'sale schedule end must be after the start';
        end if;
      else
        v_rprice := v_price; v_rsale := v_sale; v_rs0 := v_s0; v_rs1 := v_s1;
      end if;

      -- reuse the live row for this combination (keeps cart/order references)
      select id into v_variant from public.variants
       where product_id = p_product_id and option_key = v_key and deleted_at is null;
      if v_variant is null then
        -- a tombstoned row for the same combination is revived instead of duplicated
        select id into v_variant from public.variants
         where product_id = p_product_id and option_key = v_key order by updated_at desc limit 1;
      end if;
      v_new_variant := v_variant is null;
      if v_variant is null then
        insert into public.variants (product_id, option_key, option_ids) values (p_product_id, v_key, v_ids)
        returning id into v_variant;
      end if;
      SELECT stock INTO v_live_stock FROM public.variants WHERE id=v_variant FOR UPDATE;
      IF NOT v_new_variant AND (NOT (s ? 'original_stock') OR v_live_stock IS DISTINCT FROM (s->>'original_stock')::integer) THEN
        RAISE EXCEPTION 'stock_conflict' USING ERRCODE = 'P0001';
      END IF;
      -- the seller's own SKU wins over the generated one
      v_sku_custom := false;
      if s ? 'sku' then
        v_custom_txt := left(upper(regexp_replace(btrim(coalesce(s->>'sku', '')), '[^A-Za-z0-9._-]', '', 'g')), 40);
        if v_custom_txt <> '' then v_sku := v_custom_txt; v_sku_custom := true; end if;
      else
        select sku, sku_custom into v_old_sku, v_old_custom from public.variants where id = v_variant;
        if coalesce(v_old_custom, false) and v_old_sku is not null then v_sku := v_old_sku; v_sku_custom := true; end if;
      end if;
      -- SKU must stay unique store-wide; suffix if another product took it
      if exists (select 1 from public.variants where sku = v_sku and deleted_at is null and id <> v_variant) then
        v_sku := v_sku || '-' || upper(substr(replace(v_variant::text, '-', ''), 1, 4));
      end if;
      update public.variants set
        group_id = v_group, option_key = v_key, option_ids = v_ids,
        size_option_id = nullif(s->>'size_option_id', '')::uuid,
        ram_option_id = nullif(s->>'ram_option_id', '')::uuid,
        sku = v_sku, sku_custom = v_sku_custom, price_piastres = v_rprice, sale_price_piastres = v_rsale,
        sale_starts_at = v_rs0, sale_ends_at = v_rs1,
        stock = coalesce((s->>'stock')::integer, 0),
        image_path = (select path from public.variant_group_media where group_id = v_group order by position limit 1),
        is_active = true, deleted_at = null
      where id = v_variant;
      v_keep_variants := v_keep_variants || v_variant;
    end loop;
  end loop;

  -- A variant with no colour (or no size) can't be picked on the product page
  -- once other variants have one: its stock would count while it can never be
  -- bought. So either every variant has a colour or none, same for sizes.
  if exists (select 1 from public.variants v join public.variant_groups g on g.id = v.group_id
              where v.id = any(v_keep_variants) and g.color_option_id is not null)
     and exists (select 1 from public.variants v join public.variant_groups g on g.id = v.group_id
              where v.id = any(v_keep_variants) and g.color_option_id is null) then
    raise exception 'mixed_options: every variant needs a colour once one variant has a colour';
  end if;
  -- one colour = one variant (its sizes are rows inside it): never the same colour twice.
  -- Shade categories: a colour holds several shades, each its own child.
  if exists (select 1 from public.variant_groups g where g.id = any(v_keep_groups) and g.color_option_id is not null
              group by g.color_option_id, g.shade_option_id having count(*) > 1) then
    raise exception 'duplicate_color: each colour can be used by one variant only';
  end if;
  if exists (select 1 from public.variant_groups g where g.id = any(v_keep_groups) and g.shade_option_id is not null)
     and exists (select 1 from public.variant_groups g where g.id = any(v_keep_groups) and g.shade_option_id is null) then
    raise exception 'mixed_options: every option needs a shade once one option has a shade';
  end if;
  if exists (select 1 from public.variants v where v.id = any(v_keep_variants) and v.size_option_id is not null)
     and exists (select 1 from public.variants v where v.id = any(v_keep_variants) and v.size_option_id is null) then
    raise exception 'mixed_options: every variant needs a size once one variant has a size';
  end if;

  if exists (select 1 from public.variants v where v.id = any(v_keep_variants) and v.ram_option_id is not null)
     and exists (select 1 from public.variants v where v.id = any(v_keep_variants) and v.ram_option_id is null) then
    raise exception 'mixed_options: every row needs a RAM once one row has a RAM';
  end if;

  update public.variants set deleted_at = now(), is_active = false
   where product_id = p_product_id and deleted_at is null and not (id = any(v_keep_variants));
  update public.variant_groups set deleted_at = now()
   where product_id = p_product_id and deleted_at is null and not (id = any(v_keep_groups));
  update public.products set updated_at = now() where id = p_product_id;

  return jsonb_build_object('ok', true, 'status', (
    select status from public.products where id = p_product_id), 'children', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', g.id,
      'shade_option_id', g.shade_option_id,
      'sizes', (select coalesce(jsonb_agg(jsonb_build_object('variant_id', v.id, 'size_option_id', v.size_option_id, 'ram_option_id', v.ram_option_id, 'sku', v.sku, 'stock', v.stock)
                                          order by v.option_key), '[]'::jsonb)
                  from public.variants v where v.group_id = g.id and v.deleted_at is null)) order by g.sort), '[]'::jsonb)
    from public.variant_groups g where g.product_id = p_product_id and g.deleted_at is null));
end
$function$
;

commit;
