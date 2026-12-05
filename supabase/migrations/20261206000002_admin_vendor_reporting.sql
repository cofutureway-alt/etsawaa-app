begin;

update public.roles set permissions = coalesce(permissions, '[]'::jsonb) || '["vendors.finance"]'::jsonb
where slug = 'role_e6608e8dbb' and not coalesce(permissions, '[]'::jsonb) ? 'vendors.finance';

create function public.fn_can_view_vendor_finance()
returns boolean language sql stable security definer set search_path = public as $$
  select public.has_permission('vendors.finance') and exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.status <> 'blocked'
    and (p.role = 'admin' or (p.role = 'staff' and p.staff_role = 'role_e6608e8dbb'))
  );
$$;
revoke all on function public.fn_can_view_vendor_finance() from public, anon;
grant execute on function public.fn_can_view_vendor_finance() to authenticated;

create function public.fn_admin_vendor_directory(p_filters jsonb default '{}', p_page int default 1,
  p_export boolean default false, p_ids uuid[] default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_finance boolean := public.fn_can_view_vendor_finance();
  v_stage text := coalesce(p_filters->>'stage', '');
  v_verify text := coalesce(p_filters->>'verify', '');
  v_gov text := coalesce(p_filters->>'gov', '');
  v_q text := lower(btrim(coalesce(p_filters->>'q', '')));
  v_digits text := translate(v_q, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_phone text := case when v_digits ~ '^[+0-9 ()-]+$' and length(regexp_replace(v_digits, '[^0-9]', '', 'g')) between 10 and 14
    then right(regexp_replace(v_digits, '[^0-9]', '', 'g'), 10) end;
  v_activity text := coalesce(p_filters->>'activity', '');
  v_sort text := coalesce(p_filters->>'sort', 'new');
begin
  if not public.has_permission('vendors.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  if not v_finance then
    if v_sort in ('sales', 'commission', 'orders') then v_sort := 'new'; end if;
    if v_activity = 'sales' then v_activity := ''; end if;
  end if;
  return (
    with product_totals as (
      select vendor_id, count(*) filter (where status = 'approved') as published,
        count(*) filter (where status = 'draft') as drafts,
        count(*) filter (where status = 'pending') as pending_products
      from public.products where deleted_at is null group by vendor_id
    ), order_totals as (
      select vendor_id, count(*) as orders,
        sum(items_subtotal_piastres - discount_piastres) as sales, sum(commission_piastres) as commission
      from public.order_vendor_groups where v_finance and status <> 'cancelled' group by vendor_id
    ), documents as (
      select distinct on (vendor_id, type) vendor_id, type, status
      from public.vendor_documents where type in ('commercial_register', 'tax_card')
      order by vendor_id, type, created_at desc, id desc
    ), business as (
      select vendor_id, count(*) as uploaded, count(*) filter (where status = 'pending') as pending_documents
      from documents group by vendor_id
    ), base as materialized (
      select v.id, v.store_name_ar, v.store_name_en, v.slug, v.status, v.verification_status, v.created_at,
        v.submitted_at, v.onboarding_step, v.grace_started_at, v.grace_until, v.logo_path, v.hidden_from_listings,
        v.owner_id, p.email as owner_email, coalesce(nullif(v.phone, ''), p.phone) as owner_phone,
        p.phone as account_phone, v.governorate_id, g.name_ar as governorate_ar, g.name_en as governorate_en,
        l.name_ar as level_ar, l.name_en as level_en, ids.id_status,
        (v.status = 'active' and ids.id_status is distinct from 'verified') as legacy_id,
        (v.status = 'active' and v.verification_status <> 'grace_expired') as selling,
        coalesce(b.uploaded, 0) as uploaded, coalesce(b.pending_documents, 0) as pending_documents,
        coalesce(t.published, 0) as published, coalesce(t.drafts, 0) as drafts, coalesce(t.pending_products, 0) as pending_products,
        coalesce(o.orders, 0) as orders, coalesce(o.sales, 0) as sales, coalesce(o.commission, 0) as commission
      from public.vendors v left join public.profiles p on p.id = v.owner_id
      left join public.governorates g on g.id = v.governorate_id
      left join public.vendor_levels l on l.id = v.level_id
      left join product_totals t on t.vendor_id = v.id
      left join order_totals o on o.vendor_id = v.id
      left join business b on b.vendor_id = v.id
      cross join lateral (
        select case when count(*) = 0 then 'missing' when bool_and(status = 'verified') then 'verified'
               when bool_or(status = 'rejected') then 'rejected' else 'pending' end as id_status
        from public.fn_vendor_current_id(v.id)
      ) ids
    ), matches as materialized (
      select * from base b where
        (p_export and (p_ids is null or b.id = any(p_ids))) or (not p_export and
          (case v_stage when 'review' then b.status = 'pending' or b.legacy_id when 'active' then b.selling
                        when '' then true else b.status = v_stage end)
          and (case v_verify when 'unverified' then b.verification_status <> 'verified'
                   when 'soon' then b.status in ('active','suspended') and b.verification_status <> 'verified'
                     and b.grace_until > now() and b.grace_until <= now() + interval '30 days'
                   when 'expired' then b.verification_status <> 'verified' and b.grace_until <= now()
                   when '' then true else b.verification_status = v_verify end)
          and (v_gov = '' or b.governorate_id::text = v_gov)
          and (v_q = '' or strpos(lower(concat_ws(' ', b.store_name_ar, b.store_name_en, b.slug, b.governorate_ar,
                   b.governorate_en, b.owner_phone, b.account_phone, b.owner_email)), v_q) > 0
            or (v_phone is not null and v_phone in (
              right(regexp_replace(b.owner_phone, '[^0-9]', '', 'g'), 10),
              right(regexp_replace(b.account_phone, '[^0-9]', '', 'g'), 10))))
          and (case v_activity when 'sales' then b.sales > 0 when 'noprod' then b.published = 0
                                when 'waiting' then b.pending_products > 0 when 'published' then b.published > 0 else true end))
    ), ordered as (
      select *, row_number() over (order by
        case when not p_export and v_sort = 'old' then created_at end asc,
        case when not p_export and v_sort = 'sales' then sales end desc,
        case when not p_export and v_sort = 'commission' then commission end desc,
        case when not p_export and v_sort = 'orders' then orders end desc,
        case when not p_export and v_sort = 'products' then published end desc,
        case when not p_export and v_sort = 'grace' and verification_status <> 'verified' then grace_until end asc nulls last,
        created_at desc, id desc) as row_num
      from matches
    ), totals as (
      select jsonb_build_object('all', count(*), 'review', count(*) filter (where status = 'pending' or legacy_id),
        'active', count(*) filter (where selling), 'draft', count(*) filter (where status = 'draft'),
        'rejected', count(*) filter (where status = 'rejected'), 'suspended', count(*) filter (where status = 'suspended'),
        'declined', count(*) filter (where status = 'declined'), 'published', coalesce(sum(published), 0),
        'drafts', coalesce(sum(drafts), 0), 'pending_products', coalesce(sum(pending_products), 0),
        'recent', count(*) filter (where created_at >= now() - interval '7 days'))
        || case when v_finance then jsonb_build_object('orders', coalesce(sum(orders), 0), 'sales', coalesce(sum(sales), 0),
                 'commission', coalesce(sum(commission), 0)) else '{}'::jsonb end as value
      from base
    )
    select jsonb_build_object('finance', v_finance, 'total', (select count(*) from matches),
      'totals', case when not p_export then (select value from totals) end,
      'rows', coalesce((select jsonb_agg((to_jsonb(o) - 'row_num' - 'account_phone')
              - case when v_finance then array[]::text[] else array['orders','sales','commission'] end order by row_num)
             from ordered o where p_export or row_num between
               (greatest(coalesce(p_page, 1), 1)::bigint - 1) * 25 + 1 and greatest(coalesce(p_page, 1), 1)::bigint * 25), '[]'::jsonb)));
end $$;
revoke all on function public.fn_admin_vendor_directory(jsonb, int, boolean, uuid[]) from public, anon;
grant execute on function public.fn_admin_vendor_directory(jsonb, int, boolean, uuid[]) to authenticated;

create or replace function public.fn_admin_vendor_summary(p_vendor uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_finance boolean := public.fn_can_view_vendor_finance();
  v_result jsonb;
begin
  if not public.has_permission('vendors.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  select jsonb_build_object('finance', v_finance, 'id_verified', public.fn_vendor_id_verified(p_vendor),
    'products', coalesce((select jsonb_object_agg(status, n) from (
      select status, count(*) n from public.products where vendor_id = p_vendor and deleted_at is null group by status
    ) p), '{}'::jsonb),
    'rating_avg', r.avg, 'rating_count', r.cnt,
    'owner', (select jsonb_build_object('email', p.email, 'phone', p.phone, 'full_name', p.full_name)
      from public.vendors v join public.profiles p on p.id = v.owner_id where v.id = p_vendor),
    'timeline', coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at desc) from (
      select id, action, created_at, case when action <> 'vendor.reminder' then after->>'status' end as status,
        after->>'reason' as reason, after->>'grace_until' as grace_until
      from public.audit_logs
      where (entity = 'vendors' and entity_id = p_vendor::text and action in (
        'vendor.onboard', 'vendor.review', 'vendor.verify', 'vendor.grace_changed', 'vendor.grace_expired',
        'vendor.banned', 'vendor.suspended', 'vendor.reinstated', 'vendor.reminder', 'vendor.listings.hidden', 'vendor.listings.unhidden'))
        or (entity = 'vendor_documents' and after->>'vendor_id' = p_vendor::text)
      order by created_at desc, id desc limit 40
    ) h), '[]'::jsonb))
  into v_result
  from (select round(avg(rating)::numeric, 1) as avg, count(*) as cnt
        from public.reviews where vendor_id = p_vendor and status = 'published') r;

  if v_finance then
    v_result := v_result || (
      select jsonb_build_object('orders', coalesce(jsonb_object_agg(status, n), '{}'::jsonb),
        'sales', coalesce(sum(sales), 0), 'commission', coalesce(sum(commission), 0), 'first_order', min(first_order),
        'wallet', (select jsonb_build_object('available_piastres', available_piastres, 'pending_piastres', pending_piastres)
          from public.wallets where vendor_id = p_vendor),
        'recent_orders', coalesce((select jsonb_agg(to_jsonb(g) order by g.created_at desc, g.id desc) from (
          select g.id, g.status, g.items_subtotal_piastres - g.discount_piastres as sales, g.commission_piastres,
            g.created_at, o.number from public.order_vendor_groups g join public.orders o on o.id = g.order_id
          where g.vendor_id = p_vendor order by g.created_at desc, g.id desc limit 10
        ) g), '[]'::jsonb))
      from (select status, count(*) n, min(created_at) first_order,
             sum(items_subtotal_piastres - discount_piastres) filter (where status <> 'cancelled') sales,
             sum(commission_piastres) filter (where status <> 'cancelled') commission
            from public.order_vendor_groups where vendor_id = p_vendor group by status) o
    );
  end if;
  return v_result;
end $$;
revoke all on function public.fn_admin_vendor_summary(uuid) from public, anon;
grant execute on function public.fn_admin_vendor_summary(uuid) to authenticated;

create function public.fn_admin_extend_vendor_grace(p_vendor_ids uuid[], p_days integer)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v record; v_changed int := 0;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.verify') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_days is null or p_days not in (30, 90) or coalesce(cardinality(p_vendor_ids), 0) not between 1 and 100 then
    raise exception 'bad_input';
  end if;
  for v in select id, grace_until from public.vendors where id = any(p_vendor_ids)
    and status in ('active', 'suspended') and verification_status <> 'verified' order by id for update
  loop
    perform public.fn_admin_set_vendor_grace(v.id, greatest(now(), v.grace_until) + make_interval(days => p_days));
    v_changed := v_changed + 1;
  end loop;
  return jsonb_build_object('ok', true, 'changed', v_changed);
end $$;
revoke all on function public.fn_admin_extend_vendor_grace(uuid[], int) from public, anon;
grant execute on function public.fn_admin_extend_vendor_grace(uuid[], int) to authenticated;

-- The triage queue requires admin email even if an older route started off.
-- The normal Messages controls and global email switch still apply afterward.
update public.message_routes set enabled = true, email = true
where event_key = 'vendor.submitted' and audience = 'admin' and (not enabled or not email);

insert into public.email_templates (key, subject_ar, subject_en, html_ar, html_en, variables, audience)
select 'event:' || name, '{{title}}', '{{title}}',
  '<div dir="rtl" lang="ar"><h1>{{title}}</h1><p>{{body}}</p><p><a href="{{link}}">فتح لوحة التاجر</a></p></div>',
  '<div lang="en"><h1>{{title}}</h1><p>{{body}}</p><p><a href="{{link}}">Open seller dashboard</a></p></div>',
  '["title","body","link","name"]'::jsonb, 'vendor'
from (values ('vendor.declined'), ('vendor.reminder_completion'), ('vendor.reminder_verification'), ('verification.grace_reminder')) events(name)
on conflict (key) do nothing;

-- User profiles link to the same stores and must apply the same finance gate.
create or replace function public.fn_admin_vendor_overview(p_vendor uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
  v_delivered integer; v_cancelled integer; v_open integer; v_total integer;
begin
  if not public.has_permission('vendors.view') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if not public.fn_can_view_vendor_finance() then
    return jsonb_build_object('ok', true,
      'products', (select jsonb_build_object(
        'approved', count(*) filter (where status = 'approved'), 'pending', count(*) filter (where status = 'pending'),
        'draft', count(*) filter (where status = 'draft'), 'rejected', count(*) filter (where status = 'rejected'))
        from public.products where vendor_id = p_vendor and deleted_at is null),
      'rating', (select jsonb_build_object('avg', round(avg(rating)::numeric, 1), 'count', count(*))
        from public.reviews where vendor_id = p_vendor and status = 'published'));
  end if;
  select count(*) filter (where status = 'delivered'),
         count(*) filter (where status = 'cancelled'),
         count(*) filter (where status not in ('delivered', 'cancelled')),
         count(*)
    into v_delivered, v_cancelled, v_open, v_total
    from public.order_vendor_groups where vendor_id = p_vendor;
  return jsonb_build_object(
    'ok', true,
    'orders', jsonb_build_object('total', v_total, 'completed', v_delivered, 'cancelled', v_cancelled, 'pending', v_open),
    -- share of finished orders that were delivered (open orders don't count yet)
    'delivery_rate', case when v_delivered + v_cancelled = 0 then null
                          else round(100.0 * v_delivered / (v_delivered + v_cancelled), 1) end,
    'gross_sales_piastres', (select coalesce(sum(items_subtotal_piastres - discount_piastres), 0)
                               from public.order_vendor_groups where vendor_id = p_vendor and status = 'delivered'),
    'commission_piastres', (select coalesce(-sum(amount_piastres), 0) from public.wallet_transactions
                              where vendor_id = p_vendor and type = 'commission'),
    'earnings_piastres', (select coalesce(sum(amount_piastres), 0) from public.wallet_transactions
                            where vendor_id = p_vendor and type = 'earning'),
    'penalties_piastres', (select coalesce(-sum(amount_piastres), 0) from public.wallet_transactions
                             where vendor_id = p_vendor and type = 'penalty'),
    'withdrawn_piastres', (select coalesce(sum(amount_piastres), 0) from public.withdrawal_requests
                             where vendor_id = p_vendor and status = 'approved'),
    'withdrawals_pending_piastres', (select coalesce(sum(amount_piastres), 0) from public.withdrawal_requests
                                       where vendor_id = p_vendor and status = 'pending'),
    'wallet', (select jsonb_build_object('available', available_piastres, 'pending', pending_piastres)
                 from public.wallets where vendor_id = p_vendor),
    'by_type', (select coalesce(jsonb_object_agg(type, total), '{}'::jsonb) from (
                  select type, sum(amount_piastres) as total from public.wallet_transactions
                   where vendor_id = p_vendor group by type) t),
    'products', (select jsonb_build_object(
                   'approved', count(*) filter (where status = 'approved'),
                   'pending', count(*) filter (where status = 'pending'),
                   'draft', count(*) filter (where status = 'draft'),
                   'rejected', count(*) filter (where status = 'rejected'))
                   from public.products where vendor_id = p_vendor and deleted_at is null),
    'rating', (select jsonb_build_object('avg', round(avg(rating), 1), 'count', count(*))
                 from public.reviews where vendor_id = p_vendor and status = 'published'),
    'returns', (select count(distinct rr.id) from public.refund_requests rr
                  join public.order_vendor_groups g on g.order_id = rr.order_id and g.vendor_id = p_vendor),
    'commission_now', public.fn_vendor_line_commission(p_vendor, null),
    'commission_reduction', public.fn_vendor_commission_reduction(p_vendor));
end
$function$;

commit;
