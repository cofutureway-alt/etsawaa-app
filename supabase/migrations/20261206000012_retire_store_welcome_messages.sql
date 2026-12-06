begin;

-- Preserve the stored messages and request history while retiring edits.
revoke update (welcome_msg_ar, welcome_msg_en) on public.vendors from authenticated;

-- Exclude retired fields from new requests and the application of old requests.
create or replace function public.fn_store_review_fields()
returns text[] language sql immutable as $$
  select array['store_name_ar', 'store_name_en', 'short_desc_ar', 'short_desc_en',
               'logo_path', 'banner_path', 'category_ids', 'first_name', 'last_name', 'phone',
               'governorate_id', 'area_id', 'address1', 'address2', 'postal_code', 'socials']
$$;

CREATE OR REPLACE FUNCTION public.fn_vendor_onboard(p_data jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user        uuid := auth.uid();
  v_vendor      public.vendors%rowtype;
  v_config      jsonb := public.fn_vendor_config();
  v_cat         uuid;
  v_area_ok     boolean;
  v_was_pending boolean;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  if coalesce(v_config ->> 'registration_enabled', 'true') <> 'true' then
    raise exception 'vendor registration is disabled';
  end if;

  -- required server-side validation (V-03/V-04/V-08)
  if coalesce(p_data ->> 'store_name_ar', '') = '' or coalesce(p_data ->> 'store_name_en', '') = '' then
    raise exception 'store name (ar+en) is required';
  end if;
  if jsonb_array_length(coalesce(p_data -> 'category_ids', '[]'::jsonb)) = 0 then
    raise exception 'at least one store category is required';
  end if;
  for v_cat in select jsonb_array_elements_text(p_data -> 'category_ids')::uuid loop
    if not exists (select 1 from public.categories c where c.id = v_cat and c.is_active and c.deleted_at is null) then
      raise exception 'invalid store category %', v_cat;
    end if;
  end loop;
  if coalesce(p_data ->> 'governorate_id', '') = '' or coalesce(p_data ->> 'area_id', '') = '' then
    raise exception 'governorate and area are required';
  end if;
  select exists (
    select 1 from public.areas
    where id = (p_data ->> 'area_id')::bigint
      and governorate_id = (p_data ->> 'governorate_id')::smallint
  ) into v_area_ok;
  if not v_area_ok then
    raise exception 'area does not belong to the selected governorate';
  end if;
  if coalesce(p_data ->> 'terms_version', '') <> coalesce(v_config ->> 'terms_version', '1.0')
     or coalesce(p_data ->> 'terms_signature', '') = '' then
    raise exception 'terms acceptance with typed signature is required';
  end if;

  select * into v_vendor from public.vendors where owner_id = v_user for update;
  if v_vendor.id is null or v_vendor.status not in ('draft', 'pending', 'rejected') then
    raise exception 'onboarding_locked' using errcode = '42501';
  end if;
  if not coalesce((select bool_and(status <> 'rejected') from public.fn_vendor_current_id(v_vendor.id)), false) then
    raise exception 'national_id_required';
  end if;
  v_was_pending := v_vendor.status = 'pending';

  update public.vendors set
    slug = case when p_data ? 'slug' and coalesce(p_data ->> 'slug', '') <> '' then public.fn_vendor_slug(p_data ->> 'slug') else v_vendor.slug end,
    store_name_ar = p_data ->> 'store_name_ar',
    store_name_en = p_data ->> 'store_name_en',
    short_desc_ar = coalesce(p_data ->> 'short_desc_ar', ''),
    short_desc_en = coalesce(p_data ->> 'short_desc_en', ''),
    logo_path = nullif(p_data ->> 'logo_path', ''),
    banner_path = nullif(p_data ->> 'banner_path', ''),
    category_ids = (select coalesce(array_agg(value::uuid), '{}'::uuid[]) from jsonb_array_elements_text(p_data -> 'category_ids') value),
    first_name = coalesce(p_data ->> 'first_name', ''),
    last_name = coalesce(p_data ->> 'last_name', ''),
    phone = nullif(p_data ->> 'phone', ''),
    governorate_id = (p_data ->> 'governorate_id')::smallint,
    area_id = (p_data ->> 'area_id')::bigint,
    address1 = coalesce(p_data ->> 'address1', ''),
    address2 = coalesce(p_data ->> 'address2', ''),
    postal_code = coalesce(p_data ->> 'postal_code', ''),
    socials = coalesce(p_data -> 'socials', '{}'::jsonb),
    status = 'pending',
    rejection_reason = case when v_vendor.status = 'rejected' then null else v_vendor.rejection_reason end,
    submitted_at = case when v_vendor.status in ('draft', 'rejected') then now() else v_vendor.submitted_at end,
    terms_version = p_data ->> 'terms_version',
    terms_accepted_at = now(),
    terms_signature = p_data ->> 'terms_signature',
    level_id = coalesce(v_vendor.level_id, (select id from public.vendor_levels where min_successful_orders = 0 order by sort, id limit 1)),
    onboarding_step = 5
  where id = v_vendor.id
  returning * into v_vendor;
  -- owner membership (idempotent)
  insert into public.store_members (vendor_id, user_id, role)
  values (v_vendor.id, v_user, 'owner')
  on conflict (vendor_id, user_id) do update set role = 'owner';

  update public.profiles set role = 'vendor' where id = v_user and role = 'customer';

  if not v_was_pending then
    insert into public.notifications (user_id, type, payload)
    select p.id, 'vendor.submitted', jsonb_build_object(
      'vendor_id', v_vendor.id, 'store_name_ar', v_vendor.store_name_ar, 'store_name_en', v_vendor.store_name_en,
      'status', 'pending', 'link', '/admin/vendors/' || v_vendor.id,
      'review_fanout_done', '1', 'fanout', case when p.role = 'staff' then '1' else '0' end
    )
    from public.profiles p
    where p.status <> 'blocked' and (p.role = 'admin' or
      (p.role = 'staff' and public.fn_user_has_permission(p.id, 'vendors.review')));

    perform public.fn_audit('vendor.onboard', 'vendors', v_vendor.id::text, null, jsonb_build_object('status', 'pending'));
  end if;

  return jsonb_build_object('vendor_id', v_vendor.id, 'slug', v_vendor.slug, 'status', 'pending', 'grace_until', null);
end $$;

CREATE OR REPLACE FUNCTION public.fn_vendor_autosave(p_step smallint, p_data jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user   uuid := auth.uid();
  v_vendor public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  if p_step not between 1 and 6 then
    raise exception 'invalid onboarding step';
  end if;

  select * into v_vendor from public.vendors where owner_id = v_user for update;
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
    terms_signature = case when v_vendor.status in ('draft', 'rejected') and p_data ? 'terms_signature'
                           then nullif(p_data ->> 'terms_signature', '') else v_vendor.terms_signature end,
    onboarding_step = greatest(p_step, 1)
  where id = v_vendor.id
  returning * into v_vendor;

  return jsonb_build_object('vendor_id', v_vendor.id, 'step', v_vendor.onboarding_step, 'slug', v_vendor.slug);
end $$;

commit;
