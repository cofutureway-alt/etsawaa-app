begin;

-- Monthly product numbers for the Hug administrator home (site and team app).
-- Every number is about merchants' stores only: a person's products are the accepted ones in their merchants'
-- active stores (owner, 2026-12-25). Products in a store that a staff or administrator account owns are never
-- mixed in; they come apart in "own_stores", by site account.
-- "month" and "all" split the products into published, waiting for review and rejected. Drafts are not counted.
-- Products belong to the Cairo day they were created on.
-- "months" of a person: their merchants' accepted products by month, months without any left out. Hug shows it to
-- that person only.
create or replace function public.fn_portal_team_stats(p_day date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with period as (
    select date_trunc('month', p_day::timestamp)::date as month_start,
           (date_trunc('month', p_day::timestamp) - interval '1 month')::date as prev_start,
           (p_day::timestamp - interval '1 month')::date as prev_end
  ),
  every as (
    select p.vendor_id, (p.created_at at time zone 'Africa/Cairo')::date as day, p.status,
           case when o.role in ('staff', 'admin') then v.owner_id end as staff_owner,
           p.status = 'approved' and v.status = 'active' and coalesce(o.role, '') not in ('staff', 'admin') as is_real
    from public.products p
    join public.vendors v on v.id = p.vendor_id
    left join public.profiles o on o.id = v.owner_id
    where p.deleted_at is null and p.created_at < ((p_day + 1)::timestamp at time zone 'Africa/Cairo')
  ),
  added as (
    select vendor_id, day from every where is_real
  ),
  months as (
    select g::date as starts_on
    from period, generate_series(
      greatest(month_start - interval '11 months', (select coalesce(date_trunc('month', min(day)::timestamp), month_start::timestamp) from added)),
      month_start::timestamp, interval '1 month') g
  ),
  per_store as (
    select vendor_id, count(*)::int as products from added group by vendor_id
  ),
  staff as (
    select s.portal_employee_id as staff_key,
           count(*) filter (where a.is_real and a.day >= month_start)::int as products,
           count(*) filter (where a.is_real and a.day between prev_start and prev_end)::int as previous,
           jsonb_build_object(
             'published', count(*) filter (where a.is_real and a.day >= month_start),
             'waiting', count(*) filter (where a.status = 'pending' and a.day >= month_start),
             'rejected', count(*) filter (where a.status = 'rejected' and a.day >= month_start)) as in_month,
           jsonb_build_object(
             'published', count(*) filter (where a.is_real),
             'waiting', count(*) filter (where a.status = 'pending'),
             'rejected', count(*) filter (where a.status = 'rejected')) as in_all
    from every a
    cross join period
    join public.vendor_staff_attribution s on s.vendor_id = a.vendor_id and s.portal_employee_id is not null
    where a.staff_owner is null
    group by s.portal_employee_id
  ),
  staff_months as (
    select s.portal_employee_id as staff_key, to_char(a.day, 'YYYY-MM') as month, count(*)::int as products
    from added a
    join public.vendor_staff_attribution s on s.vendor_id = a.vendor_id and s.portal_employee_id is not null
    group by 1, 2
  ),
  own_stores as (
    select a.staff_owner as site_user_id,
           jsonb_build_object(
             'published', count(*) filter (where a.status = 'approved' and a.day >= month_start),
             'waiting', count(*) filter (where a.status = 'pending' and a.day >= month_start),
             'rejected', count(*) filter (where a.status = 'rejected' and a.day >= month_start)) as in_month,
           jsonb_build_object(
             'published', count(*) filter (where a.status = 'approved'),
             'waiting', count(*) filter (where a.status = 'pending'),
             'rejected', count(*) filter (where a.status = 'rejected')) as in_all
    from every a, period
    where a.staff_owner is not null and a.status <> 'draft'
    group by a.staff_owner
  )
  select jsonb_build_object(
    'as_of', to_char(p_day, 'YYYY-MM-DD'),
    'totals', jsonb_build_object(
      'products', (select count(*) from added), 'waiting', (select count(*) from every where status = 'pending' and staff_owner is null)),
    'months', (select jsonb_agg(jsonb_build_object('month', to_char(m.starts_on, 'YYYY-MM'), 'products',
        (select count(*) from added a where a.day >= m.starts_on and a.day < (m.starts_on + interval '1 month')::date)
      ) order by m.starts_on) from months m),
    'previous_same_days', jsonb_build_object('products',
      (select count(*) from added a, period where a.day between prev_start and prev_end)),
    'stores', coalesce((select jsonb_agg(jsonb_build_object(
        'store_id', t.id, 'name_ar', t.store_name_ar, 'name_en', t.store_name_en, 'products', t.products
      ) order by t.products desc, t.id)
      from (select v.id, v.store_name_ar, v.store_name_en, ps.products
            from per_store ps join public.vendors v on v.id = ps.vendor_id
            order by ps.products desc, v.id limit 20) t), '[]'::jsonb),
    'stores_count', (select count(*) from per_store),
    'staff', coalesce((select jsonb_agg(jsonb_build_object(
        'staff_key', staff_key, 'products', products, 'previous', previous, 'waiting', in_month -> 'waiting', 'month', in_month, 'all', in_all,
        'months', coalesce((select jsonb_agg(jsonb_build_object('month', m.month, 'products', m.products) order by m.month)
          from staff_months m where m.staff_key = staff.staff_key), '[]'::jsonb)
      ) order by products desc, staff_key) from staff), '[]'::jsonb),
    'own_stores', coalesce((select jsonb_agg(jsonb_build_object(
        'site_user_id', site_user_id, 'month', in_month, 'all', in_all) order by site_user_id) from own_stores), '[]'::jsonb)
  )
$$;
revoke all on function public.fn_portal_team_stats(date) from public, anon, authenticated;
grant execute on function public.fn_portal_team_stats(date) to service_role;

commit;
