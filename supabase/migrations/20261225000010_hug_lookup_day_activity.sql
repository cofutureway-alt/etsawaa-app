begin;

-- Owner request (2026-12-25)
-- 1) every store is looked up in Hug (public.site_merchant_lookup there) and the answer is kept here,
--    so the stores page shows "found in Hug under <employee>" before the merchant has joined.
-- 2) a day filter on the stores and products pages: how many were added that day, and by which employee.

-- One row per checked store; business_id null = looked up and not found. Written by the server only.
create table public.vendor_hug_matches (
  vendor_id uuid primary key references public.vendors(id) on delete cascade,
  match text check (match in ('link', 'phone')),
  business_id uuid,
  business_name text,
  status text,
  hidden boolean not null default false,
  employee_id uuid,
  employee_name text,
  others text[] not null default '{}',
  checked_at timestamptz not null default now()
);
alter table public.vendor_hug_matches enable row level security;
revoke all on public.vendor_hug_matches from public, anon, authenticated;
grant select on public.vendor_hug_matches to authenticated;
grant all on public.vendor_hug_matches to service_role;
create policy vendor_hug_matches_read on public.vendor_hug_matches for select to authenticated
  using ((select public.has_permission('vendors.view')));

-- What the server sends to Hug: store ID, slug and the store's and owner's mobile numbers (last 10 digits).
create function public.fn_hug_lookup_stores() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'slug', v.slug, 'phones', (
    select coalesce(jsonb_agg(distinct right(n.phone, 10)), '[]'::jsonb)
    from (select private.portal_vendor_phone(x) as phone
      from unnest(array[v.phone, v.socials->>'whatsapp', p.phone, p.phone_alternate]) x) n
    where n.phone is not null))), '[]'::jsonb)
  from public.vendors v left join public.profiles p on p.id = v.owner_id;
$$;
revoke all on function public.fn_hug_lookup_stores() from public, anon, authenticated;
grant execute on function public.fn_hug_lookup_stores() to service_role;

-- Save one complete answer. A merchant that is hidden from employees in Hug is shown but not assigned;
-- a store already assigned to that employee stays theirs when the merchant is hidden later.
create function public.fn_sync_hug_matches(p_checked uuid[], p_matches jsonb) returns integer
language plpgsql set search_path = '' as $$
begin
  -- an empty answer is more likely a fault in Hug than every store being unknown; keep the last copy
  if jsonb_typeof(p_matches) is distinct from 'array' or jsonb_array_length(p_matches) = 0 then return 0; end if;
  perform pg_advisory_xact_lock(hashtext('hug-merchant-matches'));
  insert into public.vendor_hug_matches as t
    (vendor_id, match, business_id, business_name, status, hidden, employee_id, employee_name, others, checked_at)
  select v.id, m.match, m.business_id, m.business_name, m.status, coalesce(m.hidden, false), m.employee_id, m.employee_name,
    coalesce(m.others, '{}'), now()
  from public.vendors v
  left join jsonb_to_recordset(p_matches) as m(vendor_id uuid, match text, business_id uuid, business_name text, status text,
    hidden boolean, employee_id uuid, employee_name text, others text[]) on m.vendor_id = v.id
  where v.id = any (p_checked)
  on conflict (vendor_id) do update set match = excluded.match, business_id = excluded.business_id,
    business_name = excluded.business_name, status = excluded.status, hidden = excluded.hidden,
    employee_id = excluded.employee_id, employee_name = excluded.employee_name, others = excluded.others,
    checked_at = excluded.checked_at;
  return public.fn_sync_portal_staff_attribution((
    select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(p_matches) x
    where (x->>'assigned')::boolean or exists (
      select 1 from public.vendor_staff_attribution a
      where a.vendor_id = (x->>'vendor_id')::uuid and a.portal_employee_id = (x->>'employee_id')::uuid)));
end $$;
revoke all on function public.fn_sync_hug_matches(uuid[], jsonb) from public, anon, authenticated;
grant execute on function public.fn_sync_hug_matches(uuid[], jsonb) to service_role;

-- Stores or products added on one Cairo day, in total and per employee (the employee behind the store).
-- Products follow the Hug rule (fn_portal_today_activity): drafts count, deleted products do not.
-- Working employees with nothing that day are listed with 0; blocked ones only when they have a number.
create function public.fn_admin_day_activity(p_kind text, p_day date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_from timestamptz := p_day::timestamp at time zone 'Africa/Cairo';
  v_to timestamptz := (p_day + 1)::timestamp at time zone 'Africa/Cairo';
begin
  if p_kind not in ('vendors', 'products') or p_day is null then raise exception 'bad_input' using errcode = '22023'; end if;
  if not public.has_permission(p_kind || '.view') then raise exception 'forbidden' using errcode = '42501'; end if;
  return (
    with added as (
      select v.id as vendor_id, false as draft from public.vendors v
      where p_kind = 'vendors' and v.created_at >= v_from and v.created_at < v_to
      union all
      select p.vendor_id, p.status = 'draft' from public.products p
      where p_kind = 'products' and p.deleted_at is null and p.created_at >= v_from and p.created_at < v_to
    ), counted as (
      select a.portal_employee_id as key, max(a.added_by_name) as name, count(*)::int as n
      from added d left join public.vendor_staff_attribution a on a.vendor_id = d.vendor_id
      group by a.portal_employee_id
    ), staff as (
      select coalesce(c.key, l.portal_employee_id) as key, coalesce(l.portal_name, c.name) as name,
        pr.avatar_url as avatar, coalesce(c.n, 0) as n
      from (select * from counted where key is not null) c
      full join public.staff_portal_links l on l.portal_employee_id = c.key
      left join public.profiles pr on pr.id = l.user_id
      where c.key is not null or (pr.status = 'active' and l.portal_role in ('employee', 'team_leader'))
    )
    select jsonb_build_object(
      'day', to_char(p_day, 'YYYY-MM-DD'),
      'total', (select count(*) from added),
      'drafts', (select count(*) from added where draft),
      'unassigned', coalesce((select n from counted where key is null), 0),
      'staff', case when public.has_permission('vendors.view') then coalesce((select jsonb_agg(jsonb_build_object(
        'key', key, 'name', name, 'avatar', avatar, 'count', n) order by n desc, name) from staff), '[]'::jsonb) else '[]'::jsonb end));
end $$;
revoke all on function public.fn_admin_day_activity(text, date) from public, anon;
grant execute on function public.fn_admin_day_activity(text, date) to authenticated, service_role;

-- The stores list gains two filters: day (YYYY-MM-DD, Cairo) and staff (Hug employee ID, or "none").
CREATE OR REPLACE FUNCTION public.fn_admin_vendor_directory(p_filters jsonb DEFAULT '{}'::jsonb, p_page integer DEFAULT 1, p_export boolean DEFAULT false, p_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  v_day date := nullif(p_filters->>'day', '')::date;
  v_staff text := coalesce(p_filters->>'staff', '');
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
          and (v_day is null or (b.created_at >= v_day::timestamp at time zone 'Africa/Cairo'
            and b.created_at < (v_day + 1)::timestamp at time zone 'Africa/Cairo'))
          and (v_staff = '' or (v_staff = 'none') = not exists (select 1 from public.vendor_staff_attribution a
            where a.vendor_id = b.id and a.portal_employee_id is not null
              and (v_staff = 'none' or a.portal_employee_id::text = v_staff)))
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
      select jsonb_build_object('all', count(*), 'review', count(*) filter (where status = 'pending' or legacy_id), 'legacy', count(*) filter (where legacy_id),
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
end $function$;

commit;
