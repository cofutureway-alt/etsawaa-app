begin;

-- C-02: snapshot order/coupon bodies, UUID scope calls and one shared commission allocation.
CREATE OR REPLACE FUNCTION public.fn_coupon_product_alloc(p_coupon uuid, p_lines jsonb, p_discount integer) RETURNS integer[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.coupons%rowtype; ln jsonb; eligible integer := 0; last_idx integer := -1; i integer := 0; used integer := 0; amount integer; result integer[] := '{}';
BEGIN
 SELECT * INTO c FROM public.coupons WHERE id = p_coupon;
 FOR ln IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
  IF public.c_scope_ok(c.id,ln) AND NOT (c.exclude_sale_items AND coalesce((ln->>'on_sale')::boolean,false)) THEN
   eligible := eligible + (ln->>'unit_price_piastres')::integer * (ln->>'qty')::integer; last_idx := i;
  END IF; i := i+1;
 END LOOP;
 i := 0;
 FOR ln IN SELECT * FROM jsonb_array_elements(p_lines) LOOP
  amount := 0;
  IF eligible > 0 AND public.c_scope_ok(c.id,ln) AND NOT (c.exclude_sale_items AND coalesce((ln->>'on_sale')::boolean,false)) THEN
   amount := CASE WHEN i=last_idx THEN p_discount-used ELSE trunc(p_discount::numeric*(ln->>'unit_price_piastres')::integer*(ln->>'qty')::integer/eligible)::integer END;
  END IF;
  result := array_append(result,amount); used := used+amount; i := i+1;
 END LOOP;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.fn_coupon_product_alloc(uuid,jsonb,integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_coupon_product_alloc(uuid,jsonb,integer) TO service_role;

CREATE OR REPLACE FUNCTION public.fn_apply_coupon(p_code text, p_lines jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare c record; v_subtotal integer := 0; v_eligible integer := 0;
        v_eligible_subtotal integer := 0; v_line jsonb; v_on_sale boolean;
        v_discount integer := 0; v_uses_total integer := 0; v_uses_user integer := 0;
        v_has_include boolean; v_scope_ok boolean;
        v_line_commission integer; v_line_disc integer;
        v_product_discount integer := 0; v_pair public.coupons%rowtype; v_pair_res jsonb;
        v_alloc integer[] := '{}'; v_cd_alloc integer[] := '{}'; v_index integer := 0;
begin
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
end $$;

CREATE OR REPLACE FUNCTION public.fn_create_order(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_uid uuid := auth.uid();
  v_addr jsonb := p_payload->'address';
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

  -- address validation (AGENT §29: email read-only, alternate required ≠ primary)
  if coalesce(trim(v_addr->>'full_name'), '') = ''
     or coalesce(trim(v_addr->>'address1'), '') = ''
     or coalesce(trim(v_addr->>'phone_primary'), '') = ''
     or coalesce(trim(v_addr->>'phone_alternate'), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'address_incomplete');
  end if;
  if (v_addr->>'phone_primary') = (v_addr->>'phone_alternate') then
    return jsonb_build_object('ok', false, 'reason', 'phones_equal');
  end if;
  if (v_addr->>'phone_primary') !~ '^\+201(0|1|2|5)[0-9]{8}$'
     or (v_addr->>'phone_alternate') !~ '^\+201(0|1|2|5)[0-9]{8}$' then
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
  end if;

  -- shipment number ETS-YY-### — one per order, assigned exactly once
  v_yy := (extract(year from now())::integer % 100)::smallint;
  insert into public.order_sequences (year, last_seq) values (v_yy, 0)
    on conflict (year) do nothing;
  update public.order_sequences set last_seq = last_seq + 1
    where year = v_yy returning last_seq into v_seq;
  v_number := 'ETS-' || lpad(v_yy::text, 2, '0') || '-' || lpad(v_seq::text, 3, '0');

  v_order_status := case when v_method = 'cod' then 'processing'::text
                         when v_vendor_mode then 'on_hold'
                         when v_wallet_full then 'processing'
                         else 'pending_payment' end;

  insert into public.orders (number, attempt_key, user_id, email,
      phone_primary, phone_alternate, ship_name, governorate_id, area_id,
      address1, address2, postal_code, status, payment_method, payment_status,
      subtotal_piastres, discount_piastres, shipping_fee_piastres, total_piastres,
      wallet_paid_piastres,
      coupon_id, coupon_code,
      -- L-20 delivery pin (optional; Egypt-bounds CHECKs guard values;
      -- coordinates are ADMIN/CARRIER-only — vendor snapshots never select them)
      shipping_lat, shipping_lng, shipping_geo_accuracy_m)
  values (v_number, v_attempt, v_uid, v_profile.email,
      v_addr->>'phone_primary', v_addr->>'phone_alternate', v_addr->>'full_name',
      (v_addr->>'governorate_id')::smallint, (v_addr->>'area_id')::bigint,
      v_addr->>'address1', nullif(trim(coalesce(v_addr->>'address2', '')), ''),
      nullif(trim(coalesce(v_addr->>'postal_code', '')), ''),
      -- pin (only when both coordinates are numeric and inside Egypt)
      v_order_status, v_method,
      case when v_wallet_full then 'paid' when v_method = 'cod' then 'cod_pending' else 'unpaid' end,
      v_subtotal, v_discount + v_cd_discount, v_shipping, v_total,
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
    'payment_method', v_method, 'status', v_order_status, 'wallet_paid_piastres', v_wallet_paid);
exception
  when others then
    -- transaction rolls back automatically; surface the real cause
    return jsonb_build_object('ok', false, 'reason', 'server_error',
      'detail', sqlerrm);
end $_$;

commit;
