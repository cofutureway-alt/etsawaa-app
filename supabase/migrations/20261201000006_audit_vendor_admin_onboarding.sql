begin;

-- H-01 / H-02
CREATE OR REPLACE FUNCTION public.fn_admin_edit_vendor(p_id uuid, p_patch jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.has_permission('vendors.edit') THEN RETURN jsonb_build_object('ok', false, 'reason', 'forbidden'); END IF;
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' OR EXISTS (SELECT 1 FROM jsonb_object_keys(p_patch) k WHERE k NOT IN ('socials','featured_permanent','featured_until')) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'bad_patch');
  END IF;
  UPDATE public.vendors SET
    socials = CASE WHEN p_patch ? 'socials' THEN p_patch->'socials' ELSE socials END,
    featured_permanent = CASE WHEN p_patch ? 'featured_permanent' THEN (p_patch->>'featured_permanent')::boolean ELSE featured_permanent END,
    featured_until = CASE WHEN p_patch ? 'featured_until' THEN (p_patch->>'featured_until')::timestamptz ELSE featured_until END
  WHERE id = p_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'reason', 'not_found'); END IF;
  RETURN jsonb_build_object('ok', true);
END $$;
REVOKE ALL ON FUNCTION public.fn_admin_edit_vendor(uuid,jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_admin_edit_vendor(uuid,jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.fn_vendor_onboard(p_data jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user        uuid := auth.uid();
  v_vendor      public.vendors%rowtype;
  v_config      jsonb := public.fn_vendor_config();
  v_new_status  text;
  v_exists      boolean;
  v_cat         uuid;
  v_area_ok     boolean;
  v_grace       interval;
  v_admins      uuid[];
begin
  -- vendor_fixes_20261128: only the national ID blocks initial submission.
  if not exists (
    select 1 from public.vendor_documents d join public.vendors v on v.id = d.vendor_id
    where v.owner_id = auth.uid() and d.type = 'national_id'
  ) then raise exception 'national_id_required'; end if;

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
  v_exists := v_vendor.id is not null;
  if not v_exists or not exists (select 1 from public.vendor_documents d where d.vendor_id = v_vendor.id and d.type = 'national_id') then
    raise exception 'national_id_required';
  end if;

  -- one store per user (belt over the unique index: friendly error)
  if not v_exists then
    v_new_status := case when v_config ->> 'onboarding_mode' = 'direct' then 'active' else 'pending' end;
    insert into public.vendors (
      owner_id, slug, store_name_ar, store_name_en, short_desc_ar, short_desc_en,
      welcome_msg_ar, welcome_msg_en, logo_path, banner_path, category_ids,
      first_name, last_name, phone, governorate_id, area_id, address1, address2, postal_code, socials,
      status, submitted_at, terms_version, terms_accepted_at, terms_signature, onboarding_step, level_id
    ) values (
      v_user,
      public.fn_vendor_slug(p_data ->> 'slug'),
      p_data ->> 'store_name_ar', p_data ->> 'store_name_en',
      coalesce(p_data ->> 'short_desc_ar', ''), coalesce(p_data ->> 'short_desc_en', ''),
      coalesce(p_data ->> 'welcome_msg_ar', ''), coalesce(p_data ->> 'welcome_msg_en', ''),
      nullif(p_data ->> 'logo_path', ''), nullif(p_data ->> 'banner_path', ''),
      (select coalesce(array_agg(value::uuid), '{}'::uuid[]) from jsonb_array_elements_text(p_data -> 'category_ids') value),
      coalesce(p_data ->> 'first_name', ''), coalesce(p_data ->> 'last_name', ''),
      nullif(p_data ->> 'phone', ''),
      (p_data ->> 'governorate_id')::smallint, (p_data ->> 'area_id')::bigint,
      coalesce(p_data ->> 'address1', ''), coalesce(p_data ->> 'address2', ''),
      coalesce(p_data ->> 'postal_code', ''), coalesce(p_data -> 'socials', '{}'::jsonb),
      v_new_status, now(),
      p_data ->> 'terms_version', now(), p_data ->> 'terms_signature',
      5,
      (select id from public.vendor_levels where min_successful_orders = 0 order by sort limit 1)
    ) returning * into v_vendor;
  else
    -- resubmit / re-save: only draft & rejected may (re)enter the approval flow
    if v_vendor.status in ('draft', 'rejected') then
      v_new_status := case when v_config ->> 'onboarding_mode' = 'direct' then 'active' else 'pending' end;
    elsif v_vendor.status = 'pending' then
      v_new_status := 'pending';
    else
      v_new_status := v_vendor.status; -- active/suspended: profile edit only
    end if;
    update public.vendors set
      slug = case when p_data ? 'slug' and coalesce(p_data ->> 'slug', '') <> '' then public.fn_vendor_slug(p_data ->> 'slug') else v_vendor.slug end,
      store_name_ar = p_data ->> 'store_name_ar',
      store_name_en = p_data ->> 'store_name_en',
      short_desc_ar = coalesce(p_data ->> 'short_desc_ar', ''),
      short_desc_en = coalesce(p_data ->> 'short_desc_en', ''),
      welcome_msg_ar = coalesce(p_data ->> 'welcome_msg_ar', ''),
      welcome_msg_en = coalesce(p_data ->> 'welcome_msg_en', ''),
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
      status = v_new_status,
      rejection_reason = case when v_vendor.status = 'rejected' then null else v_vendor.rejection_reason end,
      submitted_at = case when v_vendor.status in ('draft', 'rejected') then now() else v_vendor.submitted_at end,
      terms_version = p_data ->> 'terms_version',
      terms_accepted_at = now(),
      terms_signature = p_data ->> 'terms_signature',
      onboarding_step = 5
    where id = v_vendor.id
    returning * into v_vendor;
  end if;

  -- owner membership (idempotent)
  insert into public.store_members (vendor_id, user_id, role)
  values (v_vendor.id, v_user, 'owner')
  on conflict (vendor_id, user_id) do update set role = 'owner';

  -- grace clock starts at first submission while unverified
  if v_vendor.verification_status = 'unverified' and v_vendor.grace_until is null then
    v_grace := make_interval(
      months => case when v_config ->> 'grace_unit' = 'months' then greatest((v_config ->> 'grace_value')::int, 1) else 0 end,
      days   => case when v_config ->> 'grace_unit' = 'days' then greatest((v_config ->> 'grace_value')::int, 1) else 0 end,
      hours  => case when v_config ->> 'grace_unit' = 'hours' then greatest((v_config ->> 'grace_value')::int, 1) else 0 end
    );
    update public.vendors set grace_until = now() + v_grace where id = v_vendor.id
      returning grace_until into v_vendor.grace_until;
  end if;

  -- promote the account to vendor
  update public.profiles set role = 'vendor' where id = v_user and role = 'customer';

  -- notify admins (new vendor / resubmission)
  select array_agg(p.id) into v_admins from public.profiles p where p.role = 'admin';
  for i in 1..coalesce(cardinality(v_admins), 0) loop
    perform public.fn_notify(v_admins[i], 'vendor.submitted', jsonb_build_object(
      'vendor_id', v_vendor.id,
      'store_name_ar', v_vendor.store_name_ar,
      'store_name_en', v_vendor.store_name_en,
      'status', v_new_status
    ));
  end loop;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, 'vendor.onboard', 'vendors', v_vendor.id::text,
          jsonb_build_object('status', v_new_status, 'slug', v_vendor.slug));

  return jsonb_build_object(
    'vendor_id', v_vendor.id,
    'slug', v_vendor.slug,
    'status', v_new_status,
    'grace_until', v_vendor.grace_until
  );
end $$;

commit;
