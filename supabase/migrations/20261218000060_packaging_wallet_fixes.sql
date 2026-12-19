begin;

-- #68 #83: no real wallet credit for test-mode packaging orders
CREATE OR REPLACE FUNCTION public.fn_packaging_refund_money(p_order packaging_orders, p_amount integer, p_method text, p_reference text, p_ref_key text, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if p_amount <= 0 then return; end if;
  -- test-mode orders never move real wallet money; the refund state is still recorded below
  if p_method = 'wallet' and p_order.payment_mode is distinct from 'test' then
    perform public.fn_post_transaction(p_order.vendor_id, 'packaging_refund', p_amount, p_ref_key,
      p_reason || ' — ' || p_order.number, null, null,
      jsonb_build_object('packaging_order', p_order.number, 'packaging_order_id', p_order.id));
  end if;
  insert into public.packaging_payments (order_id, kind, method, provider, provider_ref, amount_piastres, status, raw_payload, created_by)
  values (p_order.id, 'refund', case when p_method = 'wallet' then 'wallet' else 'manual' end,
          case when p_method = 'wallet' then 'wallet' else 'refund' end,
          p_ref_key, p_amount, 'succeeded', jsonb_build_object('reference', p_reference, 'reason', p_reason), auth.uid())
  on conflict (provider, provider_ref) do nothing;
  update public.packaging_orders set refunded_piastres = refunded_piastres + p_amount,
         payment_status = case when refunded_piastres + p_amount >= paid_piastres then 'refunded' else 'partially_refunded' end,
         updated_at = now()
   where id = p_order.id;
end $function$;

-- #116: serialize the open-balance quota check per vendor (row lock held to end of transaction)
CREATE OR REPLACE FUNCTION public.fn_vendor_place_packaging_order(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_vendor public.vendors%rowtype;
  v_cfg jsonb := public.fn_packaging_settings();
  v_key uuid := nullif(p_payload->>'attempt_key', '')::uuid;
  v_plan text := coalesce(p_payload->>'plan', 'full');
  v_method text := coalesce(p_payload->>'method', 'card');
  v_existing public.packaging_orders%rowtype;
  v_line record; v_item public.packaging_items%rowtype;
  v_base int; v_price int; v_sub int := 0; v_ship int; v_total int; v_deposit int := 0;
  v_order public.packaging_orders%rowtype;
  v_gov text; v_area text;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_vendor from public.vendors where id = public.own_vendor_id() for update;
  if v_vendor.id is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_vendor.status <> 'active' then return jsonb_build_object('ok', false, 'reason', 'store_not_active'); end if;
  if v_key is null then return jsonb_build_object('ok', false, 'reason', 'attempt_key_required'); end if;
  select * into v_existing from public.packaging_orders where attempt_key = v_key;
  if found then
    if v_existing.vendor_id <> v_vendor.id then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'id', v_existing.id, 'number', v_existing.number,
      'status', v_existing.status, 'due_now_piastres', public.fn_packaging_due_now(v_existing));
  end if;
  if v_plan not in ('full', 'split') or v_method not in ('card', 'cod', 'deferred') then
    return jsonb_build_object('ok', false, 'reason', 'bad_plan');
  end if;
  if v_plan = 'split' and v_method <> 'card' then return jsonb_build_object('ok', false, 'reason', 'split_requires_card'); end if;
  if v_plan = 'split' and not (v_cfg->>'split_enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'split_disabled'); end if;
  if v_method = 'cod' and not (v_cfg->>'cod_enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'cod_disabled'); end if;
  if v_method = 'deferred' and not (v_cfg->>'deferred_enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'deferred_disabled'); end if;
  if v_method = 'deferred' and v_plan <> 'full' then return jsonb_build_object('ok', false, 'reason', 'bad_plan'); end if;
  if v_method = 'deferred' and (select count(*) from public.packaging_balances b
                                   where b.vendor_id = v_vendor.id and b.status = 'open') >= greatest((v_cfg->>'max_open_balances')::int, 1) then
    return jsonb_build_object('ok', false, 'reason', 'open_balance_exists');
  end if;
  if v_plan = 'split' and (select count(*) from public.packaging_balances b
                            where b.vendor_id = v_vendor.id and b.status = 'open')
                          + (select count(*) from public.packaging_orders o
                              where o.vendor_id = v_vendor.id and o.payment_plan = 'split' and o.status = 'pending_payment')
                          >= (v_cfg->>'max_open_balances')::int then
    return jsonb_build_object('ok', false, 'reason', 'open_balance_exists');
  end if;
  if jsonb_array_length(coalesce(p_payload->'items', '[]'::jsonb)) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_items');
  end if;

  select g.name_ar, a.name_ar into v_gov, v_area from public.governorates g
    left join public.areas a on a.id = v_vendor.area_id where g.id = v_vendor.governorate_id;
  select coalesce(shipping_fee_piastres, 0) into v_ship from public.governorates where id = v_vendor.governorate_id;
  v_ship := coalesce(v_ship, 0);

  insert into public.packaging_orders (number, attempt_key, vendor_id, created_by, status, payment_plan, payment_method,
      payment_status, subtotal_piastres, shipping_fee_piastres, total_piastres, ship_name, ship_phone, ship_address,
      governorate_id, area_id, notes)
  values ('PKG-' || to_char(now(), 'YY') || lpad(nextval('public.packaging_order_seq')::text, 6, '0'), v_key, v_vendor.id,
      auth.uid(), 'pending_payment', v_plan, v_method, 'unpaid', 1, v_ship, 1 + v_ship,
      trim(coalesce(v_vendor.first_name, '') || ' ' || coalesce(v_vendor.last_name, '')) || ' — ' || v_vendor.store_name_ar,
      v_vendor.phone, concat_ws('، ', nullif(v_vendor.address1, ''), nullif(v_vendor.address2, ''), v_area, v_gov),
      v_vendor.governorate_id, v_vendor.area_id, left(coalesce(p_payload->>'notes', ''), 500))
  returning * into v_order;

  for v_line in
    select (e->>'item_id')::uuid as item_id, coalesce(e->>'unit', 'piece') as unit, sum((e->>'qty')::int)::int as qty
      from jsonb_array_elements(p_payload->'items') e group by 1, 2 order by 1
  loop
    select * into v_item from public.packaging_items where id = v_line.item_id for update;
    if not found or not v_item.is_active or v_item.deleted_at is not null then
      raise exception 'item_unavailable' using errcode = 'P0001';
    end if;
    if v_line.qty is null or v_line.qty <= 0 then raise exception 'bad_qty' using errcode = 'P0001'; end if;
    if v_line.unit = 'meter' then
      if v_item.meter_price_piastres is null then raise exception 'bad_unit' using errcode = 'P0001'; end if;
      v_base := v_line.qty; v_price := v_item.meter_price_piastres;
    elsif v_line.unit = 'roll' and v_item.unit = 'roll' then
      if v_line.qty < v_item.min_qty or (v_item.max_qty is not null and v_line.qty > v_item.max_qty) then
        raise exception 'qty_out_of_range' using errcode = 'P0001';
      end if;
      v_base := v_line.qty * v_item.roll_length_m; v_price := v_item.price_piastres;
    elsif v_line.unit = 'piece' and v_item.unit = 'piece' then
      if v_line.qty < v_item.min_qty or (v_item.max_qty is not null and v_line.qty > v_item.max_qty) then
        raise exception 'qty_out_of_range' using errcode = 'P0001';
      end if;
      v_base := v_line.qty; v_price := v_item.price_piastres;
    else
      raise exception 'bad_unit' using errcode = 'P0001';
    end if;
    if v_base > v_item.stock_base then raise exception 'out_of_stock' using errcode = 'P0001'; end if;
    update public.packaging_items set stock_base = stock_base - v_base, updated_at = now() where id = v_item.id;
    insert into public.packaging_order_items (order_id, item_id, sku, name_ar, name_en, unit, qty, base_qty,
        unit_price_piastres, line_total_piastres)
    values (v_order.id, v_item.id, v_item.sku, v_item.name_ar, v_item.name_en, v_line.unit, v_line.qty, v_base,
        v_price, v_price * v_line.qty);
    v_sub := v_sub + v_price * v_line.qty;
  end loop;

  v_total := v_sub + v_ship;
  if v_plan = 'split' then v_deposit := ceil(v_total * (v_cfg->>'split_percent')::numeric / 100)::int; end if;
  update public.packaging_orders set subtotal_piastres = v_sub, total_piastres = v_total, deposit_piastres = v_deposit,
         status = case when v_method in ('cod', 'deferred') then 'confirmed' else 'pending_payment' end,
         payment_status = case when v_method = 'cod' then 'cod_pending' when v_method = 'deferred' then 'deferred' else 'unpaid' end,
         confirmed_at = case when v_method in ('cod', 'deferred') then now() else null end
   where id = v_order.id
  returning * into v_order;

  if v_method = 'deferred' then
    insert into public.packaging_balances (vendor_id, order_id, amount_piastres, original_piastres, note)
    values (v_vendor.id, v_order.id, v_total, v_total, 'deferred: collected from the first delivered order')
    on conflict (order_id) do nothing;
  end if;
  perform public.fn_packaging_event(v_order.id, null, 'placed', null,
    jsonb_build_object('plan', v_plan, 'method', v_method, 'total_piastres', v_total, 'deposit_piastres', v_deposit));
  perform public.fn_audit('packaging.order_placed', 'packaging_orders', v_order.id::text, null,
    jsonb_build_object('number', v_order.number, 'total_piastres', v_total, 'plan', v_plan, 'method', v_method));
  perform public.fn_packaging_notify_admins('packaging_order_admin', 'طلب تغليف جديد ' || v_order.number,
    'New packaging order ' || v_order.number, '/admin/packaging/orders/' || v_order.number);
  return jsonb_build_object('ok', true, 'id', v_order.id, 'number', v_order.number, 'status', v_order.status,
    'total_piastres', v_total, 'deposit_piastres', v_deposit, 'due_now_piastres', public.fn_packaging_due_now(v_order));
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
end $function$;

-- #89: refuse to delete a customer whose wallet still holds a balance
CREATE OR REPLACE FUNCTION public.fn_admin_delete_user(p_user uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_role text; v_name text; v_email text; v_vendor uuid; v_wallet bigint; v_cust bigint;
begin
  perform public.fn_assert_active_actor();
  if not (public.is_admin() or public.has_permission('users.delete')) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_user = auth.uid() then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  select role, full_name, email into v_role, v_name, v_email from public.profiles where id = p_user;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_role = 'admin' then return jsonb_build_object('ok', false, 'reason', 'higher_rank'); end if; -- admin accounts are out of reach
  if v_role in ('admin', 'staff') and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_role = 'admin' and (select count(*) from public.profiles where role = 'admin' and id <> p_user) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'last_admin');
  end if;
  if exists (select 1 from public.orders where user_id = p_user) then
    return jsonb_build_object('ok', false, 'reason', 'has_orders');
  end if;
  -- customer wallet: deleting auth.users cascades the balance and its ledger away
  select coalesce((select refund_piastres + gift_piastres from public.customer_wallets where user_id = p_user), 0)
       + coalesce((select sum(remaining_piastres) from public.customer_wallet_gifts
                    where user_id = p_user and status = 'active' and remaining_piastres > 0), 0)
    into v_cust;
  if coalesce(v_cust, 0) <> 0 then
    return jsonb_build_object('ok', false, 'reason', 'wallet_balance');
  end if;
  select id into v_vendor from public.vendors where owner_id = p_user limit 1;
  -- Staff never delete a merchant: deleting the owner's account removes the store.
  if v_vendor is not null and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_vendor is not null then
    if exists (select 1 from public.order_items where vendor_id = v_vendor)
       or exists (select 1 from public.order_vendor_groups where vendor_id = v_vendor)
       or exists (select 1 from public.packaging_orders where vendor_id = v_vendor)
       or exists (select 1 from public.packaging_returns where vendor_id = v_vendor) then
      return jsonb_build_object('ok', false, 'reason', 'store_has_orders');
    end if;
    select coalesce(available_piastres, 0) + coalesce(pending_piastres, 0) into v_wallet from public.wallets where vendor_id = v_vendor;
    if coalesce(v_wallet, 0) <> 0 then
      return jsonb_build_object('ok', false, 'reason', 'wallet_balance');
    end if;
    delete from public.packaging_balances where vendor_id = v_vendor;
  end if;

  -- clear "touched by" references (NO ACTION foreign keys)
  update public.vendors set reviewed_by = null where reviewed_by = p_user;
  update public.vendor_documents set reviewed_by = null where reviewed_by = p_user;
  update public.refund_requests set executed_by = null where executed_by = p_user;
  update public.refund_request_items set decided_by = null where decided_by = p_user;
  update public.withdrawal_requests set reviewed_by = null where reviewed_by = p_user;
  update public.vendor_penalties set waived_by = null where waived_by = p_user;
  update public.ad_campaigns set granted_by = null where granted_by = p_user;
  update public.vendor_level_history set actor = null where actor = p_user;
  update public.staging_templates set reviewed_by = null where reviewed_by = p_user;
  update public.vendor_status_history set actor = null where actor = p_user;
  if exists (select 1 from public.withdrawal_requests w where w.requested_by = p_user
             and (v_vendor is null or w.vendor_id <> v_vendor)) then
    return jsonb_build_object('ok', false, 'reason', 'has_history');
  end if;

  perform public.fn_audit('user.deleted', 'profiles', p_user::text,
    jsonb_build_object('role', v_role, 'full_name', v_name, 'email', v_email, 'vendor_id', v_vendor),
    jsonb_build_object('reason', nullif(trim(coalesce(p_reason, '')), '')));
  delete from auth.users where id = p_user;
  return jsonb_build_object('ok', true);
exception when foreign_key_violation or not_null_violation then
  return jsonb_build_object('ok', false, 'reason', 'has_history');
end $function$;

commit;
