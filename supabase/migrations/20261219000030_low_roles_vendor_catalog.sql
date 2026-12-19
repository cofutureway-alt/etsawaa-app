begin;

-- L51 (F-d7ecd0be7c) L53 (F-bb66dba4e8): fn_goal_progress reads a store's achievement metrics only for
-- that store's owner or an admin, and the internal goal helpers are not directly executable by users.
CREATE OR REPLACE FUNCTION public.fn_goal_progress(p_vendor uuid, p_goal_type text, p_min_rating numeric)
 RETURNS integer
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_progress integer;
begin
  if auth.uid() is not null
     and not (public.is_admin() or p_vendor = public.own_vendor_id()) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  select case p_goal_type
    when 'successful_orders' then (select count(*)::integer from public.order_vendor_groups g
                                    where g.vendor_id = p_vendor and g.status = 'delivered')
    when 'ratings' then (select count(*)::integer from public.reviews r
                          where r.vendor_id = p_vendor and r.status = 'published'
                            and r.rating >= coalesce(p_min_rating, 1))
    when 'withdrawals' then (select count(*)::integer from public.withdrawal_requests w
                              where w.vendor_id = p_vendor and w.status = 'approved')
    when 'products' then (select count(*)::integer from public.products p
                           where p.vendor_id = p_vendor and p.status = 'approved' and p.deleted_at is null)
    when 'membership' then (select greatest(0, floor(extract(epoch from (now() - coalesce(v.reviewed_at, v.created_at))) / 86400))::integer
                             from public.vendors v where v.id = p_vendor)
    else 0
  end into v_progress;
  return v_progress;
end
$function$;

-- L51 L53: definer wrappers fn_my_achievements and fn_evaluate_vendor_achievements still call these as owner.
revoke execute on function public.fn_goal_progress(uuid, text, numeric) from public, anon, authenticated;
revoke execute on function public.fn_goals_met(uuid, uuid, uuid) from public, anon, authenticated;

-- L52 (F-b49a05decc) L56 (F-7ddeaab3c4) L57 (F-b1adb4137d): serialize the featured-slot count and update
-- on the vendor row so concurrent calls cannot exceed the level allowance.
CREATE OR REPLACE FUNCTION public.fn_vendor_set_featured(p_product_id uuid, p_on boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_vendor uuid := public.own_vendor_id(); v_slots integer; v_used integer;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  perform 1 from public.vendors where id = v_vendor for update;
  if not exists (select 1 from public.products where id = p_product_id and vendor_id = v_vendor
                 and status = 'approved' and deleted_at is null) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if p_on then
    v_slots := public.fn_vendor_featured_slots(v_vendor);
    select count(*) into v_used from public.products
     where vendor_id = v_vendor and featured_by_vendor and id <> p_product_id;
    if v_used >= v_slots then
      return jsonb_build_object('ok', false, 'reason', 'no_featured_slots', 'slots', v_slots);
    end if;
  end if;
  update public.products set featured_by_vendor = p_on where id = p_product_id;
  return jsonb_build_object('ok', true);
end
$function$;

-- L58 (X-c528e85509): a terminally declined store's owner can no longer update store fields through PostgREST.
drop policy if exists vendors_update_own on public.vendors;
create policy vendors_update_own on public.vendors for update to authenticated
  using (
    owner_id = auth.uid()
    and status not in ('suspended', 'declined')
    and (public.fn_is_switched() or exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vendor', 'admin', 'staff')
    ))
  )
  with check (
    owner_id = auth.uid()
    and status not in ('suspended', 'declined')
    and (public.fn_is_switched() or exists (
      select 1 from public.profiles p where p.id = auth.uid() and p.role in ('vendor', 'admin', 'staff')
    ))
  );

-- L58 (X-c528e85509): direct API updates to a declined store fail with onboarding_locked.
CREATE OR REPLACE FUNCTION public.fn_guard_store_settings()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  f text;
begin
  -- only direct writes by the API role are checked; definer RPCs run as owner
  if current_user <> 'authenticated' or public.has_permission('vendors.edit') then
    return new;
  end if;
  if old.status = 'declined' then
    raise exception 'onboarding_locked' using errcode = 'P0001';
  end if;
  if old.status <> 'active' then
    return new;
  end if;
  foreach f in array public.fn_store_review_fields() loop
    if public.fn_norm_change(to_jsonb(old) -> f) is distinct from public.fn_norm_change(to_jsonb(new) -> f) then
      raise exception 'store_change_requires_review' using errcode = '42501';
    end if;
  end loop;
  return new;
end $function$;

-- L66 (F-06ca5eeddb) L67 (F-cd386265d6) L73 (X-4311e14c03): brand proposals require an operational store
-- and no longer insert brand_categories rows for brands the caller did not just propose.
CREATE OR REPLACE FUNCTION public.fn_vendor_propose_brand(p_name_ar text, p_name_en text, p_category uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user   uuid := auth.uid();
  v_vendor uuid;
  v_ar     text := btrim(coalesce(p_name_ar, ''));
  v_en     text := btrim(coalesce(p_name_en, ''));
  v_cat    record;
  v_target uuid;
  v_exist  public.brands%rowtype;
  v_id     uuid := gen_random_uuid();
  v_suffix text;
  v_count  integer;
  v_admin  uuid;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select id into v_vendor from public.vendors where owner_id = v_user;
  if v_vendor is null then
    raise exception 'not allowed: no store' using errcode = '42501';
  end if;
  if char_length(v_ar) < 2 or char_length(v_ar) > 60
     or char_length(v_en) < 2 or char_length(v_en) > 60 then
    return jsonb_build_object('ok', false, 'reason', 'bad_name');
  end if;

  select id, depth, path into v_cat
    from public.categories
   where id = p_category and is_active and deleted_at is null;
  if v_cat.id is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_category');
  end if;
  -- brands link to sub-categories (depth 2); shallow categories link themselves
  v_target := case when v_cat.depth <= 2 then v_cat.id else split_part(v_cat.path, '/', 2)::uuid end;

  select * into v_exist
    from public.brands
   where deleted_at is null
     and (public.ar_norm(name_ar) = public.ar_norm(v_ar)
          or lower(btrim(name_en)) = lower(v_en))
   order by (is_active and review_status = 'approved') desc, proposed_at nulls last
   limit 1;

  if v_exist.id is not null then
    if v_exist.is_active and v_exist.review_status = 'approved' then
      -- catalog admins own the brand-category mapping; an existing brand is only returned
      return jsonb_build_object('ok', true, 'existing', true, 'id', v_exist.id,
                                'name_ar', v_exist.name_ar, 'name_en', v_exist.name_en,
                                'thumb_path', v_exist.thumb_path);
    elsif v_exist.review_status = 'pending' then
      return jsonb_build_object('ok', true, 'pending', true, 'id', v_exist.id,
                                'name_ar', v_exist.name_ar, 'name_en', v_exist.name_en);
    end if;
  end if;

  select count(*) into v_count
    from public.brands
   where review_status = 'pending' and proposed_vendor_id = v_vendor and deleted_at is null;
  if v_count >= 20 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;

  v_suffix := '-' || substr(replace(v_id::text, '-', ''), 1, 6);

  insert into public.brands (id, name_ar, name_en, slug_ar, slug_en, is_active,
                             review_status, proposed_by, proposed_vendor_id, proposed_at, sort)
  values (v_id, v_ar, v_en,
          regexp_replace(v_ar, '\s+', '-', 'g') || v_suffix,
          regexp_replace(lower(v_en), '[^a-z0-9]+', '-', 'g') || v_suffix,
          false, 'pending', v_user, v_vendor, now(), 0);
  insert into public.brand_categories (brand_id, category_id) values (v_id, v_target);

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, 'brand.proposed', 'brands', v_id::text,
          jsonb_build_object('name_ar', v_ar, 'name_en', v_en, 'category_id', v_target));

  for v_admin in select id from public.profiles where role = 'admin' loop
    perform public.fn_notify(v_admin, 'brand.proposed',
      jsonb_build_object('brand_id', v_id, 'name_ar', v_ar, 'name_en', v_en));
  end loop;

  return jsonb_build_object('ok', true, 'pending', true, 'id', v_id, 'name_ar', v_ar, 'name_en', v_en);
end $function$;

-- L71 (X-dce9584392): staff need vendors.view permission for a private store preview.
CREATE OR REPLACE FUNCTION public.fn_store_private_preview(p_slug text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v public.vendors%rowtype; result jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and status = 'active') then return null; end if;
  select * into v from public.vendors where slug = p_slug;
  if not found then return null; end if;
  if v.owner_id is distinct from auth.uid()
    and not public.has_permission('vendors.view')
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
end $function$;

-- L72 (F-ccc4b60d58): verification resumes only variants the grace expiry paused, not merchant-disabled rows.
CREATE OR REPLACE FUNCTION public.fn_admin_set_verification(p_vendor uuid, p_status text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.verify') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_status not in ('submitted', 'needs_changes', 'verified') then return jsonb_build_object('ok', false, 'reason', 'bad_status'); end if;
  if p_status = 'needs_changes' and coalesce(trim(p_note), '') = '' then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
  update public.vendors set
    verification_status = p_status,
    verification_note = nullif(trim(coalesce(p_note, '')), ''),
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_vendor returning * into v;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_status = 'verified' then
    -- verification clears grace: only variants recorded as grace-paused return to sale
    perform public.fn_resume_vendor_grace_variants(v.id);
  end if;
  perform public.fn_notify(v.owner_id, 'verification.' || p_status, jsonb_build_object(
    'ar', jsonb_build_object('title', case p_status when 'verified' then 'تم توثيق متجرك' when 'needs_changes' then 'مطلوب تعديلات للتوثيق' else 'توثيقك قيد المراجعة' end,
                             'body', coalesce(nullif(trim(coalesce(p_note, '')), ''), 'افتح صفحة التوثيق للتفاصيل')),
    'en', jsonb_build_object('title', case p_status when 'verified' then 'Your store is verified' when 'needs_changes' then 'Changes needed for verification' else 'Your verification is under review' end,
                             'body', coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Open Verification for details')),
    'link', '/vendor/verification'));
  return jsonb_build_object('ok', true);
end
$function$;

-- L74 (X-594e9c1a48): store members can add custom colours only while their store is operational;
-- suspended/rejected/declined stores and inactive store memberships are refused.
-- L77 (X-b01af564e7) is intentionally not changed here: the vendor custom-colour feature depends on
-- creating the shared colour option.
CREATE OR REPLACE FUNCTION public.fn_vendor_add_color(p_hex text, p_label_ar text, p_label_en text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user uuid := auth.uid();
  v_attr uuid;
  v_hex text := upper(trim(coalesce(p_hex, '')));
  v_ar text := left(trim(coalesce(p_label_ar, '')), 40);
  v_en text := left(trim(coalesce(nullif(p_label_en, ''), p_label_ar, '')), 40);
  v_row public.attribute_options%rowtype;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  if v_user is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if not (public.is_admin() or exists (select 1 from public.store_members m
                                         join public.vendors v on v.id = m.vendor_id
                                        where m.user_id = v_user and v.status = 'active')
          or exists (select 1 from public.vendors v where v.owner_id = v_user)) then
    raise exception 'not allowed: sellers only' using errcode = '42501';
  end if;
  if v_hex !~ '^#[0-9A-F]{6}$' then raise exception 'bad_hex'; end if;
  if length(v_ar) < 2 then raise exception 'name_required'; end if;
  select id into v_attr from public.attribute_defs where code = 'color';

  select * into v_row from public.attribute_options
   where attribute_id = v_attr and deleted_at is null and upper(color_hex) = v_hex
   order by is_custom, sort limit 1;
  if v_row.id is null then
    -- a seller can't flood the catalogue: 30 custom colours per account
    if (select count(*) from public.attribute_options where created_by = v_user and is_custom) >= 30 then
      raise exception 'too_many_colors';
    end if;
    insert into public.attribute_options (attribute_id, code, label_ar, label_en, color_hex, sort, is_custom, created_by)
    values (v_attr, 'c_' || lower(substr(v_hex, 2)), v_ar, v_en, v_hex, 1000, true, v_user)
    on conflict (attribute_id, code) do update set deleted_at = null
    returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'code', v_row.code, 'label_ar', v_row.label_ar,
                            'label_en', v_row.label_en, 'color_hex', v_row.color_hex);
end $function$;

-- L75 (X-b5566a4f0a): suspended or locked stores cannot accept, revise or cancel service orders.
CREATE OR REPLACE FUNCTION public.fn_vendor_service_feedback(p_number text, p_action text, p_note text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_order public.service_orders%rowtype;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_order from public.service_orders where number = p_number and vendor_id = public.own_vendor_id() for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_order.status <> 'delivered' then return jsonb_build_object('ok', false, 'reason', 'not_delivered'); end if;
  if p_action = 'accept' then
    update public.service_orders set status = 'completed', completed_at = now(), updated_at = now() where id = v_order.id returning * into v_order;
    perform public.fn_service_event(v_order.id, 'completed', p_note);
  elsif p_action = 'revision' then
    if coalesce(trim(p_note), '') = '' then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
    update public.service_orders set status = 'in_progress', updated_at = now() where id = v_order.id returning * into v_order;
    perform public.fn_service_event(v_order.id, 'revision', p_note);
    perform public.fn_service_notify_admins(v_order, 'طلب تعديل على خدمة', 'Revision requested');
  else
    return jsonb_build_object('ok', false, 'reason', 'bad_action');
  end if;
  return jsonb_build_object('ok', true);
end $function$;

-- L75 (X-b5566a4f0a)
CREATE OR REPLACE FUNCTION public.fn_vendor_mark_service_card(p_number text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  update public.service_orders set payment_method = 'card', updated_at = now()
   where number = p_number and vendor_id = public.own_vendor_id() and status = 'pending_payment';
  return jsonb_build_object('ok', found);
end $function$;

-- L75 (X-b5566a4f0a)
CREATE OR REPLACE FUNCTION public.fn_vendor_cancel_service_order(p_number text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_order public.service_orders%rowtype;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  update public.service_orders set status = 'cancelled', updated_at = now()
   where number = p_number and vendor_id = public.own_vendor_id() and status in ('pending_payment', 'awaiting_quote')
  returning * into v_order;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_cancellable'); end if;
  perform public.fn_service_event(v_order.id, 'cancelled');
  return jsonb_build_object('ok', true);
end $function$;

-- L79 (F-68ef8f9c22): both current national ID sides must be present and verified.
CREATE OR REPLACE FUNCTION public.fn_vendor_id_verified(p_vendor uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  select count(*) >= 2 and coalesce(bool_and(status = 'verified'), false)
  from public.fn_vendor_current_id(p_vendor);
$function$;

-- L79 (F-68ef8f9c22): approval requires both current national ID sides (fn_guard_vendor_review_transition
-- and fn_vendor_current_id already use fn_vendor_id_verified and its two-side selection).
CREATE OR REPLACE FUNCTION public.fn_admin_review_vendor(p_vendor_id uuid, p_decision text, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_vendor public.vendors%rowtype;
  v_before text;
  v_ids uuid[];
  v_reason text := nullif(btrim(p_reason), '');
  v_status text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.review') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve', 'return', 'reject', 'decline') then
    raise exception 'bad_decision';
  end if;
  select * into v_vendor from public.vendors where id = p_vendor_id for update;
  if not found then raise exception 'not_found'; end if;
  v_before := v_vendor.status;
  if v_before <> 'pending' and (v_before <> 'active' or public.fn_vendor_id_verified(p_vendor_id)) then
    raise exception 'not_pending';
  end if;
  if p_decision <> 'approve' and v_reason is null then raise exception 'reason_required'; end if;
  select array_agg(id) into v_ids from (
    select d.id from public.vendor_documents d join public.fn_vendor_current_id(p_vendor_id) c on c.id = d.id
    order by d.id for update of d
  ) locked;
  if p_decision = 'approve' then
    if coalesce(array_length(v_ids, 1), 0) < 2 then raise exception 'national_id_required'; end if;
    if v_before <> 'active' and not exists (
      select 1 from public.legal_acceptances where vendor_id = p_vendor_id and kind = 'seller_agreement'
    ) then raise exception 'seller_agreement_not_accepted'; end if;
    v_status := 'active';
  else
    -- Preserve the former RPC's reject-as-return contract for existing callers.
    v_status := case when p_decision = 'decline' then 'declined' else 'rejected' end;
  end if;

  update public.vendor_documents set
    status = case when v_status = 'active' then 'verified' else 'rejected' end,
    reject_reason = case when v_status <> 'active' then 'other' end,
    review_note = case when v_status <> 'active' then v_reason end,
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = any(v_ids);

  update public.vendors set status = v_status,
    rejection_reason = case when v_status <> 'active' then v_reason end,
    onboarding_step = case when v_status = 'rejected' then 3 else onboarding_step end,
    reviewed_by = auth.uid(), reviewed_at = now(),
    verification_status = case when v_status = 'active' and verification_status = 'grace_expired'
                               then 'unverified' else verification_status end,
    grace_started_at = case when v_status = 'active' then now() end,
    grace_until = case when v_status = 'active' then now() + public.fn_grace_interval(public.fn_vendor_config()) end
  where id = p_vendor_id returning * into v_vendor;

  if v_status = 'active' then perform public.fn_resume_vendor_grace_variants(p_vendor_id); end if;
  perform public.fn_notify(v_vendor.owner_id, case v_status when 'active' then 'vendor.approved'
      when 'declined' then 'vendor.declined' else 'vendor.rejected' end,
    jsonb_build_object('vendor_id', p_vendor_id, 'store_name_ar', v_vendor.store_name_ar,
      'reason', v_vendor.rejection_reason, 'link', case when v_status = 'active' then '/vendor' else '/vendor/onboarding' end));
  perform public.fn_audit('vendor.review', 'vendors', p_vendor_id::text,
    jsonb_build_object('status', v_before),
    jsonb_build_object('status', v_status, 'reason', v_reason, 'grace_until', v_vendor.grace_until));
  return jsonb_build_object('status', v_status, 'grace_until', v_vendor.grace_until);
end $function$;

-- L80 (X-e421d594ce): staff cloning a product needs products.create as well as products.edit;
-- a vendor owner cloning its own product keeps the existing owner path.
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
  -- only its own. Staff cloning for a seller also need products.create.
  if not (public.has_permission('products.edit') and public.has_permission('products.create'))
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

-- L81 (F-896be7f7a2): product-scoped shade options are readable only when their product is public
-- or owned/admin-editable by the caller; catalog managers keep full access.
alter policy attribute_options_read on public.attribute_options
  using (
    (deleted_at is null and (product_id is null
      or public.product_is_public(product_id)
      or public.product_owned_or_admin(product_id)))
    or public.has_catalog('attributes')
  );

alter policy attribute_options_read_anon on public.attribute_options
  using (
    (deleted_at is null and (product_id is null
      or public.product_is_public(product_id)
      or public.product_owned_or_admin(product_id)))
    or public.has_catalog('attributes')
  );

commit;
