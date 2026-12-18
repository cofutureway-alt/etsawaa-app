begin;

-- Security audit 2026-12-18 (F-941c5b54c0 / F-61a5135542): fn_admin_finalize_new_user
-- is only meant to finish an account that the caller has just created
-- (app/features/admin/create-user.server.ts). It did not check that, so staff
-- with users.create could call it on any existing account (an admin too) and
-- overwrite its role. Now the target must be an auth user created in the last
-- 15 minutes by the caller (user metadata `created_by_admin`), whose profile
-- is still the default 'customer' or already has the requested role.
CREATE OR REPLACE FUNCTION public.fn_admin_finalize_new_user(p_user uuid, p_role text, p_full_name text, p_phone text, p_locale text, p_grants text[] DEFAULT '{}'::text[], p_revokes text[] DEFAULT '{}'::text[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_doc public.legal_documents%rowtype; v_base text; v_staff text; v_current text;
begin
  perform public.fn_assert_active_actor();
  select base, staff_role into v_base, v_staff from public.fn_resolve_role(p_role);
  if v_base is null then return jsonb_build_object('ok', false, 'reason', 'bad_role'); end if;
  if v_base in ('admin', 'staff') and not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_base = 'vendor' and not (public.has_permission('users.create') or public.has_permission('vendors.create')) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_base = 'customer' and not public.has_permission('users.create') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select role into v_current from public.profiles where id = p_user for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  -- only a fresh account that this caller created
  if not exists (
    select 1 from auth.users u
     where u.id = p_user
       and u.created_at > now() - interval '15 minutes'
       and u.raw_user_meta_data->>'created_by_admin' = auth.uid()::text
  ) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_current is distinct from 'customer' and v_current is distinct from v_base then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;

  update public.profiles
     set role = v_base,
         staff_role = v_staff,
         full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
         phone = coalesce(nullif(trim(coalesce(p_phone, '')), ''), phone),
         locale = case when p_locale in ('ar', 'en') then p_locale else locale end,
         updated_at = now()
   where id = p_user;

  if v_base = 'staff' and (cardinality(coalesce(p_grants, '{}')) > 0 or cardinality(coalesce(p_revokes, '{}')) > 0) then
    insert into public.user_permissions (user_id, permission, granted)
      select p_user, k, true from unnest(p_grants) k where k ~ '^[a-z_]+\.[a-z_]+$'
      union select p_user, k, false from unnest(p_revokes) k where k ~ '^[a-z_]+\.[a-z_]+$' and k <> all (coalesce(p_grants, '{}'))
    on conflict do nothing;
  end if;

  select * into v_doc from public.legal_documents where kind = 'terms' and is_current;
  if v_doc.id is not null then
    insert into public.legal_acceptances (user_id, document_id, kind, version, context, accepted_at)
    values (p_user, v_doc.id, 'terms', v_doc.version, 'admin_created', now())
    on conflict (user_id, document_id) do nothing;
  end if;

  perform public.fn_audit('user.created', 'profiles', p_user::text, null,
    jsonb_build_object('role', v_base, 'staff_role', v_staff, 'grants', to_jsonb(coalesce(p_grants, '{}')), 'revokes', to_jsonb(coalesce(p_revokes, '{}'))));
  return jsonb_build_object('ok', true);
end $_$;

commit;
