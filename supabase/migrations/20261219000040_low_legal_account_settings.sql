begin;

-- L61 (X-ec77afc34d): legal acceptance evidence needs legal.manage, not users.view.
-- Keeps the g1 seller-agreement read for vendors.view and own-user reads.
drop policy if exists legal_acceptances_read on public.legal_acceptances;
create policy legal_acceptances_read on public.legal_acceptances for select
  using (
    user_id = auth.uid()
    or (select public.has_permission('legal.manage'))
    or (kind = 'seller_agreement' and (select public.has_permission('vendors.view')))
  );

-- L62 (F-00d395e2e7) / L105 (F-242234337e) / L106 (F-913ecedbbe): the sign-up
-- trigger no longer records terms acceptance from client-writable
-- raw_user_meta_data. The registration server action records it after signUp
-- with server-observed evidence.
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_phone text := nullif(new.raw_user_meta_data ->> 'phone_e164', '');
begin
  if v_phone is not null then
    -- release the number from accounts that never confirmed their email
    update public.profiles p set phone = null, updated_at = now()
     where p.phone = v_phone and p.id <> new.id
       and exists (select 1 from auth.users u where u.id = p.id and u.email_confirmed_at is null);
    -- still held by a confirmed account: create the user without it rather than fail
    if exists (select 1 from public.profiles p where p.phone = v_phone and p.id <> new.id) then
      v_phone := null;
    end if;
  end if;

  insert into public.profiles (id, email, full_name, phone, locale, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    v_phone,
    coalesce(nullif(new.raw_user_meta_data ->> 'locale', ''), 'ar'),
    'customer'
  )
  on conflict (id) do update
    set email     = excluded.email,
        full_name = coalesce(nullif(public.profiles.full_name, ''), excluded.full_name),
        phone     = coalesce(public.profiles.phone, excluded.phone);
  return new;
end $function$
;

-- L63 (F-6b29b6a0a3): vendor order documents are limited to the caller's own vendor rows.
CREATE OR REPLACE FUNCTION public.fn_vendor_orders_page(p_status text DEFAULT NULL::text, p_q text DEFAULT NULL::text, p_page integer DEFAULT 1, p_per_page integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_vendor uuid := public.own_vendor_id();
  v_q text := nullif(lower(btrim(coalesce(p_q, ''))), '');
  v_status text := nullif(btrim(coalesce(p_status, '')), '');
  v_limit int := least(greatest(coalesce(p_per_page, 30), 1), 100);
  v_offset int := (greatest(coalesce(p_page, 1), 1) - 1) * least(greatest(coalesce(p_per_page, 30), 1), 100);
  v_total int;
  v_groups jsonb;
  v_items jsonb;
  v_docs jsonb;
begin
  if v_vendor is null then
    return jsonb_build_object('ok', false, 'reason', 'no_vendor');
  end if;

  -- one pass: filter + sort + page, with the filtered total as a window count
  with page_rows as (
    select g.id, g.status, g.shipping_mode, g.vendor_ship_status, g.items_subtotal_piastres,
           g.discount_piastres, g.commission_piastres, g.shipped_at, g.delivered_at,
           g.cancel_reason, g.created_at,
           o.id as o_id, o.number, o.status as o_status, o.payment_method, o.payment_status,
           o.ship_name, o.total_piastres, o.created_at as o_created_at,
           count(*) over () as total
      from public.order_vendor_groups g
      join public.orders o on o.id = g.order_id
     where g.vendor_id = v_vendor
       and (v_status is null or g.status = v_status)
       and (v_q is null or lower(o.number) like '%' || v_q || '%' or lower(coalesce(o.ship_name, '')) like '%' || v_q || '%')
     order by g.created_at desc
     offset v_offset limit v_limit
  )
  select coalesce(max(total), 0)::int,
         coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'status', status,
           'shipping_mode', shipping_mode, 'vendor_ship_status', vendor_ship_status,
           'items_subtotal_piastres', items_subtotal_piastres,
           'discount_piastres', discount_piastres,
           'commission_piastres', commission_piastres,
           'shipped_at', shipped_at, 'delivered_at', delivered_at,
           'cancel_reason', cancel_reason, 'created_at', created_at,
           'order', jsonb_build_object(
             'id', o_id, 'number', number, 'status', o_status,
             'payment_method', payment_method, 'payment_status', payment_status,
             'ship_name', ship_name, 'total_piastres', total_piastres,
             'created_at', o_created_at)
         ) order by created_at desc), '[]'::jsonb)
    into v_total, v_groups
    from page_rows;
  -- a page past the end still reports the real total
  if v_total = 0 and v_offset > 0 then
    select count(*)::int into v_total
      from public.order_vendor_groups g join public.orders o on o.id = g.order_id
     where g.vendor_id = v_vendor
       and (v_status is null or g.status = v_status)
       and (v_q is null or lower(o.number) like '%' || v_q || '%' or lower(coalesce(o.ship_name, '')) like '%' || v_q || '%');
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', i.id, 'group_id', i.group_id, 'product_name_ar', i.product_name_ar, 'product_name_en', i.product_name_en,
      'option_key', i.option_key, 'option_label_ar', public.fn_option_key_label(i.option_key, 'ar'), 'option_label_en', public.fn_option_key_label(i.option_key, 'en'), 'qty', i.qty, 'line_total_piastres', i.line_total_piastres,
      'coupon_discount_piastres', i.coupon_discount_piastres)), '[]'::jsonb)
    into v_items
    from public.order_items i
   where i.group_id in (select (e->>'id')::uuid from jsonb_array_elements(v_groups) e);

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', d.id, 'order_id', d.order_id, 'doc_type', d.doc_type, 'copies', d.copies, 'created_at', d.created_at)
      order by d.created_at desc), '[]'::jsonb)
    into v_docs
    from public.order_documents d
   where d.order_id in (select (e->'order'->>'id')::uuid from jsonb_array_elements(v_groups) e)
     and d.vendor_id = v_vendor;

  return jsonb_build_object('ok', true, 'total', v_total, 'page', greatest(coalesce(p_page, 1), 1),
    'per_page', v_limit, 'groups', v_groups, 'items', v_items, 'docs', v_docs);
end;
$function$
;

-- L41 (X-0765355811): vendors no longer read request-level refund rows (description,
-- evidence, totals, admin notes). Their own items stay readable through
-- refund_items_select_reader / fn_refund_item_mine.
drop policy if exists refund_requests_select_reader on public.refund_requests;
create policy refund_requests_select_reader on public.refund_requests for select to authenticated
  using (
    (select public.has_permission('refunds.view'))
    or (select public.has_permission('orders.view'))
    or (user_id = auth.uid())
  );

-- L39 (X-9d25c78ff0): portal_url and portal labels move to the non-public
-- site.portal key; settings.general may write it like site.general.
CREATE OR REPLACE FUNCTION public.fn_can_write_setting(p_key text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  SELECT public.is_admin() OR CASE
    WHEN p_key IN ('site.general', 'settings.design', 'media', 'site.portal')
      THEN public.has_permission('settings.general')
    WHEN p_key IN ('vendors', 'verification', 'wallet', 'pickup', 'returns',
                   'packaging', 'shipping_rules', 'site.social', 'site.contact')
      THEN public.has_permission('settings.sections')
    WHEN p_key = 'documents' THEN public.has_permission('settings.documents')
    ELSE false
  END;
$function$
;

-- L39 (X-9d25c78ff0): only admins and staff can read the non-public site.portal key.
drop policy if exists settings_read_portal_team on public.settings;
create policy settings_read_portal_team on public.settings for select to authenticated
  using (
    key = 'site.portal'
    and (
      (select public.is_admin())
      or exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.role = 'staff' and p.status <> 'blocked'
      )
    )
  );

-- L39 (X-9d25c78ff0): move existing portal fields out of the publicly readable
-- site.general row without touching its other keys.
insert into public.settings (key, value)
select 'site.portal',
       jsonb_strip_nulls(jsonb_build_object(
         'portal_url', value -> 'portal_url',
         'portal_label_ar', value -> 'portal_label_ar',
         'portal_label_en', value -> 'portal_label_en'))
  from public.settings
 where key = 'site.general'
   and (value ? 'portal_url' or value ? 'portal_label_ar' or value ? 'portal_label_en')
on conflict (key) do update set value = excluded.value;

update public.settings
   set value = value - 'portal_url' - 'portal_label_ar' - 'portal_label_en'
 where key = 'site.general'
   and (value ? 'portal_url' or value ? 'portal_label_ar' or value ? 'portal_label_en');

commit;
