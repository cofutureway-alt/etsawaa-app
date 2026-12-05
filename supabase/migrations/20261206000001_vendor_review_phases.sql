begin;

alter table public.vendors drop constraint vendors_status_check;
alter table public.vendors add constraint vendors_status_check
  check (status in ('draft', 'pending', 'active', 'rejected', 'suspended', 'declined'));

create index vendor_documents_latest_idx on public.vendor_documents
  (vendor_id, type, position, created_at desc, id desc);

-- ID sides are separate rows. Legacy uploads use position 0, which can fill
-- an unoccupied side. Explicit sides always use their latest upload.
create function public.fn_vendor_current_id(p_vendor uuid)
returns setof public.vendor_documents language sql stable set search_path = public as $$
  with sides as (
    select distinct on (position) * from public.vendor_documents
    where vendor_id = p_vendor and type = 'national_id' and position in (1, 2)
    order by position, created_at desc, id desc
  )
  select * from sides
  union all
  (select * from public.vendor_documents
   where vendor_id = p_vendor and type = 'national_id' and position not in (1, 2)
   order by created_at desc, id desc limit (2 - (select count(*) from sides)));
$$;

create function public.fn_vendor_id_verified(p_vendor uuid)
returns boolean language sql stable set search_path = public as $$
  select coalesce(bool_and(status = 'verified'), false) from public.fn_vendor_current_id(p_vendor);
$$;

create function public.fn_vendor_business_verified(p_vendor uuid)
returns boolean language sql stable set search_path = public as $$
  select count(*) = 2 and bool_and(status = 'verified')
  from (
    select distinct on (type) status from public.vendor_documents
    where vendor_id = p_vendor and type in ('commercial_register', 'tax_card')
    order by type, created_at desc, id desc
  ) docs;
$$;

revoke all on function public.fn_vendor_current_id(uuid), public.fn_vendor_id_verified(uuid),
  public.fn_vendor_business_verified(uuid) from public, anon, authenticated;

-- Record only variants that the expiry job itself disables, so an extension
-- never enables a variant that the merchant disabled before the deadline.
create table public.vendor_grace_paused_variants (
  variant_id uuid primary key references public.variants(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade
);
create index on public.vendor_grace_paused_variants (vendor_id);
alter table public.vendor_grace_paused_variants enable row level security;
revoke all on public.vendor_grace_paused_variants from public, anon, authenticated;

-- Older expiry runs touched every variant. Recover that set only where the
-- latest expiry audit timestamp still matches the untouched variant.
insert into public.vendor_grace_paused_variants (variant_id, vendor_id)
select x.id, v.id
from public.vendors v
join public.products p on p.vendor_id = v.id
join public.variants x on x.product_id = p.id
join lateral (
  select max(created_at) as expired_at from public.audit_logs
  where action = 'vendor.grace_expired' and entity = 'vendors' and entity_id = v.id::text
) expiry on expiry.expired_at = x.updated_at
where v.verification_status <> 'verified' and not x.is_active and x.deleted_at is null;

create function public.fn_resume_vendor_grace_variants(p_vendor uuid)
returns void language sql set search_path = public as $$
  with paused as (
    delete from public.vendor_grace_paused_variants where vendor_id = p_vendor returning variant_id
  )
  update public.variants set is_active = true
  where id in (select variant_id from paused) and deleted_at is null;
$$;
revoke all on function public.fn_resume_vendor_grace_variants(uuid) from public, anon, authenticated;

create or replace function public.fn_admin_review_vendor(p_vendor_id uuid, p_decision text, p_reason text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_vendor public.vendors%rowtype;
  v_before text;
  v_ids uuid[];
  v_reason text := nullif(btrim(p_reason), '');
  v_status text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.review') then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_decision is null or p_decision not in ('approve', 'return', 'reject', 'decline') then
    raise exception 'bad_decision';
  end if;
  select * into v_vendor from public.vendors where id = p_vendor_id for update;
  if not found then raise exception 'not_found'; end if;
  v_before := v_vendor.status;
  if v_before <> 'pending' and (v_before <> 'active' or public.fn_vendor_id_verified(p_vendor_id)) then
    raise exception 'not_pending';
  end if;
  if p_decision <> 'approve' and v_reason is null then raise exception 'reason_required'; end if;
  select array_agg(id) into v_ids from (
    select d.id from public.vendor_documents d join public.fn_vendor_current_id(p_vendor_id) c on c.id = d.id
    order by d.id for update of d
  ) locked;
  if p_decision = 'approve' then
    if v_ids is null then raise exception 'national_id_required'; end if;
    if v_before <> 'active' and not exists (
      select 1 from public.legal_acceptances where vendor_id = p_vendor_id and kind = 'seller_agreement'
    ) then raise exception 'seller_agreement_not_accepted'; end if;
    v_status := 'active';
  else
    -- Preserve the former RPC's reject-as-return contract for existing callers.
    v_status := case when p_decision = 'decline' then 'declined' else 'rejected' end;
  end if;

  update public.vendor_documents set
    status = case when v_status = 'active' then 'verified' else 'rejected' end,
    reject_reason = case when v_status <> 'active' then 'other' end,
    review_note = case when v_status <> 'active' then v_reason end,
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = any(v_ids);

  update public.vendors set status = v_status,
    rejection_reason = case when v_status <> 'active' then v_reason end,
    onboarding_step = case when v_status = 'rejected' then 3 else onboarding_step end,
    reviewed_by = auth.uid(), reviewed_at = now(),
    verification_status = case when v_status = 'active' and verification_status = 'grace_expired'
                               then 'unverified' else verification_status end,
    grace_started_at = case when v_status = 'active' then now() end,
    grace_until = case when v_status = 'active' then now() + public.fn_grace_interval(public.fn_vendor_config()) end
  where id = p_vendor_id returning * into v_vendor;

  if v_status = 'active' then perform public.fn_resume_vendor_grace_variants(p_vendor_id); end if;
  perform public.fn_notify(v_vendor.owner_id, case v_status when 'active' then 'vendor.approved'
      when 'declined' then 'vendor.declined' else 'vendor.rejected' end,
    jsonb_build_object('vendor_id', p_vendor_id, 'store_name_ar', v_vendor.store_name_ar,
      'reason', v_vendor.rejection_reason, 'link', case when v_status = 'active' then '/vendor' else '/vendor/onboarding' end));
  perform public.fn_audit('vendor.review', 'vendors', p_vendor_id::text,
    jsonb_build_object('status', v_before),
    jsonb_build_object('status', v_status, 'reason', v_reason, 'grace_until', v_vendor.grace_until));
  return jsonb_build_object('status', v_status, 'grace_until', v_vendor.grace_until);
end $$;

create function public.fn_admin_review_vendor_snapshot(p_vendor_id uuid, p_decision text, p_reason text, p_document_ids uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.review') then raise exception 'forbidden' using errcode = '42501'; end if;
  perform 1 from public.vendors where id = p_vendor_id for update;
  if array(select d.id from public.vendor_documents d join public.fn_vendor_current_id(p_vendor_id) c on c.id = d.id
           order by d.id for update of d) is distinct from
     array(select id from unnest(p_document_ids) id order by id) then raise exception 'not_pending'; end if;
  return public.fn_admin_review_vendor(p_vendor_id, p_decision, p_reason);
end $$;
revoke all on function public.fn_admin_review_vendor_snapshot(uuid, text, text, uuid[]) from public, anon;
grant execute on function public.fn_admin_review_vendor_snapshot(uuid, text, text, uuid[]) to authenticated;

create or replace function public.fn_admin_verify_vendor(p_vendor_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_vendor public.vendors%rowtype; v_status text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.verify') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_decision is null or p_decision not in ('approve', 'reject') then raise exception 'bad_decision'; end if;
  select * into v_vendor from public.vendors where id = p_vendor_id for update;
  if not found then raise exception 'not_found'; end if;
  if p_decision = 'approve' then
    if not public.fn_vendor_business_verified(p_vendor_id) then raise exception 'business_documents_required'; end if;
    v_status := 'verified';
  else
    v_status := 'rejected';
  end if;
  update public.vendors set verification_status = v_status,
    verification_note = case when v_status = 'rejected' then nullif(btrim(p_note), '') end,
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_vendor_id;
  if v_status = 'verified' then perform public.fn_resume_vendor_grace_variants(p_vendor_id); end if;
  perform public.fn_notify(v_vendor.owner_id, case when v_status = 'verified' then 'verification.approved' else 'verification.rejected' end,
    jsonb_build_object('vendor_id', p_vendor_id, 'note', p_note));
  perform public.fn_audit('vendor.verify', 'vendors', p_vendor_id::text,
    jsonb_build_object('verification_status', v_vendor.verification_status), jsonb_build_object('verification_status', v_status));
  return jsonb_build_object('verification_status', v_status);
end $$;

create function public.fn_admin_set_vendor_grace(p_vendor_id uuid, p_until timestamptz)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_vendor public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.verify') then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_until is null or not isfinite(p_until) then raise exception 'bad_date'; end if;
  select * into v_vendor from public.vendors where id = p_vendor_id for update;
  if not found then raise exception 'not_found'; end if;
  if v_vendor.status not in ('active', 'suspended') then raise exception 'grace_not_started'; end if;
  update public.vendors set grace_until = p_until,
    verification_status = case when verification_status = 'grace_expired' and p_until > now()
                               then 'unverified' else verification_status end
  where id = p_vendor_id;
  if p_until > now() then perform public.fn_resume_vendor_grace_variants(p_vendor_id); end if;
  perform public.fn_audit('vendor.grace_changed', 'vendors', p_vendor_id::text,
    jsonb_build_object('grace_until', v_vendor.grace_until), jsonb_build_object('grace_until', p_until));
  return jsonb_build_object('ok', true, 'grace_until', p_until);
end $$;
revoke all on function public.fn_admin_set_vendor_grace(uuid, timestamptz) from public, anon;
grant execute on function public.fn_admin_set_vendor_grace(uuid, timestamptz) to authenticated;

create unique index vendor_grace_reminder_once_idx on public.notifications
  (user_id, (payload->>'vendor_id'), (payload->>'deadline'), (payload->>'days'))
  where type = 'verification.grace_reminder';

-- The existing 03:10 cron calls this function without a user JWT.
create or replace function public.fn_expire_grace()
returns integer language plpgsql security definer set search_path = public as $$
declare v_vendor record; v_count integer := 0;
begin
  if auth.uid() is not null and not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  insert into public.notifications (user_id, type, payload)
  select owner_id, 'verification.grace_reminder', jsonb_build_object(
    'vendor_id', id, 'deadline', deadline, 'days', deadline - today, 'link', '/vendor/verification')
  from (
    select id, owner_id, (grace_until at time zone 'Africa/Cairo')::date as deadline,
      (now() at time zone 'Africa/Cairo')::date as today
    from public.vendors
    where status = 'active' and verification_status not in ('verified', 'grace_expired')
      and grace_until > now() and grace_until <= now() + interval '15 days' and public.fn_vendor_id_verified(id)
  ) eligible where deadline - today in (14, 3)
  on conflict do nothing;

  for v_vendor in
    select id, owner_id, grace_until, store_name_ar from public.vendors
    where status = 'active' and verification_status not in ('verified', 'grace_expired') and grace_until <= now()
      and public.fn_vendor_id_verified(id)
    for update skip locked
  loop
    update public.vendors set verification_status = 'grace_expired' where id = v_vendor.id;
    with paused as (
      update public.variants x set is_active = false from public.products p
      where p.id = x.product_id and p.vendor_id = v_vendor.id and x.is_active and x.deleted_at is null returning x.id
    )
    insert into public.vendor_grace_paused_variants (variant_id, vendor_id)
    select id, v_vendor.id from paused on conflict do nothing;
    perform public.fn_notify(v_vendor.owner_id, 'verification.grace_expired',
      jsonb_build_object('vendor_id', v_vendor.id, 'store_name_ar', v_vendor.store_name_ar));
    perform public.fn_notify(p.id, 'vendor.grace_expired', jsonb_build_object('vendor_id', v_vendor.id, 'store_name_ar', v_vendor.store_name_ar))
      from public.profiles p where p.role = 'admin' and p.status <> 'blocked';
    perform public.fn_audit('vendor.grace_expired', 'vendors', v_vendor.id::text, null,
      jsonb_build_object('grace_until', v_vendor.grace_until));
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke all on function public.fn_expire_grace() from public, anon, authenticated;
grant execute on function public.fn_expire_grace() to service_role;

update public.vendors set verification_status = 'unverified', grace_started_at = now(), grace_until = now() + interval '90 days'
where verification_status = 'verified' and not public.fn_vendor_business_verified(id);

-- Keep selling stores protected from an immediate expiry when the old job
-- would have skipped their already-past deadline.
update public.vendors v set grace_started_at = now(), grace_until = now() + interval '90 days'
where v.status = 'active' and v.grace_until <= now()
  and v.verification_status not in ('verified', 'grace_expired') and public.fn_vendor_id_verified(v.id)
  and (v.verification_status <> 'unverified' or (
    select count(distinct d.type) from public.vendor_documents d
    where d.vendor_id = v.id and d.type in ('national_id', 'commercial_register', 'tax_card') and d.status <> 'rejected'
  ) = 3);

update public.vendors set grace_started_at = null, grace_until = null
where status in ('draft', 'pending', 'rejected', 'declined') and (grace_started_at is not null or grace_until is not null);

create function public.fn_vendor_reinstatement_status(p_vendor uuid)
returns text language sql stable set search_path = public as $$
  select coalesce((
    select case when h.from_value in ('active', 'draft', 'rejected', 'pending') then h.from_value end
    from public.vendor_status_history h where h.vendor_id = p_vendor and h.field = 'status' and h.to_value = 'suspended'
    order by h.created_at desc limit 1
  ), case when public.fn_vendor_id_verified(p_vendor) then 'active' else 'pending' end);
$$;
revoke all on function public.fn_vendor_reinstatement_status(uuid) from public, anon, authenticated;

-- Other admin entry points (including the owner profile) obey the same rules.
create function public.fn_guard_vendor_review_transition()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and old.status = 'declined' and new.status <> 'declined' then
    raise exception 'onboarding_locked';
  end if;
  if new.status = 'active' and (tg_op = 'INSERT' or old.status <> 'active')
     and not public.fn_vendor_id_verified(new.id)
     and not (tg_op = 'UPDATE' and old.status = 'suspended' and public.fn_vendor_reinstatement_status(old.id) = 'active') then
    raise exception 'national_id_required';
  end if;
  if new.verification_status = 'verified' and (tg_op = 'INSERT' or old.verification_status <> 'verified')
     and not public.fn_vendor_business_verified(new.id) then raise exception 'business_documents_required'; end if;
  if new.status in ('draft', 'pending', 'rejected', 'declined') then
    new.grace_until := null; new.grace_started_at := null;
  end if;
  return new;
end $$;
create trigger trg_vendor_review_transition before insert or update of status, verification_status, grace_until on public.vendors
for each row execute function public.fn_guard_vendor_review_transition();
revoke all on function public.fn_guard_vendor_review_transition() from public, anon, authenticated;

create or replace function public.fn_vendor_status_history()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    insert into public.vendor_status_history (vendor_id, field, from_value, to_value, reason, actor)
    values (new.id, 'status', old.status, new.status,
      case when new.status = 'suspended' then coalesce(new.suspension_reason, new.ban_reason)
        when new.status in ('rejected', 'declined') then new.rejection_reason end, auth.uid());
  end if;
  if new.verification_status is distinct from old.verification_status then
    insert into public.vendor_status_history (vendor_id, field, from_value, to_value, reason, actor)
    values (new.id, 'verification', old.verification_status, new.verification_status, new.verification_note, auth.uid());
  end if;
  return new;
end $$;


create or replace function public.fn_notifications_staff_fanout() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_first uuid; v_perm text;
begin
  if new.payload->>'fanout' = '1' or new.payload->>'review_fanout_done' = '1' then return new; end if;
  select r.staff_permission into v_perm from public.message_routes r
   where r.event_key = new.type and r.audience = 'staff' and r.enabled and r.staff_permission is not null;
  if v_perm is null then return new; end if;
  select p.id into v_first from public.profiles p where p.role = 'admin' and p.status <> 'blocked' order by p.created_at, p.id limit 1;
  if new.user_id is distinct from v_first then return new; end if;
  insert into public.notifications (user_id, type, payload)
    select p.id, new.type, coalesce(new.payload, '{}'::jsonb) || jsonb_build_object('fanout', '1')
      from public.profiles p
     where p.role = 'staff' and p.status <> 'blocked' and public.fn_user_has_permission(p.id, v_perm);
  return new;
end $$;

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
    terms_signature = case when v_vendor.status in ('draft', 'rejected') and p_data ? 'terms_signature'
                           then nullif(p_data ->> 'terms_signature', '') else v_vendor.terms_signature end,
    onboarding_step = greatest(p_step, 1)
  where id = v_vendor.id
  returning * into v_vendor;

  return jsonb_build_object('vendor_id', v_vendor.id, 'step', v_vendor.onboarding_step, 'slug', v_vendor.slug);
end $$;

CREATE OR REPLACE FUNCTION public.fn_admin_review_document(p_doc uuid, p_decision text, p_reason text DEFAULT NULL::text, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_doc public.vendor_documents%rowtype; v_owner uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.verify') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_decision not in ('verified', 'rejected', 'pending') then return jsonb_build_object('ok', false, 'reason', 'bad_decision'); end if;
  if p_decision = 'rejected' and coalesce(p_reason, '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  select * into v_doc from public.vendor_documents where id = p_doc;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_doc.type = 'national_id' then return jsonb_build_object('ok', false, 'reason', 'use_id_review'); end if;
  perform 1 from public.vendors where id = v_doc.vendor_id for update;
  update public.vendor_documents set
    status = p_decision,
    reject_reason = case when p_decision = 'rejected' then p_reason end,
    review_note = case when p_decision = 'rejected' then nullif(trim(coalesce(p_note, '')), '') end,
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_doc returning * into v_doc;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select owner_id into v_owner from public.vendors where id = v_doc.vendor_id;
  if p_decision = 'rejected' then
    perform public.fn_notify(v_owner, 'verification.document_rejected', jsonb_build_object(
      'ar', jsonb_build_object('title', 'مستند يحتاج إلى استبدال', 'body', 'رفضت الإدارة أحد مستندات التوثيق — افتح صفحة التوثيق لمعرفة السبب'),
      'en', jsonb_build_object('title', 'A document needs replacing', 'body', 'An admin rejected one of your verification documents — open Verification to see why'),
      'link', '/vendor/verification'));
  end if;
  perform public.fn_audit('vendor.document.' || p_decision, 'vendor_documents', p_doc::text, null,
    jsonb_build_object('vendor_id', v_doc.vendor_id, 'reason', p_reason, 'note', p_note));
  return jsonb_build_object('ok', true);
end
$$;

CREATE OR REPLACE FUNCTION public.fn_ban_vendor(p_vendor_id uuid, p_ban boolean, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_before text; v_status text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select status into v_before from public.vendors where id = p_vendor_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if (p_ban and v_before <> 'active') or (not p_ban and v_before <> 'suspended') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  v_status := case when p_ban then 'suspended' else public.fn_vendor_reinstatement_status(p_vendor_id) end;
  update public.vendors
     set status = v_status,
         ban_reason = case when p_ban then trim(p_reason) end,
         updated_at = now()
   where id = p_vendor_id;
  perform public.fn_audit('vendor.banned', 'vendors', p_vendor_id::text,
    jsonb_build_object('status', v_before),
    jsonb_build_object('status', v_status, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.fn_admin_reinstate_vendor(p_vendor uuid, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v public.vendors%rowtype; v_status text;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v from public.vendors where id = p_vendor and status = 'suspended' for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_suspended'); end if;
  v_status := public.fn_vendor_reinstatement_status(p_vendor);
  update public.vendors set status = v_status, suspension_reason = null, suspended_at = null,
    hidden_from_listings = false, hidden_reason = null,
    verification_status = case when v_status = 'active' then 'submitted' else 'unverified' end,
    verification_note = nullif(btrim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_vendor;
  perform public.fn_notify(v.owner_id, 'vendor.reinstated', jsonb_build_object(
    'store_name_ar', v.store_name_ar, 'store_name_en', v.store_name_en, 'reason', p_note,
    'link', case when v_status in ('draft','rejected') then '/vendor/onboarding' else '/vendor' end));
  perform public.fn_audit('vendor.reinstated', 'vendors', p_vendor::text,
    jsonb_build_object('status', 'suspended'), jsonb_build_object('status', v_status, 'reason', p_note));
  return jsonb_build_object('ok', true);
end $$;

create function public.fn_lock_vendor_document_change()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_status text;
begin
  -- UPDATE decisions already hold this lock. Inserts take it before a new
  -- upload can become the latest document used by a review transaction.
  select status into v_status from public.vendors where id = new.vendor_id for update;
  if v_status = 'declined' then raise exception 'onboarding_locked'; end if;
  return new;
end $$;
create trigger trg_lock_vendor_document_upload before insert on public.vendor_documents
for each row execute function public.fn_lock_vendor_document_change();
revoke all on function public.fn_lock_vendor_document_change() from public, anon, authenticated;

create function public.fn_refresh_business_verification()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.type not in ('commercial_register', 'tax_card') then return new; end if;
  update public.vendors set verification_status = 'unverified',
    grace_started_at = case when grace_until > now() then grace_started_at else now() end,
    grace_until = case when grace_until > now() then grace_until else now() + public.fn_grace_interval(public.fn_vendor_config()) end
  where id = new.vendor_id and verification_status = 'verified' and not public.fn_vendor_business_verified(new.vendor_id);
  return new;
end $$;
create trigger trg_refresh_business_verification after insert or update of status on public.vendor_documents
for each row execute function public.fn_refresh_business_verification();
revoke all on function public.fn_refresh_business_verification() from public, anon, authenticated;

create or replace function public.fn_settings_regrace()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.key = 'verification'
     and (old.value ->> 'grace_value', old.value ->> 'grace_unit') is distinct from (new.value ->> 'grace_value', new.value ->> 'grace_unit') then
    update public.vendors set grace_until = grace_started_at + public.fn_grace_interval(new.value)
     where status in ('active', 'suspended') and verification_status in ('unverified', 'submitted', 'needs_changes', 'rejected')
       and grace_until > now() and grace_until = grace_started_at + public.fn_grace_interval(old.value);
  end if;
  return new;
end $$;

create or replace function public.fn_assert_my_store_operational()
returns void language plpgsql stable security definer set search_path = public as $$
begin
  if public.is_admin() then return; end if;
  if exists (select 1 from public.vendors where owner_id = auth.uid() and status = 'suspended') then
    raise exception 'store_suspended' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.vendors where owner_id = auth.uid() and status in ('rejected', 'declined')) then
    raise exception 'onboarding_locked' using errcode = 'P0001';
  end if;
end $$;

create or replace function public.fn_vendor_resubmit_verification()
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_vendor public.vendors%rowtype; v_count int; v_rejected boolean;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_vendor from public.vendors where owner_id = auth.uid() for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
  if v_vendor.verification_status not in ('unverified', 'needs_changes', 'rejected', 'grace_expired') then
    return jsonb_build_object('ok', false, 'reason', 'not_needed');
  end if;
  select count(*), bool_or(status = 'rejected') into v_count, v_rejected from (
    select distinct on (type) status from public.vendor_documents
    where vendor_id = v_vendor.id and type in ('commercial_register', 'tax_card')
    order by type, created_at desc, id desc
  ) docs;
  if v_count <> 2 then return jsonb_build_object('ok', false, 'reason', 'business_upload_required'); end if;
  if v_rejected then return jsonb_build_object('ok', false, 'reason', 'rejected_documents_left'); end if;
  update public.vendors set verification_status = 'submitted', verification_note = null where id = v_vendor.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.fn_vendor_resubmit_verification() from public, anon;
grant execute on function public.fn_vendor_resubmit_verification() to authenticated;

commit;
