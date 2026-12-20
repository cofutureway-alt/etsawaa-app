begin;

-- Hug "today's activity" (owner 2026-12-20, second pass): each product in the list also
-- carries `image`, the media-bucket path of its first picture (lowest position), so the
-- staff portal can show it through https://etsawaa.com/api/media?path=... Counts unchanged.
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
  day_products as (
    select p.id, p.vendor_id, p.name_ar, p.name_en, p.slug_ar, p.slug_en, p.status,
           p.created_at, p.published_at,
           (p.created_at >= b.s and p.created_at < b.e) as is_added,
           (p.status = 'approved' and p.published_at >= b.s and p.published_at < b.e) as is_published,
           (select m.path from public.product_media m where m.product_id = p.id and m.kind = 'image'
             order by m.position, m.id limit 1) as image
    from public.products p, bounds b
    where p.deleted_at is null
      and ((p.created_at >= b.s and p.created_at < b.e) or (p.published_at >= b.s and p.published_at < b.e))
  ),
  per_store as (
    select vendor_id,
           count(*) filter (where is_added) as added,
           count(*) filter (where is_published) as published,
           (select coalesce(jsonb_agg(jsonb_build_object(
               'id', x.id, 'name_ar', x.name_ar, 'name_en', x.name_en,
               'slug_ar', x.slug_ar, 'slug_en', x.slug_en, 'status', x.status,
               'created_at', x.created_at, 'published_at', x.published_at,
               'added', x.is_added, 'published', x.is_published, 'image', x.image
             ) order by x.created_at desc), '[]'::jsonb)
            from (select * from day_products d2 where d2.vendor_id = d.vendor_id
                  order by d2.created_at desc limit 100) x) as products
    from day_products d
    group by vendor_id
  ),
  rows as (
    select a.portal_employee_id as staff_key,
           a.added_by as site_profile_id,
           coalesce(nullif(trim(a.added_by_name), ''), 'unassigned') as staff_name,
           v.id as store_id, v.slug as store_slug,
           v.store_name_ar, v.store_name_en,
           ps.added, ps.published, ps.products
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
             'products_added', added, 'products_published', published,
             'products', products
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

commit;
