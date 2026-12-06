begin;

create schema if not exists private;
grant usage on schema private to service_role;

-- Compare the same Egyptian mobile number across legacy storage formats.
create function private.portal_vendor_phone(p_phone text) returns text
language sql immutable strict set search_path = '' as $$
  select case
    when digits ~ '^00201[0125][0-9]{8}$' then '+' || substr(digits, 3)
    when digits ~ '^201[0125][0-9]{8}$' then '+' || digits
    when digits ~ '^01[0125][0-9]{8}$' then '+2' || digits
    when digits ~ '^1[0125][0-9]{8}$' then '+20' || digits
  end
  from (select regexp_replace(translate(p_phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g') as digits) n;
$$;
revoke all on function private.portal_vendor_phone(text) from public, anon;
-- Vendor updates also evaluate this pure function when maintaining the index.
grant execute on function private.portal_vendor_phone(text) to authenticated, service_role;

create index vendors_portal_phone_idx on public.vendors (private.portal_vendor_phone(phone));
create index vendors_portal_slug_idx on public.vendors (lower(slug));

create function public.fn_portal_store_search(p_query text, p_phone text, p_vendor_id uuid, p_slug text)
returns table(id uuid, slug text, name_ar text, name_en text, logo_path text, phone_last_four text, status text)
language sql stable set search_path = '' as $$
  with criteria as (
    select trim(p_query) as term,
      replace(replace(replace(trim(p_query), chr(92), chr(92) || chr(92)), '%', chr(92) || '%'), '_', chr(92) || '_') as literal
  )
  select v.id, v.slug, v.store_name_ar, v.store_name_en, v.logo_path,
    nullif(right(regexp_replace(translate(v.phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g'), 4), ''), v.status
  from public.vendors v cross join criteria c
  where case
    when p_vendor_id is not null then v.id = p_vendor_id
    when p_slug is not null then lower(v.slug) = lower(p_slug)
    when length(c.term) between 2 and 100 then
      case when left(c.term, 1) = '@' then v.slug ilike substr(c.literal, 2) || '%'
      else (
        v.slug ilike c.literal || '%' or
        v.store_name_ar ilike '%' || c.literal || '%' or
        v.store_name_en ilike '%' || c.literal || '%' or
        (p_phone is not null and private.portal_vendor_phone(v.phone) = p_phone)
      ) end
    else false
  end
  order by case
    when lower(v.slug) = lower(ltrim(c.term, '@')) then 0
    when p_phone is not null and private.portal_vendor_phone(v.phone) = p_phone then 1
    when v.store_name_ar ilike c.literal || '%' or v.store_name_en ilike c.literal || '%' then 2
    else 3
  end, v.slug, v.id
  limit 10;
$$;
revoke all on function public.fn_portal_store_search(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.fn_portal_store_search(text, text, uuid, text) to service_role;

-- Reconcile the full successful portal response atomically. A store moving to
-- another merchant or losing its link must also lose its old staff attribution.
create function public.fn_sync_portal_staff_attribution(p_stores jsonb) returns integer
language plpgsql set search_path = '' as $$
declare matched integer;
begin
  perform pg_advisory_xact_lock(hashtext('portal-staff-attribution'));
  -- An empty answer is more likely a portal fault than every store losing its link; keep the last copy.
  if jsonb_typeof(p_stores) is distinct from 'array' or jsonb_array_length(p_stores) = 0 then return 0; end if;
  with incoming as (
    select distinct on (v.id) v.id as vendor_id, s.employee_id, s.business_id,
      coalesce(linked_profile.id, reported_profile.id) as added_by,
      s.employee_name, s.onboarded_on
    from jsonb_to_recordset(p_stores) as s(
      vendor_id uuid, slug text, business_id uuid, onboarded_on date,
      employee_id uuid, employee_name text, site_user_id uuid
    )
    join public.vendors v on v.id = s.vendor_id
      or (s.vendor_id is null and lower(v.slug) = lower(trim(s.slug)))
    left join public.staff_portal_links l on l.portal_employee_id = s.employee_id
    left join public.profiles linked_profile on linked_profile.id = l.user_id
    left join public.profiles reported_profile on reported_profile.id = s.site_user_id
    order by v.id, (s.vendor_id is not null) desc, s.onboarded_on asc nulls last, s.business_id
  ),
  saved as (
    insert into public.vendor_staff_attribution
      (vendor_id, portal_employee_id, portal_business_id, added_by, added_by_name, onboarded_on, synced_at)
    select vendor_id, employee_id, business_id, added_by, employee_name, onboarded_on, now()
    from incoming
    on conflict (vendor_id) do update set
      portal_employee_id = excluded.portal_employee_id, portal_business_id = excluded.portal_business_id,
      added_by = excluded.added_by, added_by_name = excluded.added_by_name,
      onboarded_on = excluded.onboarded_on, synced_at = excluded.synced_at
    returning vendor_id
  ),
  removed as (
    delete from public.vendor_staff_attribution a
    where a.portal_business_id is not null
      and not exists (select 1 from incoming i where i.vendor_id = a.vendor_id)
  )
  select count(*) into matched from saved;
  return matched;
end $$;
revoke all on function public.fn_sync_portal_staff_attribution(jsonb) from public, anon, authenticated;
grant execute on function public.fn_sync_portal_staff_attribution(jsonb) to service_role;

commit;
