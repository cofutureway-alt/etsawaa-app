-- Vendor onboarding gets a sixth step (2026-11-30): the national ID now has its
-- own step (front + back, told apart by vendor_documents.position 1/2) and the
-- commercial register / tax card move to an optional step after it.

alter table public.vendors drop constraint vendors_onboarding_step_check;
alter table public.vendors add constraint vendors_onboarding_step_check check (onboarding_step between 1 and 6);

CREATE OR REPLACE FUNCTION public.fn_vendor_autosave(p_step smallint, p_data jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_user   uuid := auth.uid();
  v_vendor public.vendors%rowtype;
begin
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  if p_step not between 1 and 6 then
    raise exception 'invalid onboarding step';
  end if;

  select * into v_vendor from public.vendors where owner_id = v_user;
  if v_vendor.id is null then
    -- first autosave creates the draft store (still role=customer until submit)
    if coalesce(p_data ->> 'store_name_ar', '') = '' then
      p_data := p_data || jsonb_build_object('store_name_ar', 'متجر ' || coalesce(p_data ->> 'first_name', ''));
    end if;
    insert into public.vendors (owner_id, slug, store_name_ar, store_name_en, status, onboarding_step)
    values (v_user,
            public.fn_vendor_slug(p_data ->> 'slug'),
            coalesce(p_data ->> 'store_name_ar', ''),
            coalesce(p_data ->> 'store_name_en', ''),
            'draft', p_step)
    returning * into v_vendor;
  end if;

  if v_vendor.status not in ('draft', 'pending', 'rejected') then
    raise exception 'onboarding is locked for stores in status %', v_vendor.status;
  end if;

  update public.vendors set
    slug = case when p_data ? 'slug' and coalesce(p_data ->> 'slug', '') <> '' then public.fn_vendor_slug(p_data ->> 'slug') else v_vendor.slug end,
    store_name_ar = coalesce(nullif(p_data ->> 'store_name_ar', ''), v_vendor.store_name_ar),
    store_name_en = coalesce(nullif(p_data ->> 'store_name_en', ''), v_vendor.store_name_en),
    short_desc_ar = coalesce(p_data ->> 'short_desc_ar', v_vendor.short_desc_ar),
    short_desc_en = coalesce(p_data ->> 'short_desc_en', v_vendor.short_desc_en),
    welcome_msg_ar = coalesce(p_data ->> 'welcome_msg_ar', v_vendor.welcome_msg_ar),
    welcome_msg_en = coalesce(p_data ->> 'welcome_msg_en', v_vendor.welcome_msg_en),
    logo_path = coalesce(nullif(p_data ->> 'logo_path', ''), v_vendor.logo_path),
    banner_path = coalesce(nullif(p_data ->> 'banner_path', ''), v_vendor.banner_path),
    category_ids = case
      when p_data ? 'category_ids'
      then (select coalesce(array_agg(value::uuid), '{}'::uuid[]) from jsonb_array_elements_text(p_data -> 'category_ids') value)
      else v_vendor.category_ids end,
    first_name = coalesce(p_data ->> 'first_name', v_vendor.first_name),
    last_name = coalesce(p_data ->> 'last_name', v_vendor.last_name),
    phone = coalesce(nullif(p_data ->> 'phone', ''), v_vendor.phone),
    governorate_id = coalesce((p_data ->> 'governorate_id')::smallint, v_vendor.governorate_id),
    area_id = coalesce((p_data ->> 'area_id')::bigint, v_vendor.area_id),
    address1 = coalesce(p_data ->> 'address1', v_vendor.address1),
    address2 = coalesce(p_data ->> 'address2', v_vendor.address2),
    postal_code = coalesce(p_data ->> 'postal_code', v_vendor.postal_code),
    socials = case when p_data ? 'socials' then coalesce(p_data -> 'socials', '{}'::jsonb) else v_vendor.socials end,
    onboarding_step = greatest(p_step, 1)
  where id = v_vendor.id
  returning * into v_vendor;

  return jsonb_build_object('vendor_id', v_vendor.id, 'step', v_vendor.onboarding_step, 'slug', v_vendor.slug);
end $function$

;
