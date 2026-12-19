begin;

-- L64 F-36c0a24ff4: bound search inputs and revoke direct anon execute
CREATE OR REPLACE FUNCTION public.ar_norm(txt text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  select btrim(regexp_replace(
    replace(replace(replace(replace(replace(
      regexp_replace(
        regexp_replace(
          translate(lower(left(coalesce(txt, ''), 500)),
            '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
          '[ًٌٍَُِّْٰـ]', '', 'g'),
        '[أإآٱ]', 'ا', 'g'),
      'ؤ', 'و'), 'ئ', 'ي'), 'ى', 'ي'), 'ة', 'ه'), 'ء', ''),
    '\s+', ' ', 'g'))
$function$
;

-- L64 F-36c0a24ff4: cap the query and haystack before regex/position work
CREATE OR REPLACE FUNCTION public.fn_search_match(p_hay text, p_q text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
AS $function$
  select not exists (
    select 1
    from regexp_split_to_table(public.ar_norm(left(coalesce(p_q, ''), 80)), '\s+') as t(token)
    where t.token <> ''
      and position(t.token in public.ar_norm(left(coalesce(p_hay, ''), 500))) = 0
  )
$function$
;

revoke all on function public.ar_norm(text) from public, anon;
revoke all on function public.fn_search_match(text, text) from public, anon;

-- L38 F-4892f4e4cb: fn_tsv_match only sees storefront-visible products
CREATE OR REPLACE FUNCTION public.fn_tsv_match(p_id uuid, p_q text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select exists (
    select 1
    from public.products p
    join public.v_storefront_products vp on vp.id = p.id
    where p.id = p_id
      and vp.min_price_piastres is not null
      and vp.is_listable
      and p.search_tsv @@ websearch_to_tsquery('arabic', p_q)
  );
$function$
;

-- L103 F-907604fdd8: cap query and source words only from listable products
CREATE OR REPLACE FUNCTION public.fn_search_did_you_mean(p_q text)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select case
    when char_length(btrim(coalesce(p_q, ''))) < 2 then null
    else (
      select word from (
        select word, similarity(public.ar_norm(word), public.ar_norm(left(btrim(coalesce(p_q, '')), 60))) as sim
        from (
          select distinct (regexp_split_to_table(name_ar, '\s+')) as word
          from public.v_storefront_products
          where min_price_piastres is not null and is_listable
          union
          select distinct (regexp_split_to_table(name_en, '\s+')) as word
          from public.v_storefront_products
          where min_price_piastres is not null and is_listable
        ) words
        where word <> '' and similarity(public.ar_norm(word), public.ar_norm(left(btrim(coalesce(p_q, '')), 60))) > 0.2
        order by sim desc limit 1
      ) best
    )
  end
$function$
;

-- L40 F-39c3765a69: cap merged items and only record public products
CREATE OR REPLACE FUNCTION public.fn_recently_viewed_merge(p_items jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_count integer; v_item jsonb; v_at timestamptz; v_n integer := 0;
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_items is not null and jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'bad_items' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    v_n := v_n + 1;
    if v_n > 50 then exit; end if;
    if v_item->>'product_id' is null then continue; end if;
    begin
      v_at := coalesce((v_item->>'viewed_at')::timestamptz, now());
      if not public.product_is_public((v_item->>'product_id')::uuid) then
        continue;
      end if;
      insert into public.recently_viewed (user_id, product_id, viewed_at)
      values (auth.uid(), (v_item->>'product_id')::uuid, v_at)
      on conflict (user_id, product_id) do update
        set viewed_at = greatest(recently_viewed.viewed_at, excluded.viewed_at);
    exception when invalid_text_representation or invalid_datetime_format then
      continue; -- skip malformed guest rows instead of failing the merge
    end;
  end loop;
  perform public.fn_recently_viewed_prune(auth.uid());
  select count(*) into v_count from public.recently_viewed where user_id = auth.uid();
  return v_count;
end $function$
;

-- L108 F-348f9aac95: caller-owned prune only; direct client execute revoked
CREATE OR REPLACE FUNCTION public.fn_recently_viewed_prune(p_user uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.fn_assert_active_actor();
  delete from public.recently_viewed
  where p_user = auth.uid()
    and user_id = p_user
    and product_id in (
      select product_id from (
        select product_id, row_number() over (order by viewed_at desc) rn
        from public.recently_viewed where user_id = p_user
      ) ranked where rn > 20
    );
$function$
;

revoke all on function public.fn_recently_viewed_prune(uuid) from public, anon, authenticated;

-- L82 X-f15d9b0afb: page/per_page clamp (L65/L100/L101/L102 caps kept from 20261218000070)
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
  v_page integer;
  v_off integer;
  v_limit integer;
  v_order text;
  v_seed text;
  v_recommended_order text;
begin
  -- L82 X-f15d9b0afb: clamp page to 1..500 and per_page to 1..60
  v_page := least(greatest(coalesce(p_page, 1), 1), 500);
  v_limit := greatest(least(coalesce(p_per_page, 24), 60), 1);
  v_off := (v_page - 1) * v_limit;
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
      return jsonb_build_object('total', 0, 'page', v_page, 'per_page', v_limit,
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
    'page', v_page,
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

-- L50 X-39ad7f18e9: internal coupon-scope helper; no direct client execute
revoke all on function public.c_scope_ok(uuid, jsonb) from public, anon, authenticated;

-- L70 X-fc0b9f0654 / L46 X-28a3064434: bound coupon inputs; server-only execute
CREATE OR REPLACE FUNCTION public.fn_apply_coupon(p_code text, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c record; v_subtotal integer := 0; v_eligible integer := 0;
        v_eligible_subtotal integer := 0; v_line jsonb; v_on_sale boolean;
        v_discount integer := 0; v_uses_total integer := 0; v_uses_user integer := 0;
        v_has_include boolean; v_scope_ok boolean;
        v_line_commission integer; v_line_disc integer;
        v_product_discount integer := 0; v_pair public.coupons%rowtype; v_pair_res jsonb;
        v_alloc integer[] := '{}'; v_cd_alloc integer[] := '{}'; v_index integer := 0;
begin
  -- L70 X-fc0b9f0654: bound caller-supplied input before any per-line work
  if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) > 60 then
    return jsonb_build_object('ok', false, 'reason', 'too_many_lines');
  end if;
  if char_length(coalesce(p_code, '')) > 40 then
    return jsonb_build_object('ok', false, 'reason', 'bad_code');
  end if;
  select * into c from public.coupons
    where upper(code) = upper(coalesce(p_code, '')) limit 1;
  if c is null or c.status <> 'active' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if (c.starts_at is not null and c.starts_at > now())
     or (c.ends_at is not null and c.ends_at <= now()) then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if c.max_uses_total is not null then
    select count(*) into v_uses_total from public.coupon_redemptions where coupon_id = c.id;
    if v_uses_total >= c.max_uses_total then
      return jsonb_build_object('ok', false, 'reason', 'limit');
    end if;
  end if;
  if c.max_uses_per_user is not null and auth.uid() is not null then
    select count(*) into v_uses_user from public.coupon_redemptions
      where coupon_id = c.id and user_id = auth.uid();
    if v_uses_user >= c.max_uses_per_user then
      return jsonb_build_object('ok', false, 'reason', 'limit');
    end if;
  end if;

  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_subtotal := v_subtotal + coalesce((v_line->>'unit_price_piastres')::integer, 0) * coalesce((v_line->>'qty')::integer, 0);
  end loop;
  if v_subtotal < c.min_subtotal_piastres then
    return jsonb_build_object('ok', false, 'reason', 'min_subtotal');
  end if;

  select exists (select 1 from public.coupon_scopes where coupon_id = c.id and mode = 'include')
    into v_has_include;
  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_on_sale := coalesce((v_line->>'on_sale')::boolean, false);
    if c.exclude_sale_items and v_on_sale then
      continue;
    end if;
    v_scope_ok := true;
    if v_has_include then
      select bool_or(
        (scope = 'vendor'   and ref_id = (v_line->>'vendor_id')::uuid)
        or (scope = 'category' and public.fn_category_within((v_line->>'leaf_category_id')::uuid, ref_id))
        or (scope = 'brand'    and ref_id = (v_line->>'brand_id')::uuid)
        or (scope = 'product'  and ref_id = (v_line->>'product_id')::uuid)
      ) into v_scope_ok
      from public.coupon_scopes where coupon_id = c.id and mode = 'include';
    end if;
    if exists (
      select 1 from public.coupon_scopes s
      where s.coupon_id = c.id and s.mode = 'exclude' and (
        (s.scope = 'vendor'   and s.ref_id = (v_line->>'vendor_id')::uuid)
        or (s.scope = 'category' and public.fn_category_within((v_line->>'leaf_category_id')::uuid, s.ref_id))
        or (s.scope = 'brand'    and s.ref_id = (v_line->>'brand_id')::uuid)
        or (s.scope = 'product'  and s.ref_id = (v_line->>'product_id')::uuid)
      )
    ) then
      v_scope_ok := false;
    end if;
    if v_scope_ok then
      v_eligible := v_eligible + coalesce((v_line->>'qty')::integer, 0);
      v_eligible_subtotal := v_eligible_subtotal
        + coalesce((v_line->>'unit_price_piastres')::integer, 0) * coalesce((v_line->>'qty')::integer, 0);
    end if;
  end loop;

  if v_eligible = 0 then
    return jsonb_build_object('ok', false, 'reason', 'not_eligible');
  end if;

  if c.type = 'percent' then
    v_discount := (v_eligible_subtotal * c.value) / 100;
  elsif c.type = 'commission_percent' then
    -- Companion product discount is allocated in its own scope before commission.
    IF coalesce(c.pairs_with,'') <> '' THEN
      SELECT * INTO v_pair FROM public.coupons WHERE upper(code)=upper(c.pairs_with) AND status='active' AND stackable AND type IN ('percent','fixed');
      IF v_pair.id IS NOT NULL THEN
        v_pair_res := public.fn_apply_coupon(v_pair.code,p_lines);
        IF coalesce((v_pair_res->>'ok')::boolean,false) THEN
          v_product_discount := (v_pair_res->>'discount_piastres')::integer;
          v_alloc := public.fn_coupon_product_alloc(v_pair.id,p_lines,v_product_discount);
        ELSE v_pair.id := NULL; END IF;
      END IF;
    END IF;
    FOR v_line IN SELECT * FROM jsonb_array_elements(coalesce(p_lines,'[]'::jsonb)) LOOP
      v_index := v_index+1; v_line_disc := 0;
      IF public.c_scope_ok(c.id,v_line) AND NOT (c.exclude_sale_items AND coalesce((v_line->>'on_sale')::boolean,false)) THEN
        v_line_commission := trunc(greatest((v_line->>'unit_price_piastres')::bigint * (v_line->>'qty')::integer - coalesce(v_alloc[v_index],0),0)
          * coalesce((v_line->>'commission_bps')::integer, round(public.fn_vendor_line_commission((v_line->>'vendor_id')::uuid,(v_line->>'leaf_category_id')::uuid)*100)::integer,0) / 10000.0)::integer;
        v_line_disc := least(trunc(v_line_commission * c.value / 100.0)::integer,v_line_commission,
          greatest(coalesce(c.max_discount_piastres,2147483647)-v_discount,0));
      END IF;
      v_cd_alloc := array_append(v_cd_alloc,v_line_disc); v_discount := v_discount+v_line_disc;
    END LOOP;
  else
    v_discount := c.value; -- fixed, once per order
  end if;
  if c.max_discount_piastres is not null and v_discount > c.max_discount_piastres then
    v_discount := c.max_discount_piastres;
  end if;
  if c.type <> 'commission_percent' and v_discount > v_eligible_subtotal then
    v_discount := v_eligible_subtotal;
  end if;
  return jsonb_build_object(
    'ok', true,
    'coupon_id', c.id,
    'type', c.type,
    'discount_piastres', v_discount + v_product_discount,
    'product_discount_piastres', CASE WHEN c.type='commission_percent' THEN v_product_discount ELSE v_discount END,
    'commission_discount_piastres', CASE WHEN c.type='commission_percent' THEN v_discount ELSE 0 END,
    'product_coupon_id', CASE WHEN c.type='commission_percent' THEN v_pair.id ELSE c.id END,
    'commission_discounts', to_jsonb(v_cd_alloc),
    'free_shipping', c.free_shipping OR coalesce((v_pair_res->>'free_shipping')::boolean,false),
    'eligible_count', v_eligible
  );
end $function$
;

revoke all on function public.fn_apply_coupon(text, jsonb) from public, anon, authenticated;

-- L13 F-873ccba30a / L78 X-13e2c1f9b0 / L109 F-beb1ccc1b6: refund evidence and item bounds
CREATE OR REPLACE FUNCTION public.fn_request_refund(p_order_id uuid, p_kind text, p_items jsonb, p_description text, p_evidence jsonb, p_resolution text DEFAULT 'refund'::text, p_replacements jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_order orders%rowtype;
  v_request_id uuid;
  v_item jsonb;
  v_oi record;
  v_already integer;
  v_qty integer;
  v_reason text;
  v_window_days integer;
  v_resolution text := coalesce(nullif(p_resolution, ''), 'refund');
  v_products uuid[] := '{}'::uuid[];
  v_rep jsonb;
  v_var record;
  v_settings jsonb;
  v_seen uuid[] := '{}'::uuid[];
  v_evidence jsonb;
  v_evidence_path text;
  v_item_id uuid;
  v_item_seen uuid[] := '{}'::uuid[];
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  -- #101: bound the evidence list (the UI allows 5 files)
  if p_evidence is not null and (jsonb_typeof(p_evidence) <> 'array'
      or jsonb_array_length(p_evidence) > 5 or octet_length(p_evidence::text) > 4000) then
    return jsonb_build_object('ok', false, 'reason', 'bad_evidence');
  end if;
  -- L13 F-873ccba30a / L78 X-13e2c1f9b0: every entry is a bounded path inside the caller's own documents folder
  if p_evidence is not null then
    for v_evidence in select * from jsonb_array_elements(p_evidence) loop
      if jsonb_typeof(v_evidence) <> 'string' then
        return jsonb_build_object('ok', false, 'reason', 'bad_evidence');
      end if;
      v_evidence_path := v_evidence #>> '{}';
      if char_length(v_evidence_path) > 300
         or v_evidence_path !~ ('^u/' || v_uid::text || '/[A-Za-z0-9._-]+$') then
        return jsonb_build_object('ok', false, 'reason', 'bad_evidence');
      end if;
    end loop;
  end if;
  -- the order row is the lock every request creator takes before counting
  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if p_kind not in ('return', 'warranty') then
    return jsonb_build_object('ok', false, 'reason', 'bad_kind');
  end if;
  if v_order.delivered_at is null then
    return jsonb_build_object('ok', false, 'reason', 'not_delivered');
  end if;
  v_window_days := case when p_kind = 'return' then 14 else 30 end;
  if v_order.delivered_at + make_interval(days => v_window_days) < now() then
    return jsonb_build_object('ok', false, 'reason', 'window_expired', 'days', v_window_days);
  end if;
  -- L109 F-beb1ccc1b6: bound the item list before the per-item lookups
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_items');
  end if;
  if jsonb_array_length(p_items) > 50 then
    return jsonb_build_object('ok', false, 'reason', 'too_many_items');
  end if;
  if v_resolution not in ('refund', 'same_product', 'other_products') then
    return jsonb_build_object('ok', false, 'reason', 'bad_resolution');
  end if;

  -- 1) every returned line, before anything is saved
  for v_item in select * from jsonb_array_elements(p_items) loop
    -- L109 F-beb1ccc1b6: reject a duplicate id before repeating the queries
    v_item_id := nullif(v_item->>'order_item_id', '')::uuid;
    if v_item_id is null then
      return jsonb_build_object('ok', false, 'reason', 'item_not_in_order');
    end if;
    if v_item_id = any(v_item_seen) then
      return jsonb_build_object('ok', false, 'reason', 'duplicate_item');
    end if;
    v_item_seen := v_item_seen || v_item_id;
    v_qty := coalesce((v_item->>'qty')::integer, 0);
    v_reason := coalesce(nullif(v_item->>'reason', ''), 'defect');
    select * into v_oi from public.order_items oi
      where oi.id = v_item_id and oi.order_id = p_order_id;
    if not found then
      return jsonb_build_object('ok', false, 'reason', 'item_not_in_order');
    end if;
    if v_qty <= 0 then
      return jsonb_build_object('ok', false, 'reason', 'qty_exceeded', 'order_item_id', v_oi.id, 'remaining', 0);
    end if;
    if v_reason not in ('defect', 'wrong_item', 'damaged', 'not_received', 'change_of_mind') then
      return jsonb_build_object('ok', false, 'reason', 'bad_reason');
    end if;
    -- requested across open requests never exceeds the purchased qty
    -- (a rejected or closed request frees its units again)
    select coalesce(sum(rri.qty), 0) into v_already
      from public.refund_request_items rri join public.refund_requests rr on rr.id = rri.refund_request_id
      where rri.order_item_id = v_oi.id and rr.status not in ('rejected', 'closed')
        and coalesce(rri.decision, '') <> 'reject';
    if v_already + v_qty > v_oi.qty then
      return jsonb_build_object('ok', false, 'reason', 'qty_exceeded',
        'order_item_id', v_oi.id, 'remaining', greatest(v_oi.qty - v_already, 0));
    end if;
    v_products := v_products || v_oi.product_id;
  end loop;

  -- 2) the replacement products (exchange only)
  if v_resolution <> 'refund' then
    select value into v_settings from public.settings where key = 'returns';
    if coalesce((v_settings->>'exchange_enabled')::boolean, true) = false then
      return jsonb_build_object('ok', false, 'reason', 'exchange_disabled');
    end if;
    if jsonb_array_length(coalesce(p_replacements, '[]'::jsonb)) = 0 then
      return jsonb_build_object('ok', false, 'reason', 'no_replacements');
    end if;
    if jsonb_array_length(p_replacements) > 10 then
      return jsonb_build_object('ok', false, 'reason', 'too_many_replacements');
    end if;
    for v_rep in select * from jsonb_array_elements(p_replacements) loop
      v_qty := coalesce((v_rep->>'qty')::integer, 0);
      if v_qty <= 0 or v_qty > 20 then
        return jsonb_build_object('ok', false, 'reason', 'bad_replacement_qty');
      end if;
      select v.id, v.product_id into v_var from public.variants v
       where v.id = nullif(v_rep->>'variant_id', '')::uuid;
      if not found then
        return jsonb_build_object('ok', false, 'reason', 'replacement_unavailable');
      end if;
      if v_var.id = any(v_seen) then
        return jsonb_build_object('ok', false, 'reason', 'duplicate_replacement');
      end if;
      v_seen := v_seen || v_var.id;
      if v_resolution = 'same_product' and not (v_var.product_id = any(v_products)) then
        return jsonb_build_object('ok', false, 'reason', 'not_same_product');
      end if;
      if not public.fn_variant_sellable(v_var.id, v_qty)
         or not exists (select 1 from public.v_storefront_products sp where sp.id = v_var.product_id and sp.is_listable) then
        return jsonb_build_object('ok', false, 'reason', 'replacement_unavailable', 'variant_id', v_var.id);
      end if;
    end loop;
  end if;

  -- 3) save
  insert into public.refund_requests (order_id, user_id, kind, description, evidence, status, resolution)
  values (p_order_id, v_uid, p_kind, left(coalesce(p_description, ''), 2000),
      coalesce(p_evidence, '[]'::jsonb), 'pending_admin', v_resolution)
  returning id into v_request_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.refund_request_items (refund_request_id, order_item_id, qty, reason)
    values (v_request_id, (v_item->>'order_item_id')::uuid, (v_item->>'qty')::integer,
            coalesce(nullif(v_item->>'reason', ''), 'defect'));
  end loop;
  if v_resolution <> 'refund' then
    for v_rep in select * from jsonb_array_elements(p_replacements) loop
      insert into public.refund_replacements (refund_request_id, variant_id, product_id, qty)
      select v_request_id, v.id, v.product_id, (v_rep->>'qty')::integer
        from public.variants v where v.id = (v_rep->>'variant_id')::uuid;
    end loop;
  end if;

  insert into public.order_status_history (order_id, status, note)
  values (p_order_id, v_order.status, case when v_resolution = 'refund' then 'refund_requested' else 'exchange_requested' end);
  perform public.fn_refund_event(v_request_id, 'created', null,
    jsonb_build_object('source', 'customer', 'resolution', v_resolution));

  -- notify the customer + everyone who handles refunds
  perform public.fn_notify(v_uid, 'refund_submitted', jsonb_build_object(
    'ar', jsonb_build_object('title', case when v_resolution = 'refund' then 'تم استلام طلب الاسترجاع' else 'تم استلام طلب الاستبدال' end,
                             'body', 'ستراجع الإدارة طلبك قريبًا'),
    'en', jsonb_build_object('title', case when v_resolution = 'refund' then 'Refund request received' else 'Exchange request received' end,
                             'body', 'Your request is now under review'),
    'link', '/account/returns'));
  perform public.fn_notify(a.actor_id, 'refund_submitted_admin', jsonb_build_object(
    'ar', jsonb_build_object('title', case when v_resolution = 'refund' then 'طلب استرجاع جديد' else 'طلب استبدال جديد' end,
                             'body', 'الطلب ' || v_order.number),
    'en', jsonb_build_object('title', case when v_resolution = 'refund' then 'New refund request' else 'New exchange request' end,
                             'body', 'Order ' || v_order.number),
    'link', '/admin/refunds'))
    from (select id as actor_id from public.profiles where role = 'admin') a;

  return jsonb_build_object('ok', true, 'refund_request_id', v_request_id);
end $function$
;

-- L4 F-701ad3135b / L83 X-c51df77e30 / L55 F-52c2c9f1bb / L84 X-24a4e5b15b: terms gate, cart cap, coupon release
CREATE OR REPLACE FUNCTION public.fn_create_order(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_addr jsonb := p_payload->'address';
  v_phone_alternate text := nullif(btrim(v_addr->>'phone_alternate'), '');
  v_method text := p_payload->>'payment_method';
  v_coupon_code text := nullif(trim(coalesce(p_payload->>'coupon_code', '')), '');
  v_attempt uuid := nullif(p_payload->>'attempt_key', '')::uuid;
  -- set only by fn_refund_make_exchange inside its own transaction
  v_exchange uuid := nullif(current_setting('etsawaa.exchange_request', true), '')::uuid;
  v_existing orders%rowtype;
  v_profile record;
  v_area record;
  r record;
  x record;
  v_it record;

  v_cod_cap integer := 500000;
  v_shipping integer;
  v_lines jsonb := '[]'::jsonb;          -- coupon validation lines
  v_rows jsonb := '[]'::jsonb;           -- priced rows for insertion
  v_row jsonb;
  v_subtotal integer := 0;

  v_vendor_ids uuid[] := '{}'::uuid[];
  v_vendor_mode boolean := false;        -- any vendor-shipped item

  v_coupon_row public.coupons%rowtype;
  v_product_coupon public.coupons%rowtype;
  v_coupon jsonb;
  v_discount integer := 0;               -- product-funded
  v_cd_discount integer := 0;            -- commission-funded (VO-22)
  v_free_shipping boolean := false;
  v_eligible_subtotal integer := 0;
  v_line_discount integer;
  v_running integer := 0;
  v_last_eligible integer := -1;

  v_total integer;
  v_cod_fee integer := 0;
  v_wallet_request bigint := 0;
  v_wallet_available bigint;
  v_wallet_paid integer := 0;
  v_wallet_full boolean := false;
  v_wallet_res jsonb;
  v_order_id uuid;
  v_number text;
  v_yy smallint;
  v_seq integer;
  v_group_id uuid;
  v_group_subtotal integer;
  v_group_discount integer;
  v_group_commission integer;
  v_commission_bps integer;
  v_rate numeric;
  v_event record;
  v_event_percent integer := 0;
  v_event_cap integer;
  v_unit integer;
  v_unavailable text := '';
  v_order_status text;
  v_vid uuid;
  v_i integer;
  v_count integer;
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  -- L4 F-701ad3135b / L83 X-c51df77e30: the buyer must have accepted the current
  -- Terms (same predicate as fn_legal_status; enforced for direct RPC callers too)
  if exists (select 1 from public.legal_documents d where d.kind = 'terms' and d.is_current)
     and not exists (
       select 1 from public.legal_acceptances la
       join public.legal_documents d on d.id = la.document_id
       where la.user_id = v_uid and la.kind = 'terms' and d.kind = 'terms' and d.is_current
     ) then
    return jsonb_build_object('ok', false, 'reason', 'terms_required');
  end if;
  -- L84 X-24a4e5b15b: abandoned unpaid card orders stop holding coupon uses
  -- (a later payment retry records them again in fn_confirm_payment)
  delete from public.coupon_redemptions cr
   using public.orders o
   where cr.order_id = o.id
     and (
       (o.status = 'pending_payment' and o.created_at < now() - interval '24 hours')
       -- abandoned COD orders stay 'processing' from creation; release them after 7 days
       or (o.payment_method = 'cod' and o.payment_status = 'cod_pending'
           and o.status = 'processing' and o.created_at < now() - interval '7 days')
     );

  -- idempotency: the same attempt key resolves to the same order (no dupes)
  if v_attempt is not null then
    select * into v_existing from public.orders where attempt_key = v_attempt;
    if found and v_existing.user_id is distinct from v_uid then
      return jsonb_build_object('ok', false, 'reason', 'attempt_conflict');
    end if;
    if found then
      return jsonb_build_object('ok', true, 'order_id', v_existing.id,
        'number', v_existing.number, 'payment_method', v_existing.payment_method,
        'wallet_paid_piastres', v_existing.wallet_paid_piastres,
        'duplicate', true);
    end if;
  end if;

  -- exchange mode: the lines come from the approved request's replacements
  if v_exchange is not null and not exists (
       select 1 from public.refund_requests rq
        where rq.id = v_exchange and rq.user_id = v_uid and rq.status = 'approved'
          and rq.exchange_order_id is null) then
    return jsonb_build_object('ok', false, 'reason', 'bad_exchange');
  end if;
  if v_exchange is null then
    -- L55 F-52c2c9f1bb: bound the number of locked cart lines (same cap as fn_cart_add)
    select count(*) into v_count from public.cart_items where user_id = v_uid;
    if v_count > 60 then
      return jsonb_build_object('ok', false, 'reason', 'cart_too_large');
    end if;
    perform 1 from public.cart_items where user_id = v_uid order by variant_id for update;
  end if;

  if v_method not in ('kashier', 'cod', 'wallet') then
    return jsonb_build_object('ok', false, 'reason', 'bad_payment_method');
  end if;

  -- account email is the order email — taken from the profile, never the payload
  select email, coalesce(phone, '') into v_profile from public.profiles where id = v_uid;
  if v_profile.email is null or v_profile.email = '' then
    return jsonb_build_object('ok', false, 'reason', 'email_missing');
  end if;

  -- An alternate is optional; supplied numbers use the same format as the primary.
  if coalesce(trim(v_addr->>'full_name'), '') = ''
     or coalesce(trim(v_addr->>'address1'), '') = ''
     or coalesce(trim(v_addr->>'phone_primary'), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'address_incomplete');
  end if;
  if (v_addr->>'phone_primary') = v_phone_alternate then
    return jsonb_build_object('ok', false, 'reason', 'phones_equal');
  end if;
  if (v_addr->>'phone_primary') !~ '^\+201(0|1|2|5)[0-9]{8}$'
     or (v_phone_alternate is not null and v_phone_alternate !~ '^\+201(0|1|2|5)[0-9]{8}$') then
    return jsonb_build_object('ok', false, 'reason', 'phone_invalid');
  end if;

  select a.id, a.governorate_id, a.is_active, a.name_ar, a.name_en,
         g.is_active as gov_active, g.shipping_fee_piastres, g.name_ar as gov_ar, g.name_en as gov_en
    into v_area
    from public.areas a join public.governorates g on g.id = a.governorate_id
    where a.id = (v_addr->>'area_id')::bigint
      and a.governorate_id = (v_addr->>'governorate_id')::smallint;
  if not found or not v_area.is_active or not v_area.gov_active then
    return jsonb_build_object('ok', false, 'reason', 'area_unavailable');
  end if;
  v_shipping := v_area.shipping_fee_piastres;
  -- an exchange whose reason is not the customer's ships free (set only by
  -- fn_refund_make_exchange inside its own transaction)
  if coalesce(current_setting('etsawaa.exchange_free_shipping', true), '') = 'on' then
    v_shipping := 0;
  end if;

  -- COD cap from settings (default 5,000 EGP)
  select coalesce((s.value->>'cod_max_total_piastres')::integer, 500000) into v_cod_cap
    from public.settings s where s.key in ('payments', 'checkout') and s.value ? 'cod_max_total_piastres'
     order by (s.key = 'payments') desc limit 1;

  -- lock the cart + the variants (deterministic order avoids deadlocks)
  for r in
    select ci.variant_id, ci.qty, ci.product_id,
           v.stock, v.is_active, v.deleted_at as v_deleted, v.price_piastres,
           v.sale_price_piastres, v.option_key, v.sku, v.image_path,
           p.name_ar, p.name_en, p.status as p_status, p.deleted_at as p_deleted,
           p.shipping_mode, p.is_fragile, p.leaf_category_id, p.brand_id,
           p.vendor_id, coalesce(v.sale_starts_at, p.sale_starts_at) as sale_starts_at, coalesce(v.sale_ends_at, p.sale_ends_at) as sale_ends_at, p.event_hidden
      from (select cti.variant_id, cti.qty, cti.product_id from public.cart_items cti
             where cti.user_id = v_uid and v_exchange is null
            union all
            select rpl.variant_id, rpl.qty, rpl.product_id from public.refund_replacements rpl
             where rpl.refund_request_id = v_exchange) ci
      join public.variants v on v.id = ci.variant_id
      join public.products p on p.id = ci.product_id
      order by ci.variant_id
        for update of v
  loop
    if r.p_deleted is not null or r.p_status <> 'approved'
       or r.v_deleted is not null or not r.is_active or r.price_piastres is null
       or not public.vendor_can_sell(r.vendor_id)
        or public.fn_packaging_order_cap_reached(r.vendor_id)
       or r.event_hidden
       or exists (select 1 from public.v_active_event_vendors aev
                  where aev.vendor_id = r.vendor_id and aev.status = 'refused') then
      v_unavailable := v_unavailable || case when v_unavailable = '' then '' else '، ' end || coalesce(nullif(r.name_ar, ''), r.name_en);
      continue;
    end if;
    if r.stock < r.qty then
      return jsonb_build_object('ok', false, 'reason', 'insufficient_stock',
        'variant_id', r.variant_id, 'stock', r.stock, 'name', r.name_ar);
    end if;

    -- unit price: variant sale (product-level window) then event discount —
    -- identical rules to v_storefront_products
    v_unit := r.price_piastres;
    if r.sale_price_piastres is not null
       and r.sale_starts_at is not null and r.sale_starts_at <= now()
       and (r.sale_ends_at is null or r.sale_ends_at > now()) then
      v_unit := least(r.price_piastres, r.sale_price_piastres);
    end if;
    select d.percent, d.max_discount_piastres into v_event_percent, v_event_cap
      from public.v_active_event_vendors aev
      join public.event_discounts d on d.event_id = aev.event_id
      where aev.vendor_id = r.vendor_id and aev.status = 'accepted'
        and ((d.scope = 'product' and d.ref_id = r.product_id)
          or (d.scope = 'category' and public.fn_category_within(r.leaf_category_id, d.ref_id)))
      order by (d.scope = 'product') desc, d.percent desc
      limit 1;
    if found and v_event_percent > 0 then
      -- max_discount_piastres caps the DISCOUNT, not the resulting price.
      -- (Previously this raised v_unit up to the cap, overcharging the customer
      -- whenever the discount exceeded it; least() also bounds the subtraction
      -- so int4 cannot overflow on ~21.5M+ EGP lines.)
      v_unit := v_unit - least(
        trunc(v_unit * v_event_percent / 100),
        coalesce(v_event_cap, v_unit)
      );
    end if;
    v_event_percent := 0; v_event_cap := null;

    v_rows := v_rows || jsonb_build_object(
      'variant_id', r.variant_id, 'product_id', r.product_id,
      'vendor_id', r.vendor_id, 'leaf_category_id', r.leaf_category_id,
      'brand_id', r.brand_id, 'name_ar', r.name_ar, 'name_en', r.name_en,
      'option_key', r.option_key, 'sku', r.sku,
      'image_path', coalesce(nullif(r.image_path, ''),
        (select pm.path from public.product_media pm
          where pm.product_id = r.product_id and pm.kind = 'image'
          order by pm.position limit 1)),
      'unit', v_unit, 'qty', r.qty, 'on_sale', v_unit < r.price_piastres,
      'shipping_mode', r.shipping_mode, 'is_fragile', r.is_fragile);
    v_subtotal := v_subtotal + v_unit * r.qty;
  end loop;

  if jsonb_array_length(v_rows) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'empty_cart');
  end if;
  if v_unavailable <> '' then
    return jsonb_build_object('ok', false, 'reason', 'items_unavailable', 'names', v_unavailable);
  end if;

  -- vendor groups + vendor-shipped detection
  for x in select distinct (e->>'vendor_id')::uuid as vid,
                  bool_or((e->>'shipping_mode') = 'vendor') as is_vendor_mode
           from jsonb_array_elements(v_rows) e group by 1
  loop
    v_vendor_ids := v_vendor_ids || x.vid;
    if x.is_vendor_mode then v_vendor_mode := true; end if;
  end loop;

  -- coupon (same engine as the cart — server-side recalculation; lines carry
  -- the vendor's live commission rate for commission_percent quoting)
  if v_coupon_code is not null then
    for r in select je as ln from jsonb_array_elements(v_rows) je loop
      select coalesce(
          public.fn_vendor_line_commission((r.ln->>'vendor_id')::uuid, (r.ln->>'leaf_category_id')::uuid) * 100,
          (vl.rewards->>'commission_percent')::numeric * 100,
          500
        ) into v_commission_bps
        from public.vendors v left join public.vendor_levels vl on vl.id = v.level_id
       where v.id = (r.ln->>'vendor_id')::uuid;
      v_lines := v_lines || jsonb_build_object(
        'product_id', r.ln->>'product_id', 'vendor_id', r.ln->>'vendor_id',
        'leaf_category_id', r.ln->>'leaf_category_id', 'brand_id', r.ln->>'brand_id',
        'unit_price_piastres', (r.ln->>'unit')::integer, 'qty', (r.ln->>'qty')::integer,
        'on_sale', (r.ln->>'on_sale')::boolean,
        'commission_bps', v_commission_bps);
    end loop;
    -- serialize concurrent redemptions: lock the coupon and its paired coupon
    -- (id order, so two checkouts cannot deadlock) before the usage counts run
    perform 1 from public.coupons c
     where upper(c.code) = upper(v_coupon_code)
        or upper(c.code) = upper((select pc.pairs_with from public.coupons pc
                                   where upper(pc.code) = upper(v_coupon_code)
                                     and coalesce(pc.pairs_with, '') <> ''))
     order by c.id for update;
    v_coupon := public.fn_apply_coupon(v_coupon_code, v_lines);
    if not coalesce((v_coupon->>'ok')::boolean, false) then
      return jsonb_build_object('ok', false, 'reason', 'coupon_' || coalesce(v_coupon->>'reason', 'invalid'));
    end if;
    select * into v_coupon_row from public.coupons c where upper(c.code) = upper(v_coupon_code);
    v_discount := (v_coupon->>'product_discount_piastres')::integer;
    v_cd_discount := (v_coupon->>'commission_discount_piastres')::integer;
    v_free_shipping := coalesce((v_coupon->>'free_shipping')::boolean,false);
    SELECT * INTO v_product_coupon FROM public.coupons WHERE id = (v_coupon->>'product_coupon_id')::uuid;

    -- per-line eligibility for proportional allocation (same rules as the engine)
    v_i := 0;
    for r in select je as ln from jsonb_array_elements(v_lines) je loop
      if public.c_scope_ok(v_product_coupon.id, r.ln)
         and not (coalesce(v_product_coupon.exclude_sale_items,false) and (r.ln->>'on_sale')::boolean) then
        v_eligible_subtotal := v_eligible_subtotal + (r.ln->>'unit_price_piastres')::integer * (r.ln->>'qty')::integer;
        v_last_eligible := v_i;
      end if;
      v_i := v_i + 1;
    end loop;
    if v_free_shipping then v_shipping := 0; end if;
  end if;

  -- allocate the PRODUCT coupon across eligible lines proportionally; the
  -- remainder lands on the last eligible line so the sum matches exactly
  v_running := 0;
  v_i := 0;
  if v_discount > 0 and v_eligible_subtotal > 0 then
    for v_it in select je as ln from jsonb_array_elements(v_rows) je loop
      v_row := v_it.ln;
      v_line_discount := 0;
      declare
        v_line_total integer := (v_row->>'unit')::integer * (v_row->>'qty')::integer;
        v_is_eligible boolean;
      begin
        select public.c_scope_ok(v_product_coupon.id, jsonb_build_object(
                 'vendor_id', v_row->>'vendor_id', 'leaf_category_id', v_row->>'leaf_category_id',
                 'brand_id', v_row->>'brand_id', 'product_id', v_row->>'product_id'))
             and not (coalesce(v_product_coupon.exclude_sale_items,false) and (v_row->>'on_sale')::boolean)
          into v_is_eligible;
        if v_is_eligible and v_eligible_subtotal > 0 then
          if v_i = v_last_eligible then
            v_line_discount := v_discount - v_running; -- remainder on the last eligible line
          else
            v_line_discount := trunc(v_discount::numeric * v_line_total / v_eligible_subtotal)::integer;
          end if;
        end if;
      end;
      v_rows := jsonb_set(v_rows, array[v_i::text, 'coupon_discount'], to_jsonb(v_line_discount));
      v_running := v_running + v_line_discount;
      v_i := v_i + 1;
    end loop;
  else
    for v_it in select je as ln from jsonb_array_elements(v_rows) je loop
      v_rows := jsonb_set(v_rows, array[v_i::text, 'coupon_discount'], to_jsonb(0));
      v_i := v_i + 1;
    end loop;
  end if;

  -- The shared preview engine applies commission scope, exclusions, companion and cap.
  if v_coupon_row.type = 'commission_percent' and v_cd_discount > 0 then
    FOR v_i IN 0..jsonb_array_length(v_rows)-1 LOOP
      v_rows := jsonb_set(v_rows,array[v_i::text,'cd_discount'],
        coalesce(v_coupon->'commission_discounts'->v_i,'0'::jsonb));
    END LOOP;
  else
    declare
      v_j integer := 0;
    begin
      for v_it in select je as ln from jsonb_array_elements(v_rows) je loop
        v_rows := jsonb_set(v_rows, array[v_j::text, 'cd_discount'], to_jsonb(0));
        v_j := v_j + 1;
      end loop;
    end;
  end if;

  v_total := v_subtotal - v_discount - v_cd_discount + v_shipping;

  -- customer wallet: the amount asked for is capped to the balance and the
  -- total; 'wallet' as the method means the wallet must cover everything
  if p_payload ? 'wallet_piastres' then
    v_wallet_request := greatest(coalesce(nullif(p_payload->>'wallet_piastres', '')::bigint, 0), 0);
  end if;
  if v_method = 'wallet' then
    v_wallet_request := greatest(v_total, 0);
  end if;
  if v_wallet_request > 0 and v_total > 0 then
    perform public.fn_wallet_expire_gifts_for(v_uid);
    select coalesce(refund_piastres, 0) + coalesce(gift_piastres, 0)
      into v_wallet_available
      from public.customer_wallets where user_id = v_uid;
    v_wallet_request := least(v_wallet_request, coalesce(v_wallet_available, 0), v_total::bigint);
  else
    v_wallet_request := 0;
  end if;
  v_wallet_paid := v_wallet_request::integer;
  v_wallet_full := v_wallet_paid > 0 and v_wallet_paid = v_total;
  if v_method = 'wallet' and not v_wallet_full then
    return jsonb_build_object('ok', false, 'reason', 'insufficient_balance',
      'available_piastres', coalesce(v_wallet_available, 0));
  end if;
  if v_wallet_full then
    v_method := 'wallet';
  end if;

  -- COD rules (US-05/US-06): cap + vendor-shipped — decided here, server-side
  if v_method = 'cod' then
    if v_vendor_mode then
      return jsonb_build_object('ok', false, 'reason', 'cod_vendor_ship');
    end if;
    if coalesce((select (s.value->>'cod_enabled')::boolean from public.settings s where s.key = 'payments'), true) = false then
      return jsonb_build_object('ok', false, 'reason', 'cod_disabled');
    end if;
    if v_total - v_wallet_paid > v_cod_cap then
      return jsonb_build_object('ok', false, 'reason', 'cod_cap', 'cap_piastres', v_cod_cap);
    end if;
    -- cash on delivery fee (admin Payments settings, 10 EGP by default), added on top
    select greatest(coalesce((s.value->>'cod_fee_piastres')::numeric, 1000), 0)::integer
      into v_cod_fee from public.settings s where s.key = 'payments';
    v_cod_fee := coalesce(v_cod_fee, 1000);
    v_total := v_total + v_cod_fee;
  end if;

  -- shipment number ETS-YY-### — one per order, assigned exactly once
  v_yy := (extract(year from now())::integer % 100)::smallint;
  insert into public.order_sequences (year, last_seq) values (v_yy, 0)
    on conflict (year) do nothing;
  update public.order_sequences set last_seq = last_seq + 1
    where year = v_yy returning last_seq into v_seq;
  v_number := 'ETS-' || lpad(v_yy::text, 2, '0') || '-' || lpad(v_seq::text, 3, '0');

  -- an unpaid card order waits in pending_payment even when it has vendor-shipped
  -- groups; fn_confirm_payment puts it on hold / notifies the vendor once paid
  v_order_status := case when v_method = 'cod' then 'processing'::text
                         when v_wallet_full and v_vendor_mode then 'on_hold'
                         when v_wallet_full then 'processing'
                         else 'pending_payment' end;

  insert into public.orders (number, attempt_key, user_id, email,
      phone_primary, phone_alternate, ship_name, governorate_id, area_id,
      address1, address2, postal_code, status, payment_method, payment_status,
      subtotal_piastres, discount_piastres, shipping_fee_piastres, cod_fee_piastres, total_piastres,
      wallet_paid_piastres,
      coupon_id, coupon_code,
      -- L-20 delivery pin (optional; Egypt-bounds CHECKs guard values;
      -- coordinates are ADMIN/CARRIER-only — vendor snapshots never select them)
      shipping_lat, shipping_lng, shipping_geo_accuracy_m)
  values (v_number, v_attempt, v_uid, v_profile.email,
      v_addr->>'phone_primary', v_phone_alternate, v_addr->>'full_name',
      (v_addr->>'governorate_id')::smallint, (v_addr->>'area_id')::bigint,
      v_addr->>'address1', nullif(trim(coalesce(v_addr->>'address2', '')), ''),
      nullif(trim(coalesce(v_addr->>'postal_code', '')), ''),
      -- pin (only when both coordinates are numeric and inside Egypt)
      v_order_status, v_method,
      case when v_wallet_full then 'paid' when v_method = 'cod' then 'cod_pending' else 'unpaid' end,
      v_subtotal, v_discount + v_cd_discount, v_shipping, v_cod_fee, v_total,
      v_wallet_paid,
      case when v_coupon_row.id is not null then v_coupon_row.id end,
      trim(coalesce(v_coupon_code, '')
        || case when v_coupon_row.type = 'commission_percent'
                and coalesce(v_coupon_row.pairs_with, '') <> '' then '+' || v_coupon_row.pairs_with else '' end),
      -- L-20 delivery pin (optional; Egypt-bounds CHECKs guard the values;
      -- coordinates are ADMIN/CARRIER-only — vendor snapshots never select them)
      case when jsonb_typeof(v_addr->'lat') = 'number'
           and jsonb_typeof(v_addr->'lng') = 'number'
           and (v_addr->>'lat')::double precision between 21.0 and 31.8
           and (v_addr->>'lng')::double precision between 24.0 and 37.0
          then (v_addr->>'lat')::double precision end,
      case when jsonb_typeof(v_addr->'lat') = 'number'
           and jsonb_typeof(v_addr->'lng') = 'number'
           and (v_addr->>'lat')::double precision between 21.0 and 31.8
           and (v_addr->>'lng')::double precision between 24.0 and 37.0
          then (v_addr->>'lng')::double precision end,
      case when jsonb_typeof(v_addr->'geo_accuracy') = 'number'
           and (v_addr->>'geo_accuracy')::int between 1 and 5000
          then (v_addr->>'geo_accuracy')::int end)
  returning id into v_order_id;

  -- one group per vendor; commission from the vendor's level rewards (bps)
  foreach v_vid in array v_vendor_ids loop
    v_group_subtotal := 0; v_group_discount := 0; v_group_commission := 0;
    select coalesce((vl.rewards->>'commission_percent')::numeric, 5) into v_rate
      from public.vendors v left join public.vendor_levels vl on vl.id = v.level_id
      where v.id = v_vid;
    v_commission_bps := round(coalesce(v_rate, 5) * 100)::integer;

    insert into public.order_vendor_groups (order_id, vendor_id, status,
        shipping_mode, vendor_ship_status)
    values (v_order_id, v_vid,
        case when v_method = 'cod' then 'preparing' else 'pending' end,
        case when exists (
          select 1 from jsonb_array_elements(v_rows) e
          where (e->>'vendor_id')::uuid = v_vid and (e->>'shipping_mode') = 'vendor'
        ) then 'vendor' else 'platform' end,
        case when exists (
          select 1 from jsonb_array_elements(v_rows) e
          where (e->>'vendor_id')::uuid = v_vid and (e->>'shipping_mode') = 'vendor'
        ) then 'pending_admin' else 'not_required' end)
    returning id into v_group_id;

    for v_it in select je as ln from jsonb_array_elements(v_rows) je where (je->>'vendor_id')::uuid = v_vid loop
      v_row := v_it.ln;
      declare
        v_line_total integer := (v_row->>'unit')::integer * (v_row->>'qty')::integer;
        v_line_discount integer := coalesce((v_row->>'coupon_discount')::integer, 0);
        v_line_cd integer := coalesce((v_row->>'cd_discount')::integer, 0);
        -- commission on the price after the PRODUCT discount; the
        -- commission-funded coupon eats FROM that commission (vendor keeps
        -- the full net line — VO-22)
        -- H-08: the LEAF's effective percent (its own row, else the nearest
        -- ancestor override) beats the vendor level default for THIS line
        v_line_bps integer := coalesce(
          (select round(public.fn_vendor_line_commission((v_row->>'vendor_id')::uuid, (v_row->>'leaf_category_id')::uuid) * 100)::integer),
          v_commission_bps,
          500
        );
        v_commission integer := greatest(
          trunc((v_line_total - v_line_discount)::bigint * v_line_bps / 10000)::integer
            - v_line_cd, 0);
      begin
        insert into public.order_items (order_id, group_id, vendor_id, variant_id,
            product_id, leaf_category_id, product_name_ar, product_name_en,
            option_key, sku, image_path, unit_price_piastres, qty,
            line_total_piastres, coupon_discount_piastres, commission_piastres,
            commission_rate_bps, is_fragile)
        values (v_order_id, v_group_id, v_vid, (v_row->>'variant_id')::uuid,
            (v_row->>'product_id')::uuid, (v_row->>'leaf_category_id')::uuid,
            coalesce(v_row->>'name_ar', ''), coalesce(v_row->>'name_en', ''),
            coalesce(v_row->>'option_key', ''), v_row->>'sku', v_row->>'image_path',
            (v_row->>'unit')::integer, (v_row->>'qty')::integer,
            v_line_total, v_line_discount + v_line_cd, v_commission, v_line_bps,
            coalesce((v_row->>'is_fragile')::boolean, false));

        v_group_subtotal := v_group_subtotal + v_line_total;
        v_group_discount := v_group_discount + v_line_discount + v_line_cd;
        v_group_commission := v_group_commission + v_commission;

        -- stock decrement (variant rows are locked above)
        update public.variants set stock = stock - (v_row->>'qty')::integer
          where id = (v_row->>'variant_id')::uuid;
      end;
    end loop;

    update public.order_vendor_groups
      set items_subtotal_piastres = v_group_subtotal,
          discount_piastres = v_group_discount,
          commission_piastres = v_group_commission
      where id = v_group_id;
  end loop;

  -- coupon redemption (counts toward max_uses inside the transaction)
  if v_coupon_row.id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, order_id)
    values (v_coupon_row.id, v_uid, v_order_id);
  end if;
  -- the paired product coupon is consumed too (its caps were checked above)
  if v_product_coupon.id is not null and v_product_coupon.id is distinct from v_coupon_row.id then
    insert into public.coupon_redemptions (coupon_id, user_id, order_id)
    values (v_product_coupon.id, v_uid, v_order_id);
  end if;

  -- purchased lines leave the cart (an exchange never used it)
  if v_exchange is null then
    delete from public.cart_items where user_id = v_uid;
  end if;

  -- the wallet part is taken inside this transaction (gift lots first)
  if v_wallet_paid > 0 then
    v_wallet_res := public.fn_wallet_spend(v_uid, v_wallet_paid, v_order_id,
      'order:' || v_order_id::text);
    if not coalesce((v_wallet_res->>'ok')::boolean, false) then
      raise exception 'wallet_spend_failed:%', coalesce(v_wallet_res->>'reason', 'unknown');
    end if;
  end if;

  insert into public.order_status_history (order_id, status, note, actor)
  values (v_order_id, v_order_status,
          case when v_wallet_full then 'payment_confirmed_wallet' else 'order_created' end, v_uid);

  return jsonb_build_object('ok', true, 'order_id', v_order_id, 'number', v_number,
    'payment_method', v_method, 'status', v_order_status, 'wallet_paid_piastres', v_wallet_paid,
    'cod_fee_piastres', v_cod_fee);
exception
  when others then
    -- transaction rolls back automatically; surface the real cause
    return jsonb_build_object('ok', false, 'reason', 'server_error',
      'detail', sqlerrm);
end $function$
;

-- L55 F-52c2c9f1bb: cap new cart lines
CREATE OR REPLACE FUNCTION public.fn_cart_add(p_variant_id uuid, p_qty integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_stock integer; v_product uuid; v_prev integer; v_final integer; v_lines integer;
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_qty is null or p_qty < 1 or p_qty > 99 then
    raise exception 'bad_quantity' using errcode = '22023';
  end if;
  select ov_product_id, ov_stock into v_product, v_stock
    from public.fn_cart_resolve(p_variant_id);
  if v_product is null then
    raise exception 'variant_unavailable' using errcode = 'P0002';
  end if;
  if v_stock < 1 then
    raise exception 'out_of_stock' using errcode = 'P0002';
  end if;
  select coalesce((select qty from public.cart_items
    where user_id = auth.uid() and variant_id = p_variant_id), 0) into v_prev;
  select count(*) into v_lines from public.cart_items where user_id = auth.uid();
  if v_prev = 0 and v_lines >= 60 then
    raise exception 'cart_too_many_lines' using errcode = '22023';
  end if;
  insert into public.cart_items (user_id, variant_id, product_id, qty)
  values (auth.uid(), p_variant_id, v_product, least(v_prev + p_qty, v_stock))
  on conflict (user_id, variant_id) do update
    set qty = least(v_prev + excluded.qty, v_stock);
  select qty into v_final from public.cart_items
    where user_id = auth.uid() and variant_id = p_variant_id;
  return jsonb_build_object(
    'variant_id', p_variant_id, 'qty', v_final, 'stock', v_stock,
    'capped', v_final < v_prev + p_qty
  );
end $function$
;

-- L55 F-52c2c9f1bb: cap new cart lines on guest-cart merge too
CREATE OR REPLACE FUNCTION public.fn_cart_merge(p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_line jsonb; v_variant uuid; v_qty integer; v_stock integer; v_product uuid;
        v_notices jsonb := '[]'::jsonb; v_local integer; v_existing integer;
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_variant := (v_line->>'variant_id')::uuid;
    v_qty := coalesce((v_line->>'qty')::integer, 0);
    if v_variant is null or v_qty < 1 or v_qty > 99 then continue; end if;
    begin
      select ov_product_id, ov_stock into v_product, v_stock
        from public.fn_cart_resolve(v_variant);
    exception when others then
      v_product := null;
    end;
    if v_product is null or v_stock < 1 then
      v_notices := v_notices || jsonb_build_object('variant_id', v_variant, 'key', 'unavailable');
      continue;
    end if;
    select coalesce((select qty from public.cart_items
      where user_id = auth.uid() and variant_id = v_variant), 0) into v_existing;
    v_local := least(v_qty, v_stock);
    if v_existing > 0 then
      update public.cart_items
        set qty = least(greatest(v_existing, v_local), v_stock)
        where user_id = auth.uid() and variant_id = v_variant;
    else
      if (select count(*) from public.cart_items where user_id = auth.uid()) >= 60 then
        v_notices := v_notices || jsonb_build_object('variant_id', v_variant, 'key', 'limit');
        continue;
      end if;
      insert into public.cart_items (user_id, variant_id, product_id, qty)
      values (auth.uid(), v_variant, v_product, v_local);
    end if;
    if greatest(v_existing, v_qty) > v_stock then
      v_notices := v_notices || jsonb_build_object('variant_id', v_variant, 'key', 'capped');
    end if;
  end loop;
  return jsonb_build_object('lines', public.fn_cart_get(), 'notices', v_notices);
end $function$
;

-- L84 X-24a4e5b15b: release coupon redemption on failed payment, restore on paid retry
CREATE OR REPLACE FUNCTION public.fn_confirm_payment(p_number text, p_provider_ref text, p_status text, p_amount_piastres integer, p_raw jsonb, p_mode text DEFAULT 'live'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order orders%rowtype;
  v_paid boolean;
  v_new_status text;
  v_ref text := coalesce(nullif(trim(p_provider_ref), ''), 'missing');
  v_due integer;
  v_late integer;
  v_grp record;
  v_pair_id uuid;
  v_pairs_with text;
begin
  select * into v_order from public.orders where number = p_number for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'order_not_found');
  end if;
  if coalesce(p_mode, 'live') <> v_order.payment_mode then
    return jsonb_build_object('ok', false, 'reason', 'mode_mismatch');
  end if;

  -- idempotency on provider_ref (US-08: identical ref processed once)
  select exists (
    select 1 from public.payments
    where provider = 'kashier' and provider_ref = v_ref and status = 'succeeded'
  ) into v_paid;
  if v_paid then
    return jsonb_build_object('ok', true, 'idempotent', true);
  end if;
  -- a later failure for an order that is already paid changes nothing
  if p_status = 'failed' and v_order.payment_status = 'paid' then
    return jsonb_build_object('ok', true, 'idempotent', true);
  end if;

  -- a success that lands after the order was cancelled or already paid
  -- (an older session, or the wallet paid it): the money is recorded and an
  -- approved refund is opened for the admin to settle
  if p_status = 'succeeded' and (v_order.status = 'cancelled'
       or v_order.payment_status in ('paid', 'cod_collected', 'partially_refunded', 'refunded')) then
    v_late := coalesce(p_amount_piastres, greatest(v_order.total_piastres - coalesce(v_order.wallet_paid_piastres, 0), 0));
    insert into public.payments (order_id, provider, provider_ref, amount_piastres,
        status, raw_payload, processed_at, mode)
    values (v_order.id, 'kashier', v_ref, v_late, 'succeeded',
        jsonb_build_object('late_capture', true, 'webhook', coalesce(p_raw, '{}'::jsonb)), now(), v_order.payment_mode);
    if v_order.status = 'cancelled' and v_order.payment_status in ('unpaid', 'cod_pending') then
      update public.orders set payment_status = 'paid', updated_at = now() where id = v_order.id;
    end if;
    if v_late > 0 then
      insert into public.refund_requests (order_id, user_id, kind, description, evidence,
          status, source, logistics_status, refund_total_piastres, decided_at, decision_note)
      values (v_order.id, v_order.user_id, 'return',
          left('دفعة بالكارت وصلت بعد ' || case when v_order.status = 'cancelled' then 'إلغاء' else 'سداد' end
               || ' الطلب ' || v_order.number, 2000),
          '[]'::jsonb, 'approved', 'cancel', 'not_required', v_late, now(), 'late card payment');
    end if;
    insert into public.order_status_history (order_id, status, note)
    values (v_order.id, v_order.status, 'late_card_payment');
    return jsonb_build_object('ok', true, 'idempotent', false, 'late_capture', true);
  end if;

  -- the card pays only what the wallet did not cover
  v_due := v_order.total_piastres - coalesce(v_order.wallet_paid_piastres, 0);
  if p_amount_piastres is not null and p_amount_piastres <> v_due then
    insert into public.payments (order_id, provider, provider_ref, amount_piastres,
        status, raw_payload, processed_at, mode)
    values (v_order.id, 'kashier', v_ref, p_amount_piastres, 'failed',
        jsonb_build_object('reason', 'amount_mismatch', 'expected', v_due,
                           'webhook', coalesce(p_raw, '{}'::jsonb)), now(), v_order.payment_mode);
    return jsonb_build_object('ok', false, 'reason', 'amount_mismatch');
  end if;

  if p_status not in ('succeeded', 'failed') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;

  insert into public.payments (order_id, provider, provider_ref, amount_piastres,
      status, raw_payload, processed_at, mode)
  values (v_order.id, 'kashier', v_ref, v_due, p_status,
      coalesce(p_raw, '{}'::jsonb), now(), v_order.payment_mode);

  if p_status = 'succeeded' then
    v_new_status := case when v_order.status = 'pending_payment'
      and exists (select 1 from public.order_vendor_groups g
                  where g.order_id = v_order.id and g.vendor_ship_status = 'pending_admin')
      then 'on_hold'::text
      when v_order.status = 'pending_payment' then 'processing'
      else v_order.status end;
    update public.orders
      set payment_status = 'paid', status = v_new_status, updated_at = now(),
          -- the customer switched to cash on delivery but the card went through
          payment_method = case when payment_method = 'cod' then 'kashier' else payment_method end
      where id = v_order.id;
    -- L84 X-24a4e5b15b: a failed payment released its coupon rows; a paid retry re-records them
    if v_order.coupon_id is not null then
      select nullif(trim(c.pairs_with), '') into v_pairs_with
        from public.coupons c
       where c.id = v_order.coupon_id and c.type = 'commission_percent';
      -- serialize with new checkouts that lock the same coupon rows before counting
      perform 1 from public.coupons c
       where c.id = v_order.coupon_id
          or (v_pairs_with is not null and upper(c.code) = upper(v_pairs_with))
       order by c.id for update;
      if not exists (select 1 from public.coupon_redemptions r
                     where r.order_id = v_order.id and r.coupon_id = v_order.coupon_id) then
        insert into public.coupon_redemptions (coupon_id, user_id, order_id)
        values (v_order.coupon_id, v_order.user_id, v_order.id);
      end if;
      if v_pairs_with is not null then
        select c.id into v_pair_id from public.coupons c
         where upper(c.code) = upper(v_pairs_with) limit 1;
        if v_pair_id is not null and not exists (
          select 1 from public.coupon_redemptions r
           where r.order_id = v_order.id and r.coupon_id = v_pair_id) then
          insert into public.coupon_redemptions (coupon_id, user_id, order_id)
          values (v_pair_id, v_order.user_id, v_order.id);
        end if;
      end if;
    end if;
    -- vendor-shipped groups waiting for admin review are held and the vendor is told now
    if v_order.status = 'pending_payment' then
      update public.order_vendor_groups set status = 'on_hold'
       where order_id = v_order.id and vendor_ship_status = 'pending_admin'
         and status not in ('on_hold', 'delivered', 'cancelled');
      if v_new_status = 'on_hold' then
        for v_grp in select id from public.order_vendor_groups where order_id = v_order.id loop
          perform public.fn_notify_vendor_new_order(v_grp.id);
        end loop;
      end if;
    end if;
    insert into public.order_status_history (order_id, status, note)
    values (v_order.id, v_new_status, case when v_order.payment_mode = 'test' then 'payment_confirmed_test' else 'payment_confirmed' end);
    perform public.fn_notify(v_order.user_id, 'payment_success', jsonb_build_object(
      'ar', jsonb_build_object('title', 'تم تأكيد الدفع', 'body', 'تم استلام دفعة الطلب ' || v_order.number),
      'en', jsonb_build_object('title', 'Payment confirmed', 'body', 'Payment received for order ' || v_order.number),
      'link', '/account/orders/' || v_order.number));
  else
    -- L84 X-24a4e5b15b: a failed card payment releases the reserved coupon uses
    if v_order.payment_status = 'unpaid' then
      delete from public.coupon_redemptions where order_id = v_order.id;
    end if;
    insert into public.order_status_history (order_id, status, note)
    values (v_order.id, v_order.status, 'payment_failed');
    perform public.fn_notify(v_order.user_id, 'payment_failed', jsonb_build_object(
      'ar', jsonb_build_object('title', 'فشل الدفع', 'body', 'فشل دفع الطلب ' || v_order.number || ' — يمكنك إعادة المحاولة'),
      'en', jsonb_build_object('title', 'Payment failed', 'body', 'Payment failed for order ' || v_order.number || ' — you can retry'),
      'link', '/account/orders/' || v_order.number));
  end if;

  return jsonb_build_object('ok', true, 'idempotent', false);
end $function$
;

-- L84 X-24a4e5b15b: release coupon redemption on admin cancellation
CREATE OR REPLACE FUNCTION public.fn_cancel_order_admin(p_order_id uuid, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_old text; r record; v_order public.orders%rowtype; v_card_paid integer;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('orders.approve') then
    raise exception 'forbidden_admin_only' using errcode = '42501';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  v_old := v_order.status;
  if v_old in ('completed','cancelled') then raise exception 'not_cancellable'; end if;
  -- part of it already reached the customer: that part goes through returns
  if exists (select 1 from public.order_vendor_groups g
              where g.order_id = p_order_id and g.status = 'delivered') then
    raise exception 'has_delivered_parts';
  end if;
  if exists (select 1 from public.refund_requests rr
              where rr.order_id = p_order_id and rr.status = 'pending_admin') then
    raise exception 'has_open_returns';
  end if;
  update public.orders set status = 'cancelled', cancel_reason = p_reason,
    cancelled_at = now(), updated_at = now() where id = p_order_id;
  -- L84 X-24a4e5b15b: a cancelled order stops consuming coupon uses
  delete from public.coupon_redemptions where order_id = p_order_id;
  insert into public.order_status_history (order_id, status, actor, note)
  values (p_order_id, 'cancelled', auth.uid(), p_reason);
  for r in
    select oi.variant_id, oi.qty from public.order_items oi join public.order_vendor_groups g on g.id=oi.group_id where oi.order_id = p_order_id and g.status not in ('cancelled','delivered') order by oi.variant_id
  loop
    update public.variants set stock = stock + r.qty where id = r.variant_id;
  end loop;
  update public.order_vendor_groups set status = 'cancelled', cancel_reason = p_reason,
    cancelled_at = now() where order_id = p_order_id and status not in ('delivered');
  -- customer wallet: the wallet part goes straight back; a card part that
  -- was already paid opens an approved refund the admin settles (wallet or card)
  if coalesce(v_order.wallet_paid_piastres, 0) > 0 then
    perform public.fn_wallet_restore(p_order_id, 'order_cancelled_admin');
  end if;
  v_card_paid := case when v_order.payment_status = 'paid'
                      then greatest(v_order.total_piastres - coalesce(v_order.wallet_paid_piastres, 0), 0)
                      else 0 end;
  -- money already promised or paid back on this order is not refunded again
  v_card_paid := greatest(v_card_paid - coalesce((select sum(rr.refund_total_piastres)
      from public.refund_requests rr
     where rr.order_id = p_order_id and rr.status in ('approved', 'refunded')), 0), 0);
  if v_card_paid > 0
     and not exists (select 1 from public.refund_requests rr
                      where rr.order_id = p_order_id and rr.source = 'cancel') then
    insert into public.refund_requests (order_id, user_id, kind, description, evidence,
        status, source, logistics_status, refund_total_piastres,
        decided_at, decision_note, created_by)
    values (p_order_id, v_order.user_id, 'return',
        left('إلغاء الطلب ' || v_order.number || ' — ' || coalesce(trim(p_reason), ''), 2000),
        '[]'::jsonb, 'approved', 'cancel', 'not_required', v_card_paid,
        now(), 'card part of a cancelled order', auth.uid());
  end if;
end $function$
;

commit;
