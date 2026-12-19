begin;

-- Private 2 (owner 2026-12-19), item 25: the admin product list filters by total stock
-- (out of stock / 1 / 2 / 3 / more than 3). Stock = sum of the product's live variants,
-- the same number the list shows. SECURITY INVOKER: the caller's RLS still decides
-- which products it may read. Used as a PostgREST table source so the list keeps its
-- embeds, filters, ordering and counts.
create or replace function public.fn_admin_products_by_stock(p_bucket text)
returns setof public.products
language sql
stable
security invoker
set search_path = public
as $$
  select p.*
  from public.products p
  join lateral (
    select count(*) as n, coalesce(sum(v.stock), 0) as stock
    from public.variants v
    where v.product_id = p.id and v.deleted_at is null
  ) s on s.n > 0
  where case p_bucket
    when 'out' then s.stock <= 0
    when '1' then s.stock = 1
    when '2' then s.stock = 2
    when '3' then s.stock = 3
    when 'gt3' then s.stock > 3
    else false
  end
$$;
revoke all on function public.fn_admin_products_by_stock(text) from public, anon;
grant execute on function public.fn_admin_products_by_stock(text) to authenticated, service_role;

-- Private 2, item 29: "today's activity" per staff member, read by the Hug staff portal
-- through POST /api/portal/today-activity (shared secret, service role only).
-- products_added    = products created on the Cairo day (any status, not deleted).
-- products_published = approved products whose published_at falls on that day.
-- Staff = vendor_staff_attribution (the employee who brought the store). Stores
-- without attribution are grouped under staff_key null.
create or replace function public.fn_portal_today_activity(p_day date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with bounds as (
    select (p_day::timestamp at time zone 'Africa/Cairo') as s,
           ((p_day + 1)::timestamp at time zone 'Africa/Cairo') as e
  ),
  per_store as (
    select p.vendor_id,
           count(*) filter (where p.created_at >= b.s and p.created_at < b.e) as added,
           count(*) filter (where p.status = 'approved' and p.published_at >= b.s and p.published_at < b.e) as published
    from public.products p, bounds b
    where p.deleted_at is null
      and ((p.created_at >= b.s and p.created_at < b.e) or (p.published_at >= b.s and p.published_at < b.e))
    group by p.vendor_id
  ),
  rows as (
    select a.portal_employee_id as staff_key,
           a.added_by as site_profile_id,
           coalesce(nullif(trim(a.added_by_name), ''), 'unassigned') as staff_name,
           v.id as store_id, v.slug as store_slug,
           v.store_name_ar, v.store_name_en,
           ps.added, ps.published
    from per_store ps
    join public.vendors v on v.id = ps.vendor_id
    left join public.vendor_staff_attribution a on a.vendor_id = v.id
  ),
  staff as (
    select staff_key, site_profile_id, staff_name,
           sum(added)::int as products_added,
           sum(published)::int as products_published,
           jsonb_agg(jsonb_build_object(
             'store_id', store_id, 'store_slug', store_slug,
             'store_name_ar', store_name_ar, 'store_name_en', store_name_en,
             'products_added', added, 'products_published', published
           ) order by published desc, added desc) as merchants
    from rows
    group by staff_key, site_profile_id, staff_name
  )
  select jsonb_build_object(
    'day', to_char(p_day, 'YYYY-MM-DD'),
    'totals', jsonb_build_object(
      'products_added', coalesce((select sum(added) from rows), 0)::int,
      'products_published', coalesce((select sum(published) from rows), 0)::int,
      'merchants_active', (select count(*) from rows)::int
    ),
    'staff', coalesce((select jsonb_agg(jsonb_build_object(
        'staff_key', staff_key, 'site_profile_id', site_profile_id, 'staff_name', staff_name,
        'products_added', products_added, 'products_published', products_published,
        'merchants', merchants
      ) order by products_published desc, products_added desc) from staff), '[]'::jsonb)
  )
$$;
revoke all on function public.fn_portal_today_activity(date) from public, anon, authenticated;
grant execute on function public.fn_portal_today_activity(date) to service_role;

-- Private 2, item 33: the stores list shows each store's specialty (its chosen
-- categories) and our commission (lowest-highest effective rate over those categories,
-- the same numbers the store's commission editor shows). One call per list page.
create or replace function public.fn_admin_vendor_list_extras(p_ids uuid[])
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare out jsonb;
begin
  if not (public.is_admin() or public.has_permission('users.view') or public.has_permission('vendors.view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if cardinality(coalesce(p_ids, '{}')) > 100 then raise exception 'too_many' using errcode = '22023'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'vendor_id', v.id,
    'specialties', coalesce((
      select jsonb_agg(jsonb_build_object('name_ar', c.name_ar, 'name_en', c.name_en) order by c.sort, c.id)
      from public.categories c where c.id = any (v.category_ids) and c.deleted_at is null), '[]'::jsonb),
    'commission_min', r.lo, 'commission_max', r.hi
  )), '[]'::jsonb) into out
  from public.vendors v
  left join lateral (
    select min(x.rate) lo, max(x.rate) hi from (
      select public.fn_vendor_line_commission(v.id, c.id) rate
      from public.categories c
      where c.depth between 2 and 3 and c.deleted_at is null
        and exists (select 1 from unnest(v.category_ids) root_id where public.fn_category_within(c.id, root_id))
    ) x
  ) r on true
  where v.id = any (p_ids);
  return out;
end $$;
revoke all on function public.fn_admin_vendor_list_extras(uuid[]) from public, anon;
grant execute on function public.fn_admin_vendor_list_extras(uuid[]) to authenticated, service_role;

commit;
