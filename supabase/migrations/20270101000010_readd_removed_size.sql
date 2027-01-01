-- A size (or colour + size) that was removed and is added again was refused
-- with stock_conflict for ever: its old row is kept as deleted and the page
-- cannot know that row's stock. Autosave creates such rows by itself while the
-- seller is still picking sizes (owner report 2027-01-01).
-- Only the conflict rule of fn_save_children changes; the rest is the live body.
begin;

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
  v_new_variant boolean; v_was_deleted boolean; v_live_stock integer;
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
      SELECT stock, deleted_at IS NOT NULL INTO v_live_stock, v_was_deleted FROM public.variants WHERE id=v_variant FOR UPDATE;
      -- A conflict = this save would overwrite a stock the seller has not seen.
      --  * same number as the saved one: nothing is overwritten (a repeated save)
      --  * a removed row added again without a known stock: it starts over
      IF NOT v_new_variant
         AND v_live_stock IS DISTINCT FROM coalesce((s->>'stock')::integer, 0)
         AND (CASE WHEN s ? 'original_stock' THEN v_live_stock IS DISTINCT FROM (s->>'original_stock')::integer
                  ELSE NOT v_was_deleted END) THEN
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
