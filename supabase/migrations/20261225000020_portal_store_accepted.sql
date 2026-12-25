begin;

-- Owner rule (2026-12-25): a merchant can be marked as joined in Hug only after the store's registration
-- and ID card were accepted here (the business verification is not needed). The site tells Hug which stores are.
create function private.vendor_accepted(p_vendor uuid, p_status text) returns boolean
language sql stable set search_path = '' as $$
  select p_status = 'active' and public.fn_vendor_id_verified(p_vendor);
$$;
revoke all on function private.vendor_accepted(uuid, text) from public, anon, authenticated;
grant execute on function private.vendor_accepted(uuid, text), public.fn_vendor_id_verified(uuid), public.fn_vendor_current_id(uuid) to service_role;

-- "accepted" beside what the server already sends to Hug
create or replace function public.fn_hug_lookup_stores() returns jsonb
language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'slug', v.slug, 'accepted', private.vendor_accepted(v.id, v.status), 'phones', (
    select coalesce(jsonb_agg(distinct right(n.phone, 10)), '[]'::jsonb)
    from (select private.portal_vendor_phone(x) as phone
      from unnest(array[v.phone, v.socials->>'whatsapp', p.phone, p.phone_alternate]) x) n
    where n.phone is not null))), '[]'::jsonb)
  from public.vendors v left join public.profiles p on p.id = v.owner_id;
$$;

-- Hug's store search, with the same answer (a new result column needs a new function)
drop function public.fn_portal_store_search(text, text, uuid, text);
create function public.fn_portal_store_search(p_query text, p_phone text, p_vendor_id uuid, p_slug text)
returns table(id uuid, slug text, name_ar text, name_en text, logo_path text, phone_last_four text, status text, accepted boolean)
language sql stable set search_path = '' as $$
  with criteria as (
    select trim(p_query) as term,
      replace(replace(replace(trim(p_query), chr(92), chr(92) || chr(92)), '%', chr(92) || '%'), '_', chr(92) || '_') as literal
  ), found as (
    select v.id, v.slug, v.store_name_ar, v.store_name_en, v.logo_path, v.phone, v.status, case
      when lower(v.slug) = lower(ltrim(c.term, '@')) then 0
      when p_phone is not null and private.portal_vendor_phone(v.phone) = p_phone then 1
      when v.store_name_ar ilike c.literal || '%' or v.store_name_en ilike c.literal || '%' then 2
      else 3
    end as rank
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
    order by rank, v.slug, v.id
    limit 10
  )
  select f.id, f.slug, f.store_name_ar, f.store_name_en, f.logo_path,
    nullif(right(regexp_replace(translate(f.phone, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9]', '', 'g'), 4), ''),
    f.status, private.vendor_accepted(f.id, f.status)
  from found f order by f.rank, f.slug, f.id;
$$;
revoke all on function public.fn_portal_store_search(text, text, uuid, text) from public, anon, authenticated;
grant execute on function public.fn_portal_store_search(text, text, uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
