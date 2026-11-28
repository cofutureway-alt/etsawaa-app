-- Review and apply separately. No changes to the category-rate overload.
begin;

-- Preserve the installed config function (including legal-document integration).
-- Change only its required_documents expression, using the installed definition.
do $patch$
declare source text; revised text;
begin
  source := pg_get_functiondef('public.fn_vendor_config()'::regprocedure);
  revised := regexp_replace(source,
    '(''required_documents''\s*,)[\s\S]*?(,\s*''grace_value'')',
    '\1 jsonb_build_object(''national_id'', true, ''commercial_register'', false, ''tax_card'', false)\2');
  if revised = source then raise exception 'vendor config required_documents patch did not match'; end if;
  execute revised;
end $patch$;

-- Enforce the ID rule in the installed onboarding RPC without replacing its
-- other validations, notifications, legal acceptance, or status transitions.
do $patch$
declare source text; revised text;
begin
  source := pg_get_functiondef('public.fn_vendor_onboard(jsonb)'::regprocedure);
  revised := regexp_replace(source, '\mbegin\M', $guard$begin
  -- vendor_fixes_20261128: only the national ID blocks initial submission.
  if not exists (
    select 1 from public.vendor_documents d join public.vendors v on v.id = d.vendor_id
    where v.owner_id = auth.uid() and d.type = 'national_id'
  ) then raise exception 'national_id_required'; end if;
$guard$, 'i');
  if revised = source then raise exception 'vendor onboard ID guard patch did not match'; end if;
  execute revised;
end $patch$;

create or replace function public.fn_vendor_line_commission(p_vendor uuid, p_leaf uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select greatest(0, coalesce(
    (select o.percent from public.vendor_commission_overrides o
      join public.categories oc on oc.id = o.category_id
      where o.vendor_id = v.id and oc.depth in (2, 3)
        and p_leaf is not null and public.fn_category_within(p_leaf, o.category_id)
      order by oc.depth desc limit 1),
    case when v.commission_mode = 'fixed' then v.commission_fixed_percent end,
    case when p_leaf is not null then public.fn_effective_commission(p_leaf)
      - public.fn_vendor_commission_reduction(v.id) end,
    (lvl.rewards->>'commission_percent')::numeric,
    5
  ))
  from public.vendors v left join public.vendor_levels lvl on lvl.id = v.level_id
  where v.id = p_vendor;
$$;

-- Keep legacy previews consistent too, including callers outside the new editor.
create or replace function public.fn_vendor_effective_commission(p_vendor_id uuid, p_category_id uuid default null)
returns numeric language sql stable security definer set search_path = public as $$
  select public.fn_vendor_line_commission(p_vendor_id, p_category_id);
$$;

create or replace function public.fn_admin_set_commission(
  p_vendor_id uuid, p_mode text, p_fixed_percent numeric default null, p_overrides jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v public.vendors%rowtype; item jsonb; category uuid; percent numeric;
  v_before jsonb; v_mode text; v_fixed numeric;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v from public.vendors where id = p_vendor_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  -- A row/bulk patch passes SQL NULL mode and preserves the mode under this lock.
  v_mode := coalesce(p_mode, v.commission_mode);
  v_fixed := case when p_mode is null then v.commission_fixed_percent else p_fixed_percent end;
  if v_mode not in ('inherit', 'fixed', 'category') then return jsonb_build_object('ok', false, 'reason', 'bad_mode'); end if;
  if v_mode = 'fixed' and (v_fixed is null or v_fixed < 0 or v_fixed > 100 or v_fixed <> round(v_fixed, 2)) then
    return jsonb_build_object('ok', false, 'reason', 'bad_percent');
  end if;
  -- Validate the entire patch before writing anything. Empty rate means inherit.
  if p_overrides is not null then
    if jsonb_typeof(p_overrides) <> 'array' then return jsonb_build_object('ok', false, 'reason', 'bad_category'); end if;
    for item in select value from jsonb_array_elements(p_overrides) loop
      begin
        category := (item->>'category_id')::uuid;
        percent := (item->>'percent')::numeric;
      exception when invalid_text_representation or numeric_value_out_of_range then
        return jsonb_build_object('ok', false, 'reason', 'bad_percent');
      end;
      if not (item ? 'percent') or (percent is not null and (percent < 0 or percent > 100 or percent <> round(percent, 2))) then
        return jsonb_build_object('ok', false, 'reason', 'bad_percent');
      end if;
      if not exists (
        select 1 from public.categories c where c.id = category and c.depth in (2, 3) and c.deleted_at is null
          and exists (select 1 from unnest(v.category_ids) root_id where public.fn_category_within(c.id, root_id))
      ) then return jsonb_build_object('ok', false, 'reason', 'bad_category'); end if;
    end loop;
  end if;
  v_before := jsonb_build_object('mode', v.commission_mode, 'fixed', v.commission_fixed_percent,
    'overrides', (select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) from public.vendor_commission_overrides o where vendor_id = v.id));
  if p_mode is not null then
    update public.vendors set commission_mode = v_mode,
      commission_fixed_percent = case when v_mode = 'fixed' then v_fixed end, updated_at = now() where id = v.id;
  end if;
  -- Explicit overrides are a PATCH: never delete unrelated rows, including
  -- overrides outside today's chosen roots. NULL (mode save) touches none.
  if p_overrides is not null then
    for item in select value from jsonb_array_elements(p_overrides) loop
      category := (item->>'category_id')::uuid;
      percent := (item->>'percent')::numeric;
      if percent is null then
        delete from public.vendor_commission_overrides where vendor_id = v.id and category_id = category;
      else
        insert into public.vendor_commission_overrides(vendor_id, category_id, percent)
        values (v.id, category, percent)
        on conflict (vendor_id, category_id) do update set percent = excluded.percent;
      end if;
    end loop;
  end if;
  perform public.fn_audit('vendor.commission.set', 'vendors', v.id::text, v_before,
    jsonb_build_object('mode', v_mode, 'fixed', v_fixed, 'overrides_patch', p_overrides));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_admin_set_commission(uuid, text, numeric, jsonb) from public, anon;
grant execute on function public.fn_admin_set_commission(uuid, text, numeric, jsonb) to authenticated;

-- One guarded snapshot. Internal pricing helpers need no new public grants.
create or replace function public.fn_admin_vendor_commission_editor(p_vendor_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.vendors%rowtype; rows jsonb;
begin
  if not (public.is_admin() or public.has_permission('users.view') or public.has_permission('vendors.view')) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into v from public.vendors where id = p_vendor_id;
  if not found then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'parent_id', c.parent_id, 'depth', c.depth, 'name_ar', c.name_ar, 'name_en', c.name_en,
    'category_rate', case when c.depth > 1 then public.fn_effective_commission(c.id) end,
    'override', o.percent,
    'effective', case when c.depth > 1 then public.fn_vendor_line_commission(v.id, c.id) end
  ) order by c.sort, c.id), '[]'::jsonb) into rows
  from public.categories c left join public.vendor_commission_overrides o on o.vendor_id = v.id and o.category_id = c.id
  where c.depth between 1 and 3 and c.deleted_at is null
    and exists (select 1 from unnest(v.category_ids) root_id where public.fn_category_within(c.id, root_id));
  return jsonb_build_object('mode', v.commission_mode, 'fixed', v.commission_fixed_percent,
    'category_ids', v.category_ids, 'reduction', public.fn_vendor_commission_reduction(v.id), 'categories', rows);
end $$;
revoke all on function public.fn_admin_vendor_commission_editor(uuid) from public, anon;
grant execute on function public.fn_admin_vendor_commission_editor(uuid) to authenticated;

-- Only store identity fields leave this function; no owner details or KYC.
-- Authorization is evaluated inside the database, before building the payload.
create or replace function public.fn_store_private_preview(p_slug text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v public.vendors%rowtype; result jsonb;
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and status = 'active') then return null; end if;
  select * into v from public.vendors where slug = p_slug;
  if not found then return null; end if;
  if v.owner_id <> auth.uid()
    and not exists (select 1 from public.profiles where id = auth.uid() and role in ('admin', 'staff'))
    and not exists (select 1 from public.store_members where vendor_id = v.id and user_id = auth.uid()) then return null; end if;
  select jsonb_build_object(
    'id', v.id, 'slug', v.slug, 'store_name_ar', v.store_name_ar, 'store_name_en', v.store_name_en,
    'short_desc_ar', v.short_desc_ar, 'short_desc_en', v.short_desc_en, 'logo_path', v.logo_path, 'banner_path', v.banner_path,
    'status', v.status, 'is_featured', false, 'is_listable', false, 'category_ids', v.category_ids,
    'level_name_ar', lvl.name_ar, 'level_name_en', lvl.name_en, 'level_icon', lvl.icon, 'level_color', lvl.color,
    'rating_avg', null, 'rating_count', 0, 'product_count', 0,
    'refused_event_id', null, 'refused_event_name_ar', null, 'refused_event_name_en', null
  ) into result from (select 1) seed left join public.vendor_levels lvl on lvl.id = v.level_id;
  return result;
end $$;
revoke all on function public.fn_store_private_preview(text) from public, anon;
grant execute on function public.fn_store_private_preview(text) to authenticated;

commit;
