begin;

-- F-6d72b8fe1d (#9), F-200a4e4d24 (#79): a vendor may mark delivered only for its own approved vendor-shipped group
CREATE OR REPLACE FUNCTION public.fn_update_group_status(p_group_id uuid, p_status text, p_note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_group order_vendor_groups%rowtype;
  v_order orders%rowtype;
  r record;
  v_vendor_is_actor boolean := false;
  v_all_delivered boolean;
  v_all_cancelled boolean;
  v_pickup jsonb;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  perform 1 from public.orders where id=(select order_id from public.order_vendor_groups where id=p_group_id) for update;
  select * into v_group from public.order_vendor_groups where id = p_group_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select * into v_order from public.orders where id = v_group.order_id;
  v_vendor_is_actor := public.own_vendor_id() is not null and coalesce(public.own_vendor_id() = v_group.vendor_id, false);
  if not (public.has_permission('orders.edit') or coalesce(v_vendor_is_actor, false)) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_status not in ('preparing','handed_to_carrier','out_for_delivery','delivered','cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  if v_vendor_is_actor and not public.has_permission('orders.edit') then
    -- the vendor walks the allowed fulfillment ladder only (phase 06)
    if v_group.shipping_mode = 'vendor' and v_group.vendor_ship_status in ('pending_admin','not_required','rejected')
       and p_status in ('handed_to_carrier','out_for_delivery','delivered') then
      return jsonb_build_object('ok', false, 'reason',
        case when v_group.vendor_ship_status = 'pending_admin' then 'awaiting_admin_approval' else 'vendor_ship_not_approved' end);
    end if;
    if p_status = 'cancelled' then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
    -- delivery is confirmed by the platform; a vendor may only finish a group
    -- it ships itself with admin-approved vendor shipping
    if p_status = 'delivered'
       and not (v_group.shipping_mode = 'vendor' and v_group.vendor_ship_status = 'approved') then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
    if not (
      (v_group.status = 'pending' and p_status = 'preparing')
      or (v_group.status = 'preparing' and p_status = 'handed_to_carrier')
      or (v_group.status = 'handed_to_carrier' and p_status = 'out_for_delivery')
      or (v_group.status = 'out_for_delivery' and p_status = 'delivered')
    ) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_transition',
        'from', v_group.status, 'to', p_status);
    end if;
  end if;
  if v_group.status in ('delivered', 'cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'group_closed');
  end if;
  if p_status <> 'cancelled' and v_order.status = 'pending_payment' then
    return jsonb_build_object('ok', false, 'reason', 'payment_pending');
  end if;
  if p_status = 'cancelled' and not public.has_permission('orders.edit') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_status = 'cancelled' and coalesce(trim(p_note), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;

  update public.order_vendor_groups set
    status = p_status,
    shipped_at = case when p_status = 'handed_to_carrier' then now() else shipped_at end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
    cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end,
    cancel_reason = case when p_status = 'cancelled' then left(trim(coalesce(p_note, '')), 500) else cancel_reason end
    where id = p_group_id;

  insert into public.order_status_history (order_id, group_id, status, note, actor)
  values (v_order.id, p_group_id, p_status, left(coalesce(p_note, ''), 500), v_uid);

  -- pickup fee exactly once at ship time (any actor; idempotent)
  if p_status = 'handed_to_carrier' then
    v_pickup := public.fn_post_pickup_fee(p_group_id);
    if not coalesce((v_pickup->>'ok')::boolean, false) then
      return jsonb_build_object('ok', false, 'reason', 'pickup_failed', 'detail', v_pickup->>'reason');
    end if;
  end if;

  -- earnings (pending) post when the group is delivered
  if p_status = 'delivered' then
    perform public.fn_post_earnings(p_group_id);
  end if;

  if p_status = 'cancelled' then
    -- group cancellation restores its stock (US-09: other groups continue)
    for r in select variant_id, qty from public.order_items where group_id = p_group_id loop
      update public.variants set stock = stock + r.qty where id = r.variant_id;
    end loop;
  end if;

  select bool_and(g.status = 'delivered'), bool_and(g.status = 'cancelled')
    into v_all_delivered, v_all_cancelled
    from public.order_vendor_groups g where g.order_id = v_order.id;

  if v_all_delivered then
    update public.orders set status = 'completed', delivered_at = coalesce(delivered_at, now()), updated_at = now()
      where id = v_order.id and status <> 'completed';
    update public.orders set delivered_at = now() where id = v_order.id and delivered_at is null;
    -- customer notification (bilingual payload, F-17 shape)
    perform public.fn_notify(v_order.user_id, 'order_completed', jsonb_build_object(
      'ar', jsonb_build_object('title', 'تم تسليم طلبك', 'body', 'طلب ' || v_order.number || ' اكتمل — نشكرك!'),
      'en', jsonb_build_object('title', 'Order delivered', 'body', 'Order ' || v_order.number || ' is complete — thank you!'),
      'link', '/ar/account/orders/' || v_order.number));
  elsif v_all_cancelled then
    update public.orders set status = 'cancelled', cancelled_at = now(), updated_at = now()
      where id = v_order.id;
  end if;

  if p_status = 'delivered' then
    perform public.fn_notify(v_order.user_id, 'order_delivered', jsonb_build_object(
      'ar', jsonb_build_object('title', 'تم التسليم', 'body', 'تم تسليم جزء من طلب ' || v_order.number),
      'en', jsonb_build_object('title', 'Delivered', 'body', 'Part of your order ' || v_order.number || ' was delivered'),
      'link', '/ar/account/orders/' || v_order.number));
  end if;

  return jsonb_build_object('ok', true);
end $function$
;

-- F-08cdc38e21 (#15), F-8af285a6c5 (#78): direct cancel is refused; cancel through fn_cancel_order_admin
CREATE OR REPLACE FUNCTION public.fn_admin_set_order_status(p_order_id uuid, p_status text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_old text; v_user uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('orders.edit') then
    raise exception 'forbidden_admin_only' using errcode = '42501';
  end if;
  -- cancellation has its own approval, stock and refund handling
  if p_status = 'cancelled' then
    raise exception 'use_fn_cancel_order_admin_to_cancel' using errcode = '22023';
  end if;
  select status, user_id into v_old, v_user from public.orders where id = p_order_id;
  if not found then raise exception 'order_not_found'; end if;
  if v_old <> p_status then
    update public.orders set status = p_status, updated_at = now() where id = p_order_id;
    insert into public.order_status_history (order_id, status, actor, note)
    values (p_order_id, p_status, auth.uid(), p_reason);
  end if;
end $function$
;

-- F-c95e22e023 (#63), F-15848b93cc (#76): coupon rows locked before the usage checks
-- F-2adf67d445 (#64), F-0219e792c0 (#91), X-51ff209186 (#92), X-ce725d0a09 (#93): paired coupon redemption recorded
-- X-6d579d32e9 (#94), F-b2a3d6eaff (#120): unpaid card orders stay pending_payment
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

-- X-6d579d32e9 (#94), F-b2a3d6eaff (#120): no approval/rejection of an unpaid order
CREATE OR REPLACE FUNCTION public.fn_approve_vendor_shipping(p_group_id uuid, p_decision text, p_shipping_piastres integer DEFAULT 0, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_group order_vendor_groups%rowtype;
  v_number text;
  v_other_pending boolean;
  v_res jsonb;
  v_paystatus text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('shipping.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_decision not in ('approve','reject') then
    return jsonb_build_object('ok', false, 'reason', 'bad_decision');
  end if;
  perform 1 from public.orders where id=(select order_id from public.order_vendor_groups where id=p_group_id) for update;
  select * into v_group from public.order_vendor_groups where id = p_group_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_group.vendor_ship_status <> 'pending_admin' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;
  select number, payment_status into v_number, v_paystatus from public.orders where id = v_group.order_id;
  -- nothing is approved or released to shipping before the order is paid
  if v_paystatus = 'unpaid' then
    return jsonb_build_object('ok', false, 'reason', 'payment_pending');
  end if;

  if p_decision = 'approve' then
    if coalesce(p_shipping_piastres, 0) < 0 then
      return jsonb_build_object('ok', false, 'reason', 'bad_amount');
    end if;
    -- shipping revenue credited ONLY on approval (AGENT §7); idempotent by ref
    if p_shipping_piastres > 0 then
      v_res := public.fn_post_transaction(
        p_vendor_id => v_group.vendor_id, p_type => 'shipping_revenue',
        p_amount => p_shipping_piastres, p_reference => v_number || ':shipping',
        p_reason => 'shipping revenue — approved vendor shipping', p_order_id => v_group.order_id,
        p_group_id => p_group_id);
      if not coalesce((v_res->>'ok')::boolean, false) then
        return jsonb_build_object('ok', false, 'reason', 'post_failed');
      end if;
    end if;
    update public.order_vendor_groups
       set vendor_ship_status = 'approved', status = 'preparing'
     where id = p_group_id;
  else
    -- rejection requires a reason and posts NOTHING
    if length(trim(coalesce(p_note, ''))) = 0 then
      return jsonb_build_object('ok', false, 'reason', 'reason_required');
    end if;
    update public.order_vendor_groups
       set vendor_ship_status = 'rejected', status = 'preparing'
     where id = p_group_id;
  end if;

  insert into public.order_status_history (order_id, group_id, status, note, actor)
  values (v_group.order_id, p_group_id,
          'preparing',
          case p_decision when 'approve' then 'vendor_shipping_approved'
                          else 'vendor_shipping_rejected: ' || left(p_note, 400) end,
          auth.uid());

  -- the ORDER leaves on_hold only when no other group is still pending review
  select exists (select 1 from public.order_vendor_groups g
                 where g.order_id = v_group.order_id
                   and g.vendor_ship_status = 'pending_admin')
    into v_other_pending;
  if not v_other_pending then
    update public.orders set status = 'processing', updated_at = now()
     where id = v_group.order_id and status = 'on_hold';
  end if;

  perform public.fn_notify(v.owner_id, 'vendor_shipping_decision', jsonb_build_object(
    'ar', jsonb_build_object('title', 'قرار شحن الطلب',
          'body', case p_decision
             when 'approve' then 'تمت الموافقة على شحنك للطلب ' || v_number || ' — يمكنك الشحن الآن.'
             else 'تم رفض طلب شحنك للطلب ' || v_number || ' — ستقوم المنصة بالشحن. السبب: ' || left(coalesce(p_note, ''), 200)
           end),
    'en', jsonb_build_object('title', 'Shipping decision',
          'body', case p_decision
             when 'approve' then 'Your shipping request for order ' || v_number || ' was approved — you can ship now.'
             else 'Your shipping request for order ' || v_number || ' was rejected — the platform will ship. Reason: ' || left(coalesce(p_note, ''), 200)
           end),
    'link', '/ar/vendor/orders'))
  from public.vendors v where v.id = v_group.vendor_id;
  return jsonb_build_object('ok', true);
end $function$
;

-- F-b3e4f38ce7 (#77), X-18f285fc7b (#84): suspended store guard
-- X-6d579d32e9 (#94), F-b2a3d6eaff (#120): no shipping request on an unpaid order
CREATE OR REPLACE FUNCTION public.fn_request_vendor_shipping(p_group_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_group order_vendor_groups%rowtype;
  v_paystatus text;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  perform 1 from public.orders where id=(select order_id from public.order_vendor_groups where id=p_group_id) for update;
  select * into v_group from public.order_vendor_groups where id = p_group_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_group.vendor_id is distinct from public.own_vendor_id() and not public.has_permission('shipping.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select payment_status into v_paystatus from public.orders where id = v_group.order_id;
  if v_paystatus = 'unpaid' then
    return jsonb_build_object('ok', false, 'reason', 'payment_pending');
  end if;
  if v_group.shipping_mode <> 'vendor' then
    return jsonb_build_object('ok', false, 'reason', 'not_vendor_mode');
  end if;
  if v_group.vendor_ship_status in ('pending_admin','approved') then
    -- idempotent request; ensure the ORDER hold matches the group state
    -- (fn_create_order stamps pending_admin at creation without holding)
    if v_group.vendor_ship_status = 'pending_admin' and v_group.status not in ('on_hold','delivered','cancelled') then
      update public.order_vendor_groups set status = 'on_hold' where id = p_group_id;
      update public.orders set status = 'on_hold', updated_at = now()
       where id = v_group.order_id and status in ('processing','pending_payment');
    end if;
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if v_group.status in ('delivered','cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'group_closed');
  end if;

  update public.order_vendor_groups
     set vendor_ship_status = 'pending_admin', status = 'on_hold'
   where id = p_group_id;

  update public.orders set status = 'on_hold', updated_at = now()
   where id = v_group.order_id and status in ('processing','pending_payment');

  insert into public.order_status_history (order_id, group_id, status, note, actor)
  values (v_group.order_id, p_group_id, 'on_hold', 'vendor_shipping_requested', auth.uid());

  perform public.fn_notify(o.user_id, 'vendor_shipping_request', jsonb_build_object(
    'ar', jsonb_build_object('title', 'طلب شحن بائع',
          'body', 'يوجد طلب من بائع لشحن طلبك — تحت مراجعة الإدارة.'),
    'en', jsonb_build_object('title', 'Vendor shipping request',
          'body', 'A vendor requested to ship your order — pending admin review.'),
    'link', '/ar/admin/orders'))
  from public.orders o where o.id = v_group.order_id;
  return jsonb_build_object('ok', true);
end $function$
;

-- X-6d579d32e9 (#94), F-b2a3d6eaff (#120): no vendor notification before payment
CREATE OR REPLACE FUNCTION public.fn_notify_vendor_new_order(p_group uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare g record;
begin
  select g2.id, g2.vendor_id, o.number, o.status, o.payment_status, v.owner_id,
         g2.items_subtotal_piastres - g2.discount_piastres as amount
    into g
    from public.order_vendor_groups g2 join public.orders o on o.id = g2.order_id join public.vendors v on v.id = g2.vendor_id
   where g2.id = p_group;
  if g.owner_id is null or g.status = 'pending_payment' or g.status = 'cancelled' or g.payment_status = 'unpaid' then return; end if;
  perform public.fn_notify(g.owner_id, 'vendor.new_order', jsonb_build_object(
    'ar', jsonb_build_object('title', 'طلب جديد رقم ' || g.number, 'body', 'وصل طلب جديد لمتجرك. جهّزه من صفحة الطلبات.'),
    'en', jsonb_build_object('title', 'New order ' || g.number, 'body', 'A new order arrived for your store. Prepare it from your orders page.'),
    'link', '/vendor/orders', 'order_number', g.number, 'group_id', g.id));
end $function$
;

-- X-6d579d32e9 (#94), F-b2a3d6eaff (#120): hold + notify vendors when card payment is confirmed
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

commit;
