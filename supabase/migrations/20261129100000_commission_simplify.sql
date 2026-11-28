-- Review and apply separately. Keep legacy columns and RPC signatures in place.
begin;

update public.vendors set commission_mode = 'inherit', commission_fixed_percent = null
where commission_mode <> 'inherit' or commission_fixed_percent is not null;

create or replace function public.fn_vendor_line_commission(p_vendor uuid, p_leaf uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select greatest(0, coalesce(
    (select o.percent from public.vendor_commission_overrides o
      join public.categories oc on oc.id = o.category_id
      where o.vendor_id = v.id and oc.depth in (2, 3)
        and p_leaf is not null and public.fn_category_within(p_leaf, o.category_id)
      order by oc.depth desc limit 1),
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
  v_before jsonb; v_mode text;
begin
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v from public.vendors where id = p_vendor_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  -- A row/bulk patch passes SQL NULL mode and preserves the mode under this lock.
  v_mode := coalesce(p_mode, v.commission_mode);
  if p_mode = 'fixed' or v_mode not in ('inherit', 'category') then
    return jsonb_build_object('ok', false, 'reason', 'bad_mode');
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
      commission_fixed_percent = null, updated_at = now() where id = v.id;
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
    jsonb_build_object('mode', v_mode, 'fixed', null, 'overrides_patch', p_overrides));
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
  return jsonb_build_object('category_ids', v.category_ids, 'reduction', public.fn_vendor_commission_reduction(v.id), 'categories', rows);
end $$;
revoke all on function public.fn_admin_vendor_commission_editor(uuid) from public, anon;
grant execute on function public.fn_admin_vendor_commission_editor(uuid) to authenticated;

commit;
