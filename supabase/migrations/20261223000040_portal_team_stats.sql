begin;

-- Monthly product numbers for the administrator home screen of the Hug team app.
-- A product counts by the same rule as fn_portal_today_activity: every product that is not deleted,
-- drafts included, on the Cairo day it was created. Staff numbers cover only stores that have a
-- Hug employee; totals, months and stores cover all stores.
create function public.fn_portal_team_stats(p_day date)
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
  added as (
    select p.vendor_id, (p.created_at at time zone 'Africa/Cairo')::date as day
    from public.products p
    where p.deleted_at is null and p.created_at < ((p_day + 1)::timestamp at time zone 'Africa/Cairo')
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
           count(*) filter (where a.day >= month_start)::int as products,
           count(*) filter (where a.day between prev_start and prev_end)::int as previous
    from added a
    cross join period
    join public.vendor_staff_attribution s on s.vendor_id = a.vendor_id and s.portal_employee_id is not null
    group by s.portal_employee_id
  )
  select jsonb_build_object(
    'as_of', to_char(p_day, 'YYYY-MM-DD'),
    'totals', jsonb_build_object('products', (select count(*) from added)),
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
        'staff_key', staff_key, 'products', products, 'previous', previous
      ) order by products desc, staff_key) from staff), '[]'::jsonb)
  )
$$;
revoke all on function public.fn_portal_team_stats(date) from public, anon, authenticated;
grant execute on function public.fn_portal_team_stats(date) to service_role;

commit;
