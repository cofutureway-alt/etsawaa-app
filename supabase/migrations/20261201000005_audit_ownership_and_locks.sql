begin;

-- C-05 / H-08: snapshot bodies, null-safe authorization and transition locks.
CREATE OR REPLACE FUNCTION public.fn_cancel_withdrawal(p_id uuid, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_w withdrawal_requests%rowtype;
begin
  select * into v_w from public.withdrawal_requests where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_w.vendor_id is distinct from public.own_vendor_id() and not public.has_permission('withdrawals.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_w.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;

  update public.withdrawal_requests
     set status = 'cancelled', cancel_reason = left(coalesce(p_reason, 'vendor_cancelled'), 300),
         reviewed_at = now()
   where id = p_id;

  -- restore the hold exactly once
  if not exists (select 1 from public.wallet_transactions
                 where vendor_id = v_w.vendor_id and type = 'withdrawal_refund'
                   and reference = 'withdrawal:' || p_id::text) then
    insert into public.wallet_transactions (vendor_id, type, amount_piastres, reference, reason, created_by)
    values (v_w.vendor_id, 'withdrawal_refund', v_w.amount_piastres, 'withdrawal:' || p_id::text,
            'Withdrawal cancelled — hold restored', auth.uid());
  end if;
  return jsonb_build_object('ok', true);
end $$;

CREATE OR REPLACE FUNCTION public.fn_request_vendor_shipping(p_group_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_group order_vendor_groups%rowtype;
begin
  perform 1 from public.orders where id=(select order_id from public.order_vendor_groups where id=p_group_id) for update;
  select * into v_group from public.order_vendor_groups where id = p_group_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_group.vendor_id is distinct from public.own_vendor_id() and not public.has_permission('shipping.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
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
end $$;

CREATE OR REPLACE FUNCTION public.fn_vendor_set_fulfillment(p_group_id uuid, p_status text, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_group order_vendor_groups%rowtype;
  v_order orders%rowtype;
  v_res jsonb;
begin
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  perform 1 from public.orders where id=(select order_id from public.order_vendor_groups where id=p_group_id) for update;
  select * into v_group from public.order_vendor_groups where id = p_group_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_group.vendor_id is distinct from public.own_vendor_id() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select * into v_order from public.orders where id = v_group.order_id;

  if v_group.status in ('delivered','cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'group_closed');
  end if;
  if v_order.status = 'pending_payment' then
    return jsonb_build_object('ok', false, 'reason', 'payment_pending');
  end if;
  -- vendor shipping cannot ship before admin approval (VO-04)
  if v_group.shipping_mode = 'vendor'
     and v_group.vendor_ship_status in ('pending_admin','not_required','rejected')
     and p_status = 'handed_to_carrier' then
    if v_group.vendor_ship_status = 'pending_admin' then
      return jsonb_build_object('ok', false, 'reason', 'awaiting_admin_approval');
    end if;
    return jsonb_build_object('ok', false, 'reason', 'vendor_ship_not_approved');
  end if;

  -- allowed transitions (server-side table of truth)
  if not (
    (v_group.status = 'pending' and p_status = 'preparing')
    or (v_group.status = 'preparing' and p_status = 'handed_to_carrier')
    or (v_group.status = 'handed_to_carrier' and p_status = 'out_for_delivery')
  ) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_transition',
      'from', v_group.status, 'to', p_status);
  end if;

  update public.order_vendor_groups
     set status = p_status,
         shipped_at = case when p_status = 'handed_to_carrier' then now() else shipped_at end
   where id = p_group_id;

  insert into public.order_status_history (order_id, group_id, status, note, actor)
  values (v_group.order_id, p_group_id, p_status, left(coalesce(p_note, ''), 500), auth.uid());

  -- pickup fee posts exactly at ship time (idempotent on retry)
  if p_status = 'handed_to_carrier' then
    v_res := public.fn_post_pickup_fee(p_group_id);
    if not coalesce((v_res->>'ok')::boolean, false) then
      return jsonb_build_object('ok', false, 'reason', 'pickup_failed', 'detail', v_res->>'reason');
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

CREATE OR REPLACE FUNCTION public.fn_update_group_status(p_group_id uuid, p_status text, p_note text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
end $$;

CREATE OR REPLACE FUNCTION public.fn_admin_withdrawal_decision(p_id uuid, p_decision text, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_w withdrawal_requests%rowtype;
begin
  if not public.has_permission('withdrawals.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_decision not in ('approve','cancel') then
    return jsonb_build_object('ok', false, 'reason', 'bad_decision');
  end if;
  select * into v_w from public.withdrawal_requests where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_decision = 'approve' and exists (select 1 from public.vendors where id = v_w.vendor_id and status = 'suspended') then
    return jsonb_build_object('ok', false, 'reason', 'vendor_suspended');
  end if;
  if v_w.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;

  if p_decision = 'approve' then
    update public.withdrawal_requests
       set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), paid_at = now()
     where id = p_id;
  else
    update public.withdrawal_requests
       set status = 'cancelled', reviewed_by = auth.uid(), reviewed_at = now(),
           cancel_reason = left(coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'admin_cancelled'), 300)
     where id = p_id;
    if not exists (select 1 from public.wallet_transactions
                   where vendor_id = v_w.vendor_id and type = 'withdrawal_refund'
                     and reference = 'withdrawal:' || p_id::text) then
      insert into public.wallet_transactions (vendor_id, type, amount_piastres, reference, reason, created_by)
      values (v_w.vendor_id, 'withdrawal_refund', v_w.amount_piastres, 'withdrawal:' || p_id::text,
              'Withdrawal cancelled by admin — hold restored', auth.uid());
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

CREATE OR REPLACE FUNCTION public.fn_save_product(p_product jsonb, p_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
begin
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
    size_chart = case when p_product ? 'size_chart' then nullif(p_product -> 'size_chart', 'null'::jsonb) else v_product.size_chart end,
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
    delete from public.product_media where product_id = v_product.id;
    v_i := 0;
    for v_media in select * from jsonb_array_elements(coalesce(p_product -> 'media', '[]'::jsonb)) loop
      insert into public.product_media (product_id, kind, path, position)
      values (v_product.id, coalesce(v_media ->> 'kind', 'image'), v_media ->> 'path', v_i)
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
end $$;

CREATE OR REPLACE FUNCTION public.fn_submit_product(p_product_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user    uuid := auth.uid();
  v_product public.products%rowtype;
  v_vendor  public.vendors%rowtype;
  v_config  jsonb := public.fn_vendor_config();
  v_target  text;
  v_missing text[] := '{}'::text[];
  v_attr    record;
  v_is_leaf boolean;
begin
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  select * into v_product from public.products where id = p_product_id;
  if v_product.id is null then
    raise exception 'product not found';
  end if;
  select * into v_vendor from public.vendors where id = v_product.vendor_id;
  if v_vendor.owner_id is distinct from v_user then
    raise exception 'not allowed: not your product' using errcode = '42501';
  end if;
  if v_product.rejected_final then
    raise exception 'product_rejected_final: this product was rejected permanently' using errcode = 'P0001';
  end if;
  -- draft / returned / under review / live: sending always starts a fresh review
  if v_product.status not in ('draft', 'rejected', 'pending', 'approved') then
    raise exception 'product is not submittable in status %', v_product.status;
  end if;

  -- selling gate (grace expiry / suspension blocks publish at API level)
  if not public.vendor_can_sell(v_vendor.id) then
    raise exception 'selling is blocked for this store (% / %)', v_vendor.status, v_vendor.verification_status
      using errcode = 'P0001';
  end if;

  -- completeness validation
  if coalesce(v_product.name_ar, '') = '' or coalesce(v_product.name_en, '') = '' then
    v_missing := array_append(v_missing, ('name')::text);
  end if;
  if v_product.leaf_category_id is null then
    v_missing := array_append(v_missing, ('category')::text);
  else
    select not exists (
      select 1 from public.categories c where c.parent_id = v_product.leaf_category_id and c.deleted_at is null
    ) into v_is_leaf;
    if not coalesce(v_is_leaf, false) then
      raise exception 'category must be a leaf category';
    end if;
  end if;
  if not exists (select 1 from public.product_media where product_id = v_product.id) then
    v_missing := array_append(v_missing, ('media')::text);
  end if;
  if not exists (
    select 1 from public.variants
    where product_id = v_product.id and deleted_at is null
      and sku is not null and price_piastres is not null and price_piastres > 0
  ) then
    v_missing := array_append(v_missing, ('variants')::text);
  end if;
  if exists (
    select 1 from public.variants
    where product_id = v_product.id and deleted_at is null
      and (sku is null or price_piastres is null or price_piastres <= 0)
  ) then
    v_missing := array_append(v_missing, ('variants_incomplete')::text);
  end if;
  for v_attr in
    select ad.code from public.attribute_defs ad
    where (ad.is_required or exists (select 1 from public.category_attributes ca_req
              where ca_req.attribute_id = ad.id and ca_req.category_id = v_product.leaf_category_id and ca_req.is_required))
        and ad.deleted_at is null
      and not ad.is_variant_axis -- axis attrs live in the variant combos
      and public.fn_attr_in_template(ad.id, v_product.leaf_category_id)
      and not exists (
        select 1 from public.product_attribute_values pav
        where pav.product_id = v_product.id and pav.attribute_id = ad.id
      )
  loop
    v_missing := array_append(v_missing, (('attribute:' || v_attr.code))::text);
  end loop;
  if array_length(v_missing, 1) > 0 then
    raise exception 'product is incomplete: %', array_to_string(v_missing, ', ');
  end if;

  if coalesce(v_config ->> 'review_required', 'true') = 'true' then
    v_target := 'pending';
  else
    v_target := 'approved';
  end if;

  update public.products set
    status = v_target,
    rejection_reason = null,
    submitted_at = now(),
    published_at = case when v_target = 'approved' then now() else null end
  where id = v_product.id
  returning * into v_product;

  if v_target = 'pending' then
    perform public.fn_notify(a.id, 'product.pending', jsonb_build_object(
      'product_id', v_product.id, 'name_ar', v_product.name_ar, 'name_en', v_product.name_en,
      'vendor', v_vendor.store_name_ar
    ))
    from public.profiles a where a.role = 'admin';
  end if;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, 'product.submit', 'products', v_product.id::text, jsonb_build_object('status', v_target));

  return jsonb_build_object('status', v_target);
end $$;

CREATE OR REPLACE FUNCTION public.fn_store_private_preview(p_slug text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v public.vendors%rowtype; result jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and status = 'active') then return null; end if;
  select * into v from public.vendors where slug = p_slug;
  if not found then return null; end if;
  if v.owner_id is distinct from auth.uid()
    and not exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'staff'))
    and not exists (select 1 from public.store_members where vendor_id = v.id and user_id = auth.uid()) then return null; end if;
  select jsonb_build_object(
    'id', v.id, 'slug', v.slug, 'store_name_ar', v.store_name_ar, 'store_name_en', v.store_name_en,
    'short_desc_ar', v.short_desc_ar, 'short_desc_en', v.short_desc_en, 'logo_path', v.logo_path, 'banner_path', v.banner_path,
    'status', v.status, 'is_featured', false, 'is_listable', false, 'category_ids', v.category_ids,
    'level_name_ar', lvl.name_ar, 'level_name_en', lvl.name_en, 'level_icon', lvl.icon, 'level_color', lvl.color,
    'rating_avg', null, 'rating_count', 0, 'product_count', 0,
    'refused_event_id', null, 'refused_event_name_ar', null, 'refused_event_name_en', null
  ) into result from (select 1) seed left join public.vendor_levels lvl on lvl.id = v.level_id;
  return result;
end $$;

-- H-08: a later whole-order cancellation must not restore already-cancelled groups.
CREATE OR REPLACE FUNCTION public.fn_cancel_order_admin(p_order_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_old text; r record; v_order public.orders%rowtype; v_card_paid integer;
begin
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
end $$;

commit;
