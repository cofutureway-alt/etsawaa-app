-- Owner 2026-12-10: makeup shades (plans/shades-and-simple-products.md, phase 3).
-- A category switch (uses_shades) lets a colour hold several shades; each shade
-- is a product-scoped option of the global `color_shade` axis, so option keys,
-- carts, orders, returns and labels keep working unchanged.
-- Additive: new nullable columns, one new axis def, replaced functions/view.
begin;

alter table public.categories add column if not exists uses_shades boolean not null default false;
comment on column public.categories.uses_shades is 'Shades on for this category and everything under it (makeup).';

alter table public.attribute_options add column if not exists product_id uuid references public.products(id) on delete cascade;
alter table public.attribute_options add column if not exists shade_code text;
comment on column public.attribute_options.product_id is 'Set only for shade options: the product the shade belongs to.';
comment on column public.attribute_options.shade_code is 'Shade number as the seller typed it (e.g. 102).';
create index if not exists attribute_options_product_idx on public.attribute_options (product_id) where product_id is not null;

alter table public.variant_groups add column if not exists shade_option_id uuid references public.attribute_options(id) on delete set null;
create index if not exists variant_groups_shade_idx on public.variant_groups (shade_option_id) where shade_option_id is not null;

insert into public.attribute_defs (category_id, code, type, label_ar, label_en, is_variant_axis, is_filterable, sort)
select null, 'color_shade', 'color', 'الدرجة', 'Shade', true, false, 1
 where not exists (select 1 from public.attribute_defs where code = 'color_shade' and category_id is null and deleted_at is null);

create or replace function public.fn_category_uses_shades(p_leaf uuid)
returns boolean language sql stable set search_path to 'public' as $$
  select coalesce((
    select bool_or(c.uses_shades) from public.categories c
     where c.deleted_at is null
       and (c.id = p_leaf or c.id::text = any(string_to_array((select k.path from public.categories k where k.id = p_leaf), '/')))
  ), false)
$$;
grant execute on function public.fn_category_uses_shades(uuid) to anon, authenticated;

create or replace function public.fn_admin_set_category_shades(p_category uuid, p_on boolean)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
begin
  perform public.fn_assert_active_actor();
  if not public.has_catalog('attributes') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.categories set uses_shades = coalesce(p_on, false) where id = p_category and deleted_at is null;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  perform public.fn_audit('category.shades', 'categories', p_category::text, null, jsonb_build_object('uses_shades', coalesce(p_on, false)));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_admin_set_category_shades(uuid, boolean) from public, anon;
grant execute on function public.fn_admin_set_category_shades(uuid, boolean) to authenticated;

CREATE OR REPLACE FUNCTION public.fn_option_key_label(p_key text, p_lang text)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select string_agg(
           case when d.code = 'color_shade'
                then concat_ws(' ', o.shade_code, case when p_lang = 'en' then o.label_en else o.label_ar end)
                else case when p_lang = 'en' then o.label_en else o.label_ar end end,
           ' · '
           order by case d.code when 'color' then 0 when 'color_shade' then 1 when 'size' then 2 when 'memory' then 3 else 4 end, o.sort)
    from (
      select case when trim(k) ~ '^[0-9a-f-]{36}$' then trim(k)::uuid end as id
        from unnest(string_to_array(nullif(p_key, ''), ',')) k
    ) kk
    join public.attribute_options o on o.id = kk.id
    join public.attribute_defs d on d.id = o.attribute_id;
$function$;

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
$function$;

CREATE OR REPLACE FUNCTION public.fn_clone_product(p_product_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_g public.variant_groups%rowtype;
  v_new_group uuid;
  v_new_shade uuid;
  v_ids uuid[];
  v_user    uuid := auth.uid();
  v_src     public.products%rowtype;
  v_new     public.products%rowtype;
  v_variant record;
  v_new_sku text;
  v_n       integer := 0;
  v_drift   text[] := '{}'::text[];
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  select * into v_src from public.products where id = p_product_id;
  if v_src.id is null then
    raise exception 'product not found';
  end if;
  -- Admin may clone any product (the admin products page calls this); a vendor
  -- only its own. Without the public.has_permission('products.edit') branch the admin button always failed.
  if not public.has_permission('products.edit')
     and not exists (select 1 from public.vendors where id = v_src.vendor_id and owner_id = v_user) then
    raise exception 'not allowed: not your product' using errcode = '42501';
  end if;
  if coalesce((public.fn_vendor_config() ->> 'allow_clone'), 'true') <> 'true' then
    raise exception 'cloning is disabled';
  end if;

  insert into public.products (
    vendor_id, leaf_category_id, brand_id, name_ar, name_en, desc_ar, desc_en, short_ar, short_en,
    is_fragile, shipping_mode, shipping_class, weight_g, dims, status, sale_starts_at, sale_ends_at
  ) values (
    v_src.vendor_id, v_src.leaf_category_id, v_src.brand_id,
    v_src.name_ar || ' (نسخة)', v_src.name_en || ' (copy)',
    v_src.desc_ar, v_src.desc_en, v_src.short_ar, v_src.short_en,
    v_src.is_fragile, v_src.shipping_mode, v_src.shipping_class, v_src.weight_g, v_src.dims,
    'draft', v_src.sale_starts_at, v_src.sale_ends_at
  ) returning * into v_new;

  update public.products set
    slug_ar = public.fn_product_slug(v_new.name_ar),
    slug_en = public.fn_product_slug(v_new.name_en)
  where id = v_new.id;

  insert into public.product_attribute_values (product_id, attribute_id, option_id, option_ids, value_text, value_number, value_bool)
  select v_new.id, attribute_id, option_id, option_ids, value_text, value_number, value_bool
  from public.product_attribute_values where product_id = v_src.id;

  insert into public.product_facets (product_id, attribute_id, option_id)
  select v_new.id, attribute_id, option_id from public.product_facets where product_id = v_src.id;

  insert into public.product_media (product_id, kind, path, position)
  select v_new.id, kind, path, position from public.product_media where product_id = v_src.id;

  insert into public.product_tags (product_id, tag_id)
  select v_new.id, tag_id from public.product_tags where product_id = v_src.id;

  -- child products first, then their per-size rows (SKUs get a -C<n> suffix)
  for v_g in select * from public.variant_groups where product_id = v_src.id and deleted_at is null loop
    -- a shade belongs to its product: the copy gets its own shade options
    v_new_shade := null;
    if v_g.shade_option_id is not null then
      insert into public.attribute_options (attribute_id, product_id, code, shade_code, label_ar, label_en, color_hex, sort, is_custom, created_by)
      select o.attribute_id, v_new.id, 'sh_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 20), o.shade_code,
             o.label_ar, o.label_en, o.color_hex, o.sort, true, v_user
        from public.attribute_options o where o.id = v_g.shade_option_id
      returning id into v_new_shade;
    end if;
    insert into public.variant_groups (product_id, color_option_id, shade_option_id, price_piastres, sale_price_piastres, sale_starts_at, sale_ends_at, sort)
    values (v_new.id, v_g.color_option_id, v_new_shade, v_g.price_piastres, v_g.sale_price_piastres, v_g.sale_starts_at, v_g.sale_ends_at, v_g.sort)
    returning id into v_new_group;
    insert into public.variant_group_media (group_id, path, position)
    select v_new_group, path, position from public.variant_group_media where group_id = v_g.id;
    for v_variant in select * from public.variants where group_id = v_g.id and deleted_at is null loop
      v_new_sku := coalesce(v_variant.sku, 'SKU') || '-C1';
      while exists (select 1 from public.variants where sku = v_new_sku and deleted_at is null) loop
        v_n := v_n + 1;
        v_new_sku := coalesce(v_variant.sku, 'SKU') || '-C' || (v_n + 1)::text;
      end loop;
      v_n := 0;
      v_ids := case when v_new_shade is null then v_variant.option_ids
                    else array_replace(v_variant.option_ids, v_g.shade_option_id, v_new_shade) end;
      insert into public.variants (product_id, group_id, size_option_id, ram_option_id, sku, option_key, option_ids, price_piastres, sale_price_piastres,
                                   sale_starts_at, sale_ends_at, stock, image_path, is_active)
      values (v_new.id, v_new_group, v_variant.size_option_id, v_variant.ram_option_id, v_new_sku,
              (select coalesce(string_agg(x::text, ',' order by x::text), '') from unnest(v_ids) x), v_ids,
              v_variant.price_piastres, v_variant.sale_price_piastres, v_variant.sale_starts_at, v_variant.sale_ends_at,
              v_variant.stock, v_variant.image_path, v_variant.is_active);
    end loop;
  end loop;

  -- template drift warning: attributes no longer in the current template
  select coalesce(array_agg(pav.attribute_id::text), '{}'::text[]) into v_drift
  from public.product_attribute_values pav
  where pav.product_id = v_new.id
    and not exists (
      select 1 from public.category_attributes ca
      where ca.category_id = v_new.leaf_category_id and ca.attribute_id = pav.attribute_id
    );

  return jsonb_build_object('id', v_new.id, 'name_en', v_new.name_en, 'drifted_attributes', to_jsonb(v_drift));
end $function$;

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
            WHEN COALESCE(evp.percent, 0) >= COALESCE(evc.percent, 0) THEN evp.max_piastres
            ELSE evc.max_piastres
        END AS event_max_piastres,
    st.stock_total,
    r.rating_avg,
    r.rating_count,
    p.featured_permanent OR (EXISTS ( SELECT 1
           FROM product_home_picks hp
          WHERE hp.product_id = p.id AND hp.section = 'featured'::text AND (hp.starts_at IS NULL OR hp.starts_at <= now()) AND (hp.ends_at IS NULL OR hp.ends_at > now()))) OR p.featured_until IS NOT NULL AND p.featured_until > now() OR p.featured_by_vendor AND fn_vendor_featured_slots(p.vendor_id) > 0 OR (EXISTS ( SELECT 1
           FROM ad_campaigns ac
             LEFT JOIN ad_packages ap ON ap.id = ac.package_id
          WHERE ac.product_id = p.id AND ac.status = 'active'::text AND ac.ends_at > now() AND (ap.placement = 'featured_product'::text OR (ac.placement = ANY (ARRAY['home_section'::text, 'category_featured'::text]))))) AS is_featured,
    p.event_hidden AS is_event_hidden,
    (EXISTS ( SELECT 1
           FROM v_active_event_vendors aev
          WHERE aev.vendor_id = v.id AND aev.status = 'refused'::text)) AS vendor_event_refused,
    NOT p.event_hidden AND NOT (EXISTS ( SELECT 1
           FROM v_active_event_vendors aev
          WHERE aev.vendor_id = v.id AND aev.status = 'refused'::text)) AS is_listable,
    p.published_at,
    p.created_at,
    CASE
        WHEN (EXISTS ( SELECT 1
           FROM variant_groups gs
          WHERE gs.product_id = p.id AND gs.deleted_at IS NULL AND gs.shade_option_id IS NOT NULL)) THEN COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', so.id, 'hex', so.color_hex, 'label_ar', concat_ws(' ', so.shade_code, so.label_ar), 'label_en', concat_ws(' ', so.shade_code, so.label_en), 'image', ( SELECT m.path
                   FROM variant_group_media m
                  WHERE m.group_id = sg.id
                  ORDER BY m."position"
                 LIMIT 1)) ORDER BY sg.sort) AS jsonb_agg
           FROM variant_groups sg
             JOIN attribute_options so ON so.id = sg.shade_option_id
          WHERE sg.product_id = p.id AND sg.deleted_at IS NULL AND (EXISTS ( SELECT 1
                   FROM variants vs
                  WHERE vs.group_id = sg.id AND vs.deleted_at IS NULL AND vs.is_active))), '[]'::jsonb)
        ELSE
    COALESCE(( SELECT jsonb_agg(jsonb_build_object('id', x.id, 'hex', x.color_hex, 'label_ar', x.label_ar, 'label_en', x.label_en, 'image', x.image) ORDER BY x.sort) AS jsonb_agg
           FROM ( SELECT DISTINCT ON (g.color_option_id) o.id,
                    o.color_hex,
                    o.label_ar,
                    o.label_en,
                    g.sort,
                    ( SELECT m.path
                           FROM variant_group_media m
                          WHERE m.group_id = g.id
                          ORDER BY m."position"
                         LIMIT 1) AS image
                   FROM variant_groups g
                     JOIN attribute_options o ON o.id = g.color_option_id
                  WHERE g.product_id = p.id AND g.deleted_at IS NULL AND (EXISTS ( SELECT 1
                           FROM variants vv
                          WHERE vv.group_id = g.id AND vv.deleted_at IS NULL AND vv.is_active))
                  ORDER BY g.color_option_id, g.sort) x), '[]'::jsonb)
    END AS colors,
    pr.min_regular_piastres,
    pr.max_discount_percent,
    COALESCE(( SELECT sum(oi.qty) AS sum
           FROM order_items oi
             JOIN orders o ON o.id = oi.order_id
          WHERE oi.product_id = p.id AND (o.status <> ALL (ARRAY['cancelled'::text, 'pending_payment'::text]))), 0::bigint)::integer AS sold_count,
    ( SELECT sv.id
           FROM variants sv
          WHERE sv.product_id = p.id AND sv.deleted_at IS NULL AND sv.is_active AND (( SELECT count(*) AS count
                   FROM variants c2
                  WHERE c2.product_id = p.id AND c2.deleted_at IS NULL AND c2.is_active)) = 1
         LIMIT 1) AS single_variant_id,
    ( SELECT count(*)::integer AS count
           FROM variant_groups sc
          WHERE sc.product_id = p.id AND sc.deleted_at IS NULL AND sc.shade_option_id IS NOT NULL AND (EXISTS ( SELECT 1
                   FROM variants vs2
                  WHERE vs2.group_id = sc.id AND vs2.deleted_at IS NULL AND vs2.is_active))) AS shade_count,
    COALESCE(( SELECT max(v5.price_piastres) > min(v5.price_piastres)
           FROM variants v5
          WHERE v5.product_id = p.id AND v5.deleted_at IS NULL AND v5.is_active AND v5.price_piastres IS NOT NULL), false) AS has_price_range
   FROM products p
     JOIN vendors v ON v.id = p.vendor_id
     LEFT JOIN categories cat ON cat.id = p.leaf_category_id
     LEFT JOIN brands b ON b.id = p.brand_id
     LEFT JOIN vendor_levels lvl ON lvl.id = v.level_id
     LEFT JOIN LATERAL ( SELECT pm.path
           FROM product_media pm
          WHERE pm.product_id = p.id AND pm.kind = 'image'::text
          ORDER BY pm."position"
         LIMIT 1) img ON true
     LEFT JOIN LATERAL ( SELECT min(
                CASE
                    WHEN COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now() AND v2.sale_price_piastres < v2.price_piastres AND (COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL OR COALESCE(v2.sale_ends_at, p.sale_ends_at) > now()) AND v2.sale_price_piastres IS NOT NULL THEN LEAST(v2.price_piastres, v2.sale_price_piastres)
                    ELSE v2.price_piastres
                END) AS min_price_piastres,
            min(
                CASE
                    WHEN COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now() AND v2.sale_price_piastres < v2.price_piastres AND (COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL OR COALESCE(v2.sale_ends_at, p.sale_ends_at) > now()) AND v2.sale_price_piastres IS NOT NULL THEN v2.sale_price_piastres
                    ELSE NULL::integer
                END) AS min_sale_price_piastres,
            bool_or(COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now() AND v2.sale_price_piastres < v2.price_piastres AND (COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL OR COALESCE(v2.sale_ends_at, p.sale_ends_at) > now()) AND v2.sale_price_piastres IS NOT NULL) AS has_sale,
            min(v2.price_piastres) AS min_regular_raw,
            (array_agg(v2.price_piastres ORDER BY (
                CASE
                    WHEN COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now() AND v2.sale_price_piastres < v2.price_piastres AND (COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL OR COALESCE(v2.sale_ends_at, p.sale_ends_at) > now()) AND v2.sale_price_piastres IS NOT NULL THEN v2.sale_price_piastres
                    ELSE v2.price_piastres
                END), v2.price_piastres))[1] AS min_regular_piastres,
            COALESCE(max(
                CASE
                    WHEN COALESCE(v2.sale_starts_at, p.sale_starts_at, '-infinity'::timestamp with time zone) <= now() AND v2.sale_price_piastres < v2.price_piastres AND (COALESCE(v2.sale_ends_at, p.sale_ends_at) IS NULL OR COALESCE(v2.sale_ends_at, p.sale_ends_at) > now()) AND v2.sale_price_piastres IS NOT NULL THEN round((v2.price_piastres - v2.sale_price_piastres)::numeric * 100::numeric / v2.price_piastres::numeric)
                    ELSE NULL::numeric
                END), 0::numeric)::integer AS max_discount_percent
           FROM variants v2
          WHERE v2.product_id = p.id AND v2.deleted_at IS NULL AND v2.is_active AND v2.price_piastres IS NOT NULL) pr ON true
     LEFT JOIN LATERAL ( SELECT COALESCE(sum(v3.stock), 0::bigint) AS stock_total
           FROM variants v3
          WHERE v3.product_id = p.id AND v3.deleted_at IS NULL AND v3.is_active) st ON true
     LEFT JOIN LATERAL ( SELECT round(avg(rw.rating), 1) AS rating_avg,
            count(*)::integer AS rating_count
           FROM reviews rw
          WHERE rw.product_id = p.id AND rw.status = 'published'::text) r ON true
     LEFT JOIN LATERAL ( SELECT d.percent,
            d.max_discount_piastres AS max_piastres
           FROM v_active_event_vendors aev
             JOIN event_discounts d ON d.event_id = aev.event_id
          WHERE aev.vendor_id = p.vendor_id AND aev.status = 'accepted'::text AND d.scope = 'product'::text AND d.ref_id = p.id
          ORDER BY d.percent DESC
         LIMIT 1) evp ON true
     LEFT JOIN LATERAL ( SELECT d.percent,
            d.max_discount_piastres AS max_piastres
           FROM v_active_event_vendors aev
             JOIN event_discounts d ON d.event_id = aev.event_id
          WHERE aev.vendor_id = p.vendor_id AND aev.status = 'accepted'::text AND d.scope = 'category'::text AND fn_category_within(p.leaf_category_id, d.ref_id)
          ORDER BY d.percent DESC
         LIMIT 1) evc ON true
  WHERE p.status = 'approved'::text AND p.deleted_at IS NULL AND v.status = 'active'::text AND v.verification_status <> 'grace_expired'::text AND NOT v.hidden_from_listings AND NOT (v.team_products_hidden AND (EXISTS ( SELECT 1
           FROM profiles team_owner
          WHERE team_owner.id = v.owner_id AND (team_owner.role = ANY (ARRAY['admin'::text, 'staff'::text])))));

commit;
