-- ============================================================================
-- Administrators and the sales manager edit every detail of a store
--
-- Owner 2026-12-29: names, descriptions, link, logo, cover, categories, owner
-- name, phone, address and social links, applied at once without the seller's
-- review queue. Ordinary employees may not: the built-in staff role loses
-- vendors.edit (the sales manager is a role of its own and keeps it).
-- A changed store link keeps working: the old one moves to the new one.
-- ============================================================================
begin;

alter table public.slug_redirects drop constraint if exists slug_redirects_kind_check;
alter table public.slug_redirects add constraint slug_redirects_kind_check check (kind in ('page', 'post', 'store'));

update public.roles set permissions = permissions - 'vendors.edit' where slug = 'staff';

create or replace function public.fn_admin_edit_vendor(p_id uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_store public.vendors%rowtype;
  v_new public.vendors%rowtype;
  v_fields text[] := array['store_name_ar', 'store_name_en', 'short_desc_ar', 'short_desc_en', 'logo_path', 'banner_path',
    'category_ids', 'first_name', 'last_name', 'phone', 'governorate_id', 'area_id', 'address1', 'address2', 'postal_code',
    'socials', 'featured_permanent', 'featured_until'];
  v_slug text;
  f text;
begin
  if not public.has_permission('vendors.edit') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_patch is null or jsonb_typeof(p_patch) <> 'object'
     or exists (select 1 from jsonb_object_keys(p_patch) k where k <> 'slug' and k <> all (v_fields)) then
    return jsonb_build_object('ok', false, 'reason', 'bad_patch');
  end if;
  select * into v_store from public.vendors where id = p_id for update;
  if v_store.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  if (p_patch ? 'store_name_ar' and btrim(coalesce(p_patch ->> 'store_name_ar', '')) = '')
     or (p_patch ? 'store_name_en' and btrim(coalesce(p_patch ->> 'store_name_en', '')) = '') then
    return jsonb_build_object('ok', false, 'reason', 'name_required');
  end if;
  v_new := jsonb_populate_record(v_store, p_patch - 'slug');
  if p_patch ? 'category_ids' and exists (
       select 1 from unnest(v_new.category_ids) c
       where c <> all (v_store.category_ids)
         and not exists (select 1 from public.categories x where x.id = c and x.is_active and x.deleted_at is null)) then
    return jsonb_build_object('ok', false, 'reason', 'bad_category');
  end if;
  if (p_patch ? 'area_id' or p_patch ? 'governorate_id') and v_new.area_id is not null
     and not exists (select 1 from public.areas a where a.id = v_new.area_id and a.governorate_id = v_new.governorate_id) then
    return jsonb_build_object('ok', false, 'reason', 'area_mismatch');
  end if;

  if p_patch ? 'slug' and p_patch ->> 'slug' is distinct from v_store.slug then
    v_slug := p_patch ->> 'slug';
    if v_slug is null or v_slug !~ '^[a-z0-9\u0600-\u06FF]+(-[a-z0-9\u0600-\u06FF]+)*$' or length(v_slug) not between 2 and 60 then
      return jsonb_build_object('ok', false, 'reason', 'bad_slug');
    end if;
    begin
      update public.vendors set slug = v_slug where id = p_id;
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'reason', 'slug_taken');
    end;
    -- old links, also those of earlier renames, lead to the new one; the new link itself never redirects
    delete from public.slug_redirects where kind = 'store' and old_slug_ar in (v_slug, v_store.slug);
    update public.slug_redirects set new_slug_ar = v_slug, new_slug_en = v_slug where kind = 'store' and new_slug_ar = v_store.slug;
    insert into public.slug_redirects (kind, old_slug_ar, old_slug_en, new_slug_ar, new_slug_en, created_by)
    values ('store', v_store.slug, v_store.slug, v_slug, v_slug, auth.uid());
  end if;

  foreach f in array v_fields loop
    if p_patch ? f then
      execute format('update public.vendors set %I = ($1).%I where id = $2 and %I is distinct from ($1).%I', f, f, f, f) using v_new, p_id;
    end if;
  end loop;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_admin_edit_vendor(uuid, jsonb) from public, anon;
grant execute on function public.fn_admin_edit_vendor(uuid, jsonb) to authenticated;

commit;
