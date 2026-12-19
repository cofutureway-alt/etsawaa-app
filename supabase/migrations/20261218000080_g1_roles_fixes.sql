begin;

-- #10 #65 #75: internal commission helpers no longer answer for arbitrary vendors.
revoke execute on function public.fn_vendor_line_commission(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.fn_vendor_commission_reduction(uuid) from public, anon, authenticated;
revoke execute on function public.fn_effective_commission(uuid) from public, anon, authenticated;
revoke execute on function public.fn_vendor_featured_slots(uuid) from public, anon, authenticated;

-- #10 #75: callable by admins, finance staff, or the store owner for their own store.
create or replace function public.fn_vendor_effective_commission(p_vendor_id uuid, p_category_id uuid default null::uuid)
 returns numeric
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if auth.uid() is not null
     and not (public.is_admin() or public.has_permission('vendors.finance')
              or p_vendor_id = public.own_vendor_id()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return public.fn_vendor_line_commission(p_vendor_id, p_category_id);
end;
$function$;
revoke all on function public.fn_vendor_effective_commission(uuid, uuid) from public, anon;
grant execute on function public.fn_vendor_effective_commission(uuid, uuid) to authenticated;

-- #65: vendor product list reads the featured allowance through this guarded wrapper.
create or replace function public.fn_vendor_my_featured_slots(p_vendor uuid)
 returns integer
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if not (public.is_admin() or public.has_permission('vendors.view')
          or p_vendor = public.own_vendor_id()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  return public.fn_vendor_featured_slots(p_vendor);
end;
$function$;
revoke all on function public.fn_vendor_my_featured_slots(uuid) from public, anon;
grant execute on function public.fn_vendor_my_featured_slots(uuid) to authenticated;

-- #65: switched support sessions may call the new read-only wrapper in the vendor panel.
create or replace function public.fn_request_guard()
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  c jsonb := public.fn_switch_claims();
  v_method text;
  v_path text;
  v_rpc text;
  v_write boolean := false;
  -- read-only RPCs the vendor panel calls
  c_read constant text[] := array[
    'fn_viewer_context','fn_my_permissions','has_permission','own_vendor_id','fn_legal_status',
    'fn_category_uses_shades','fn_media_usage','fn_my_achievements','fn_packaging_settings',
    'fn_related_products','fn_search_did_you_mean','fn_size_options_for','fn_store_private_preview',
    'fn_storefront_facet_defs','fn_vendor_analytics','fn_vendor_category_rates','fn_vendor_config',
    'fn_vendor_dashboard_cards','fn_vendor_deferred_status','fn_vendor_event_overview',
    'fn_vendor_my_featured_slots','fn_vendor_order_counts',
    'fn_vendor_orders_page','fn_vendor_shipping_blocked','fn_vendor_wallet_view'];
  -- changes a support member may make for the merchant: no money, no signatures, no identity
  c_write constant text[] := array[
    'fn_archive_product','fn_clone_product','fn_save_children','fn_save_product','fn_submit_product',
    'fn_vendor_add_color','fn_vendor_propose_brand','fn_vendor_reopen_product',
    'fn_vendor_request_store_change','fn_vendor_cancel_store_change','fn_vendor_set_featured',
    'fn_vendor_set_fulfillment','fn_vendor_set_team_listing','fn_vendor_event_opt',
    'fn_request_vendor_shipping'];
begin
  if c is null then return; end if;
  if not public.fn_switch_valid((c ->> 'switch_id')::uuid, (c ->> 'switch_staff')::uuid, (c ->> 'sub')::uuid) then
    raise sqlstate 'PT403' using message = 'switch_invalid';
  end if;
  v_method := upper(coalesce(current_setting('request.method', true), ''));
  v_path := coalesce(current_setting('request.path', true), '');
  v_rpc := substring(v_path from '/rpc/([A-Za-z0-9_]+)$');
  if v_rpc is not null then
    if v_rpc = any (c_write) then v_write := true;
    elsif not (v_rpc = any (c_read)) then
      raise sqlstate 'PT403' using message = 'switch_blocked';
    end if;
  elsif v_method not in ('GET', 'HEAD') then
    if (v_path ~ '/vendors$' and v_method = 'PATCH') or v_path ~ '/(media_files|media_folders)$' then
      v_write := true;
    else
      raise sqlstate 'PT403' using message = 'switch_blocked';
    end if;
  end if;
  if v_write then
    insert into public.audit_logs (actor, action, entity, entity_id, after)
      values (auth.uid(), 'switch.write', coalesce(v_rpc, ltrim(v_path, '/')), null,
              jsonb_build_object('method', v_method, 'path', v_path));
  end if;
end $function$;

-- #11: vendor viewers read only seller-agreement acceptances; personal metadata stays with users.view.
drop policy if exists legal_acceptances_read on public.legal_acceptances;
create policy legal_acceptances_read on public.legal_acceptances for select
  using (
    user_id = auth.uid()
    or (select public.has_permission('users.view'))
    or (kind = 'seller_agreement' and (select public.has_permission('vendors.view')))
  );

-- #117: order viewers read only profiles tied to an order (customer, store owner, or note author).
create or replace function public.fn_profile_on_order(p_profile uuid)
 returns boolean
 language sql
 stable security definer
 set search_path to 'public'
as $function$
  select public.has_permission('orders.view') and (
    exists (select 1 from public.orders o where o.user_id = p_profile)
    or exists (select 1 from public.vendors v join public.order_items oi on oi.vendor_id = v.id
                where v.owner_id = p_profile)
    or exists (select 1 from public.order_notes n where n.author = p_profile)
  );
$function$;
revoke all on function public.fn_profile_on_order(uuid) from public, anon;
grant execute on function public.fn_profile_on_order(uuid) to authenticated;

-- #117: profiles_select_admin keeps full reads for users.view/vendors.view; order viewers are scoped.
drop policy if exists profiles_select_admin on public.profiles;
create policy profiles_select_admin on public.profiles for select to authenticated
  using (
    (select public.has_permission('users.view'))
    or (select public.has_permission('vendors.view'))
    or ((select public.has_permission('orders.view')) and public.fn_profile_on_order(id))
  );

-- #62: a store owner cannot leave the vendor roles while their store is not suspended/declined.
create or replace function public.fn_admin_set_role(p_user_id uuid, p_new_role text)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_old text; v_old_staff text; v_base text; v_staff text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('users.edit') then
    raise exception 'not allowed: caller cannot change roles' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'not allowed: nobody changes their own role' using errcode = '42501';
  end if;
  select base, staff_role into v_base, v_staff from public.fn_resolve_role(p_new_role);
  if v_base is null then
    raise exception 'invalid role %', p_new_role;
  end if;
  select role, staff_role into v_old, v_old_staff from public.profiles where id = p_user_id;
  if not found then raise exception 'target profile not found'; end if;
  if v_old = 'admin' then
    raise exception 'not allowed: an admin role cannot be changed by another admin' using errcode = '42501';
  end if;
  if (v_old in ('admin', 'staff') or v_base in ('admin', 'staff')) and not public.is_admin() then
    raise exception 'not allowed: only an admin can change admin or staff roles' using errcode = '42501';
  end if;
  if v_base not in ('vendor', 'admin', 'staff') and exists (
    select 1 from public.vendors where owner_id = p_user_id and status not in ('suspended', 'declined')
  ) then
    raise exception 'store_active: suspend the store first' using errcode = 'P0001';
  end if;
  update public.profiles set role = v_base, staff_role = v_staff, updated_at = now() where id = p_user_id;
  if v_base <> 'staff' then delete from public.user_permissions where user_id = p_user_id; end if;
  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), 'role.change', 'profiles', p_user_id::text,
          jsonb_build_object('role', v_old, 'staff_role', v_old_staff), jsonb_build_object('role', v_base, 'staff_role', v_staff));
end $function$;

-- #62: vendor RPCs require a vendor-capable profile unless serving a support switch.
create or replace function public.fn_assert_my_store_operational()
 returns void
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
begin
  if public.is_admin() then return; end if;
  if exists (select 1 from public.vendors where owner_id = auth.uid() and status = 'suspended') then
    raise exception 'store_suspended' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.vendors where owner_id = auth.uid() and status in ('rejected', 'declined')) then
    raise exception 'onboarding_locked' using errcode = 'P0001';
  end if;
  if not public.fn_is_switched()
     and not exists (select 1 from public.profiles where id = auth.uid() and role in ('vendor', 'staff')) then
    raise exception 'not allowed: store owner is not a vendor' using errcode = '42501';
  end if;
end $function$;

-- #62: variant edits require the product owner to still hold a vendor-capable profile.
create or replace function public.fn_save_variants(p_product_id uuid, p_rows jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_user      uuid := auth.uid();
  v_row       jsonb;
  v_variant   record;
  v_seen_sku  text;
  v_skus      text[] := '{}'::text[];
  v_count     integer := 0;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.products p join public.vendors v on v.id = p.vendor_id
    where p.id = p_product_id and v.owner_id = v_user and p.status in ('draft', 'rejected')
      and (public.fn_is_switched() or exists (
        select 1 from public.profiles pr where pr.id = v_user and pr.role in ('vendor', 'admin', 'staff')
      ))
  ) then
    raise exception 'not allowed: product not editable' using errcode = '42501';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    select * into v_variant from public.variants
      where product_id = p_product_id and option_key = coalesce(v_row ->> 'option_key', '')
        and deleted_at is null;
    if v_variant.id is null then
      raise exception 'variant % not found', v_row ->> 'option_key';
    end if;

    v_seen_sku := nullif(trim(coalesce(v_row ->> 'sku', '')), '');
    if v_seen_sku is null then
      raise exception 'SKU is required for every variant';
    end if;
    if v_seen_sku = any (v_skus) then
      raise exception 'duplicate SKU % in this save', v_seen_sku;
    end if;
    v_skus := v_skus || v_seen_sku;

    if coalesce((v_row ->> 'price_piastres')::int, 0) <= 0 then
      raise exception 'price is required for every variant';
    end if;
    if (v_row ->> 'sale_price_piastres') is not null
       and (v_row ->> 'sale_price_piastres')::int >= (v_row ->> 'price_piastres')::int then
      raise exception 'sale price must be lower than the price';
    end if;
    if coalesce((v_row ->> 'stock')::int, -1) < 0 then
      raise exception 'stock cannot be negative';
    end if;

    update public.variants set
      sku = v_seen_sku,
      price_piastres = (v_row ->> 'price_piastres')::int,
      sale_price_piastres = nullif(v_row ->> 'sale_price_piastres', '')::int,
      stock = (v_row ->> 'stock')::int,
      image_path = nullif(v_row ->> 'image_path', ''),
      is_active = coalesce((v_row ->> 'is_active')::boolean, true)
    where id = v_variant.id;
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('saved', v_count);
end $function$;

-- #62: direct product/store writes also require a vendor-capable profile (or support switch).
drop policy if exists products_insert_own on public.products;
create policy products_insert_own on public.products for insert to authenticated with check (
  exists (select 1 from public.vendors v where v.id = products.vendor_id and v.owner_id = auth.uid())
  and status = 'draft'
  and (public.fn_is_switched() or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vendor', 'admin', 'staff')
  ))
);

drop policy if exists products_update_own on public.products;
create policy products_update_own on public.products for update to authenticated
  using (
    exists (select 1 from public.vendors v where v.id = products.vendor_id and v.owner_id = auth.uid())
    and status in ('draft', 'rejected')
    and (public.fn_is_switched() or exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vendor', 'admin', 'staff')
    ))
  )
  with check (
    exists (select 1 from public.vendors v where v.id = products.vendor_id and v.owner_id = auth.uid())
    and status in ('draft', 'rejected')
    and (public.fn_is_switched() or exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vendor', 'admin', 'staff')
    ))
  );

drop policy if exists products_delete_own on public.products;
create policy products_delete_own on public.products for delete to authenticated using (
  exists (select 1 from public.vendors v where v.id = products.vendor_id and v.owner_id = auth.uid())
  and status in ('draft', 'rejected')
  and (public.fn_is_switched() or exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vendor', 'admin', 'staff')
  ))
);

drop policy if exists vendors_update_own on public.vendors;
create policy vendors_update_own on public.vendors for update to authenticated
  using (
    owner_id = auth.uid()
    and status <> 'suspended'
    and (public.fn_is_switched() or exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vendor', 'admin', 'staff')
    ))
  )
  with check (
    owner_id = auth.uid()
    and (public.fn_is_switched() or exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vendor', 'admin', 'staff')
    ))
  );

-- #80: only admins delete roles, and never while members still use them.
create or replace function public.fn_admin_delete_role(p_slug text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_slug in ('admin', 'staff', 'vendor', 'customer') or exists (select 1 from public.roles where slug = p_slug and is_system) then
    return jsonb_build_object('ok', false, 'reason', 'system_role');
  end if;
  if exists (select 1 from public.profiles where staff_role = p_slug) then
    return jsonb_build_object('ok', false, 'reason', 'role_in_use');
  end if;
  delete from public.roles where slug = p_slug;
  perform public.fn_audit('role.delete', 'roles', p_slug, null, null);
  return jsonb_build_object('ok', true);
end $function$;

-- #81: levels need levels.manage, badges need badges.manage.
create or replace function public.fn_admin_save_achievement(p_kind text, p jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  g jsonb; r jsonb; i integer := 0;
begin
  perform public.fn_assert_active_actor();
  if p_kind not in ('level', 'badge') then return jsonb_build_object('ok', false, 'reason', 'invalid_goal_or_reward'); end if;
  if not public.has_permission(case when p_kind = 'level' then 'levels.manage' else 'badges.manage' end) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if coalesce(trim(p->>'name_ar'), '') = '' or coalesce(trim(p->>'name_en'), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'name_required');
  end if;
  if p_kind = 'badge' and jsonb_array_length(coalesce(p->'goals', '[]'::jsonb)) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'goal_required');
  end if;

  if p_kind = 'level' then
    if v_id is null then
      insert into public.vendor_levels (name_ar, name_en, description_ar, description_en, icon, color, sort, is_active, rewards)
      values (trim(p->>'name_ar'), trim(p->>'name_en'), coalesce(p->>'description_ar', ''), coalesce(p->>'description_en', ''),
              coalesce(nullif(p->>'icon', ''), 'award'), coalesce(nullif(p->>'color', ''), '#C8102E'),
              coalesce((p->>'sort')::integer, 0), coalesce((p->>'is_active')::boolean, true),
              jsonb_strip_nulls(jsonb_build_object(
                'commission_percent', (p->>'base_commission_percent')::numeric,
                'hold_days', (p->>'hold_days')::integer)))
      returning id into v_id;
    else
      update public.vendor_levels set
        name_ar = trim(p->>'name_ar'), name_en = trim(p->>'name_en'),
        description_ar = coalesce(p->>'description_ar', ''), description_en = coalesce(p->>'description_en', ''),
        icon = coalesce(nullif(p->>'icon', ''), 'award'), color = coalesce(nullif(p->>'color', ''), '#C8102E'),
        sort = coalesce((p->>'sort')::integer, sort), is_active = coalesce((p->>'is_active')::boolean, true),
        rewards = jsonb_strip_nulls(rewards || jsonb_build_object(
          'commission_percent', (p->>'base_commission_percent')::numeric,
          'hold_days', (p->>'hold_days')::integer))
      where id = v_id;
      if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    end if;
    delete from public.achievement_goals where level_id = v_id;
    delete from public.level_rewards where level_id = v_id;
  else
    if v_id is null then
      insert into public.badges (name_ar, name_en, description_ar, description_en, icon, color, sort, is_active)
      values (trim(p->>'name_ar'), trim(p->>'name_en'), coalesce(p->>'description_ar', ''), coalesce(p->>'description_en', ''),
              coalesce(nullif(p->>'icon', ''), 'award'), coalesce(nullif(p->>'color', ''), '#C8102E'),
              coalesce((p->>'sort')::integer, 0), coalesce((p->>'is_active')::boolean, true))
      returning id into v_id;
    else
      update public.badges set
        name_ar = trim(p->>'name_ar'), name_en = trim(p->>'name_en'),
        description_ar = coalesce(p->>'description_ar', ''), description_en = coalesce(p->>'description_en', ''),
        icon = coalesce(nullif(p->>'icon', ''), 'award'), color = coalesce(nullif(p->>'color', ''), '#C8102E'),
        sort = coalesce((p->>'sort')::integer, sort), is_active = coalesce((p->>'is_active')::boolean, true)
      where id = v_id;
      if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    end if;
    delete from public.achievement_goals where badge_id = v_id;
  end if;

  for g in select * from jsonb_array_elements(coalesce(p->'goals', '[]'::jsonb)) loop
    i := i + 1;
    insert into public.achievement_goals (level_id, badge_id, goal_type, target, min_rating, duration_unit, sort)
    values (case when p_kind = 'level' then v_id end, case when p_kind = 'badge' then v_id end,
            g->>'goal_type', (g->>'target')::integer,
            case when g->>'goal_type' = 'ratings' then nullif(g->>'min_rating', '')::numeric end,
            case when g->>'goal_type' = 'membership' then coalesce(nullif(g->>'duration_unit', ''), 'days') end,
            i);
  end loop;

  if p_kind = 'level' then
    i := 0;
    for r in select * from jsonb_array_elements(coalesce(p->'rewards', '[]'::jsonb)) loop
      i := i + 1;
      insert into public.level_rewards (level_id, reward_type, ad_package_id, featured_count, commission_reduction, sort)
      values (v_id, r->>'reward_type',
              case when r->>'reward_type' = 'ad_package' then nullif(r->>'ad_package_id', '')::uuid end,
              case when r->>'reward_type' = 'featured_products' then (r->>'featured_count')::integer end,
              case when r->>'reward_type' = 'commission_reduction' then (r->>'commission_reduction')::numeric end,
              i);
    end loop;
  end if;

  perform public.fn_audit(p_kind || '.saved', case when p_kind = 'level' then 'vendor_levels' else 'badges' end,
                          v_id::text, null, p);
  return jsonb_build_object('ok', true, 'id', v_id);
exception
  when check_violation or invalid_text_representation or not_null_violation then
    return jsonb_build_object('ok', false, 'reason', 'invalid_goal_or_reward');
end
$function$;

-- #86: lifting an admin suspension needs an admin and restores its side effects.
create or replace function public.fn_ban_vendor(p_vendor_id uuid, p_ban boolean, p_reason text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_before text; v_status text; v_susp_reason text; v_susp_at timestamptz;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select status, suspension_reason, suspended_at into v_before, v_susp_reason, v_susp_at
    from public.vendors where id = p_vendor_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if (p_ban and v_before <> 'active') or (not p_ban and v_before <> 'suspended') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  if not p_ban and (v_susp_reason is not null or v_susp_at is not null) then
    if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'admin_only_unban'); end if;
    if p_reason is null or length(trim(p_reason)) < 3 then
      return jsonb_build_object('ok', false, 'reason', 'reason_required');
    end if;
    return public.fn_admin_reinstate_vendor(p_vendor_id, p_reason);
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  v_status := case when p_ban then 'suspended' else public.fn_vendor_reinstatement_status(p_vendor_id) end;
  update public.vendors
     set status = v_status,
         ban_reason = case when p_ban then trim(p_reason) end,
         updated_at = now()
   where id = p_vendor_id;
  perform public.fn_audit('vendor.banned', 'vendors', p_vendor_id::text,
    jsonb_build_object('status', v_before),
    jsonb_build_object('status', v_status, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $function$;

-- #87: a pending ID upload no longer postpones grace expiry or its reminders.
create or replace function public.fn_expire_grace()
 returns integer
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare v_vendor record; v_count integer := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.notifications (user_id, type, payload)
  select owner_id, 'verification.grace_reminder', jsonb_build_object(
    'vendor_id', id, 'deadline', deadline, 'days', deadline - today, 'link', '/vendor/verification')
  from (
    select id, owner_id, (grace_until at time zone 'Africa/Cairo')::date as deadline,
      (now() at time zone 'Africa/Cairo')::date as today
    from public.vendors
    where status = 'active' and verification_status not in ('verified', 'grace_expired')
      and grace_until > now() and grace_until <= now() + interval '15 days'
  ) eligible where deadline - today in (14, 3)
  on conflict do nothing;

  for v_vendor in
    select id, owner_id, grace_until, store_name_ar from public.vendors
    where status = 'active' and verification_status not in ('verified', 'grace_expired') and grace_until <= now()
    for update skip locked
  loop
    update public.vendors set verification_status = 'grace_expired' where id = v_vendor.id;
    with paused as (
      update public.variants x set is_active = false from public.products p
      where p.id = x.product_id and p.vendor_id = v_vendor.id and x.is_active and x.deleted_at is null returning x.id
    )
    insert into public.vendor_grace_paused_variants (variant_id, vendor_id)
    select id, v_vendor.id from paused on conflict do nothing;
    perform public.fn_notify(v_vendor.owner_id, 'verification.grace_expired',
      jsonb_build_object('vendor_id', v_vendor.id, 'store_name_ar', v_vendor.store_name_ar));
    perform public.fn_notify(p.id, 'vendor.grace_expired', jsonb_build_object('vendor_id', v_vendor.id, 'store_name_ar', v_vendor.store_name_ar))
      from public.profiles p where p.role = 'admin' and p.status <> 'blocked';
    perform public.fn_audit('vendor.grace_expired', 'vendors', v_vendor.id::text, null,
      jsonb_build_object('grace_until', v_vendor.grace_until));
    v_count := v_count + 1;
  end loop;
  return v_count;
end $function$;

-- #88: after grace expiry the store stays grace_expired until an admin decides.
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
    -- documents wait for an admin; the store stays not sellable
    return jsonb_build_object('ok', true, 'queued', true);
  end if;
  update public.vendors set verification_status = 'submitted', verification_note = null where id = v_vendor.id;
  return jsonb_build_object('ok', true);
end $function$;

commit;
