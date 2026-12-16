-- Switch into a merchant account (admins + staff holding vendors.switch).
--
-- The staff member keeps their own session. For vendor-panel requests only, the
-- app server signs a 60 second token with sub = merchant plus the claims
-- switch_id / switch_staff; it never reaches the browser. This migration makes
-- the database enforce the rest, on every request made with such a token:
--   * fn_request_guard (PostgREST pre-request): the switch is still open, the
--     staff member still holds the permission and their login session still
--     exists, and the RPC / write is on the allow list (deny by default);
--   * restrictive policies hide identity documents, buyer addresses and the
--     customer wallet;
--   * audit_logs records the real staff member as actor, the merchant as acting_as.
-- No time limit (owner 2026-12-16): a switch ends when the staff member returns,
-- signs out, or loses the permission.

begin;

create table if not exists public.account_switches (
  id uuid primary key default gen_random_uuid(),
  staff_id uuid not null references public.profiles(id) on delete cascade,
  merchant_id uuid not null references public.profiles(id) on delete cascade,
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  auth_session_id uuid not null,
  reason text not null check (char_length(reason) between 3 and 500),
  ip_address inet,
  user_agent text,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  end_reason text
);
create unique index if not exists account_switches_one_open on public.account_switches (staff_id) where ended_at is null;
alter table public.account_switches enable row level security;
-- reachable only through the security definer functions below
revoke all on public.account_switches from public, anon, authenticated;

alter table public.audit_logs add column if not exists acting_as uuid;
alter table public.audit_logs add column if not exists switch_id uuid;

-- ---------------------------------------------------------------------------
-- helpers
-- ---------------------------------------------------------------------------
create or replace function public.fn_switch_claims() returns jsonb
language sql stable set search_path = public as $$
  select case when coalesce(c ->> 'switch_id', '') <> '' then c end
    from (select nullif(current_setting('request.jwt.claims', true), '')::jsonb as c) s;
$$;

create or replace function public.fn_is_switched() returns boolean
language sql stable set search_path = public as $$
  select public.fn_switch_claims() is not null;
$$;

-- same rules as has_permission() (sub-roles included), for a given user instead of auth.uid()
create or replace function public.fn_user_can_switch(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select case
      when p.status <> 'active' then false
      when p.role = 'admin' then true
      when p.role <> 'staff' then false
      when exists (select 1 from public.user_permissions u
             where u.user_id = p.id and u.permission = 'vendors.switch' and not u.granted) then false
      when exists (select 1 from public.user_permissions u
             where u.user_id = p.id and u.permission = 'vendors.switch' and u.granted) then true
      else coalesce(r.permissions ? '*' or r.permissions ? 'vendors.switch', false)
    end
    from public.profiles p
    left join public.roles r on r.slug = case when p.role = 'staff' then coalesce(p.staff_role, 'staff') else p.role end
    where p.id = p_user), false);
$$;

-- a store that can be entered: finished registration, owner is a plain active account
create or replace function public.fn_switch_target_ok(p_vendor uuid, p_merchant uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.vendors v join public.profiles p on p.id = v.owner_id
     where v.id = p_vendor and v.owner_id = p_merchant
       and v.status in ('pending', 'active', 'suspended')
       and p.role in ('vendor', 'customer') and p.status = 'active');
$$;

create or replace function public.fn_switch_valid(p_switch uuid, p_staff uuid, p_merchant uuid) returns boolean
language sql stable security definer set search_path = public, auth as $$
  select exists (
    select 1 from public.account_switches s
     where s.id = p_switch and s.staff_id = p_staff and s.merchant_id = p_merchant
       and s.ended_at is null
       and public.fn_user_can_switch(s.staff_id)
       and public.fn_switch_target_ok(s.vendor_id, s.merchant_id)
       and exists (select 1 from auth.sessions a where a.id = s.auth_session_id and a.user_id = s.staff_id));
$$;

-- ---------------------------------------------------------------------------
-- start / check / end (called with the staff member's OWN token)
-- ---------------------------------------------------------------------------
create or replace function public.fn_switch_start(p_vendor uuid, p_reason text, p_ip text default null, p_user_agent text default null)
returns jsonb language plpgsql security definer set search_path = public, auth as $$
declare
  v_staff uuid := auth.uid();
  v_session uuid := nullif(auth.jwt() ->> 'session_id', '')::uuid;
  v_reason text := btrim(coalesce(p_reason, ''));
  v_vendor public.vendors%rowtype;
  v_ip inet;
  v_old public.account_switches%rowtype;
  v_id uuid;
begin
  if v_staff is null or public.fn_is_switched() or not public.fn_user_can_switch(v_staff) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_session is null or not exists (select 1 from auth.sessions a where a.id = v_session and a.user_id = v_staff) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if char_length(v_reason) not between 3 and 500 then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  select * into v_vendor from public.vendors where id = p_vendor;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_vendor.owner_id = v_staff or not public.fn_switch_target_ok(v_vendor.id, v_vendor.owner_id) then
    return jsonb_build_object('ok', false, 'reason', 'target_not_allowed');
  end if;
  begin v_ip := nullif(p_ip, '')::inet; exception when others then v_ip := null; end;

  for v_old in update public.account_switches set ended_at = now(), end_reason = 'replaced'
                where staff_id = v_staff and ended_at is null returning * loop
    insert into public.notifications (user_id, type, payload)
      values (v_old.merchant_id, 'support.access_ended', '{}'::jsonb);
  end loop;

  insert into public.account_switches (staff_id, merchant_id, vendor_id, auth_session_id, reason, ip_address, user_agent)
    values (v_staff, v_vendor.owner_id, v_vendor.id, v_session, v_reason, v_ip, left(p_user_agent, 400))
    returning id into v_id;
  insert into public.audit_logs (actor, action, entity, entity_id, before, after, ip_address, acting_as, switch_id)
    values (v_staff, 'switch.start', 'vendors', v_vendor.id::text, null,
            jsonb_build_object('reason', v_reason, 'user_agent', left(p_user_agent, 400)), v_ip, v_vendor.owner_id, v_id);
  insert into public.notifications (user_id, type, payload)
    values (v_vendor.owner_id, 'support.access_started', '{}'::jsonb);
  return jsonb_build_object('ok', true, 'id', v_id, 'merchant_id', v_vendor.owner_id, 'vendor_id', v_vendor.id,
    'name_ar', v_vendor.store_name_ar, 'name_en', v_vendor.store_name_en, 'session_id', v_session);
end $$;

create or replace function public.fn_switch_check(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not public.fn_is_switched() and exists (
    select 1 from public.account_switches s
     where s.id = p_id and s.staff_id = auth.uid()
       and s.auth_session_id = nullif(auth.jwt() ->> 'session_id', '')::uuid
       and public.fn_switch_valid(s.id, s.staff_id, s.merchant_id));
$$;

create or replace function public.fn_switch_end(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v public.account_switches%rowtype;
begin
  update public.account_switches set ended_at = now(), end_reason = 'returned'
   where id = p_id and staff_id = auth.uid() and ended_at is null
   returning * into v;
  if not found then return; end if;
  insert into public.audit_logs (actor, action, entity, entity_id, acting_as, switch_id)
    values (v.staff_id, 'switch.end', 'vendors', v.vendor_id::text, v.merchant_id, v.id);
  insert into public.notifications (user_id, type, payload)
    values (v.merchant_id, 'support.access_ended', '{}'::jsonb);
end $$;

-- ---------------------------------------------------------------------------
-- audit attribution: whatever wrote the row, a switched request belongs to staff
-- ---------------------------------------------------------------------------
create or replace function public.fn_audit_attribute_switch() returns trigger
language plpgsql set search_path = public as $$
declare c jsonb := public.fn_switch_claims();
begin
  if c is not null then
    new.actor := (c ->> 'switch_staff')::uuid;
    new.acting_as := (c ->> 'sub')::uuid;
    new.switch_id := (c ->> 'switch_id')::uuid;
  end if;
  return new;
end $$;
drop trigger if exists audit_logs_attribute_switch on public.audit_logs;
create trigger audit_logs_attribute_switch before insert on public.audit_logs
  for each row execute function public.fn_audit_attribute_switch();

-- ---------------------------------------------------------------------------
-- PostgREST pre-request guard. Does nothing for normal tokens.
-- ---------------------------------------------------------------------------
create or replace function public.fn_request_guard() returns void
language plpgsql security definer set search_path = public as $$
declare
  c jsonb := public.fn_switch_claims();
  v_method text;
  v_path text;
  v_rpc text;
  v_write boolean := false;
  -- read-only RPCs the vendor panel calls
  c_read constant text[] := array[
    'fn_viewer_context','fn_my_permissions','has_permission','own_vendor_id','fn_legal_status',
    'fn_category_uses_shades','fn_media_usage','fn_my_achievements','fn_packaging_settings',
    'fn_related_products','fn_search_did_you_mean','fn_size_options_for','fn_store_private_preview',
    'fn_storefront_facet_defs','fn_vendor_analytics','fn_vendor_category_rates','fn_vendor_config',
    'fn_vendor_dashboard_cards','fn_vendor_deferred_status','fn_vendor_event_overview',
    'fn_vendor_featured_slots','fn_vendor_order_counts',
    'fn_vendor_orders_page','fn_vendor_shipping_blocked','fn_vendor_wallet_view'];
  -- changes a support member may make for the merchant: no money, no signatures, no identity
  c_write constant text[] := array[
    'fn_archive_product','fn_clone_product','fn_save_children','fn_save_product','fn_submit_product',
    'fn_vendor_add_color','fn_vendor_propose_brand','fn_vendor_reopen_product',
    'fn_vendor_request_store_change','fn_vendor_cancel_store_change','fn_vendor_set_featured',
    'fn_vendor_set_fulfillment','fn_vendor_set_team_listing','fn_vendor_event_opt',
    'fn_request_vendor_shipping'];
begin
  if c is null then return; end if;
  if not public.fn_switch_valid((c ->> 'switch_id')::uuid, (c ->> 'switch_staff')::uuid, (c ->> 'sub')::uuid) then
    raise sqlstate 'PT403' using message = 'switch_invalid';
  end if;
  v_method := upper(coalesce(current_setting('request.method', true), ''));
  v_path := coalesce(current_setting('request.path', true), '');
  v_rpc := substring(v_path from '/rpc/([A-Za-z0-9_]+)$');
  if v_rpc is not null then
    if v_rpc = any (c_write) then v_write := true;
    elsif not (v_rpc = any (c_read)) then
      raise sqlstate 'PT403' using message = 'switch_blocked';
    end if;
  elsif v_method not in ('GET', 'HEAD') then
    if (v_path ~ '/vendors$' and v_method = 'PATCH') or v_path ~ '/(media_files|media_folders)$' then
      v_write := true;
    else
      raise sqlstate 'PT403' using message = 'switch_blocked';
    end if;
  end if;
  if v_write then
    insert into public.audit_logs (actor, action, entity, entity_id, after)
      values (auth.uid(), 'switch.write', coalesce(v_rpc, ltrim(v_path, '/')), null,
              jsonb_build_object('method', v_method, 'path', v_path));
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- rows a switched request never sees (the guard does not filter table reads,
-- and the storage API does not run it at all)
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['vendor_documents','user_addresses','user_verified_phones',
                           'customer_wallets','customer_wallet_transactions','customer_wallet_gifts'] loop
    execute format('drop policy if exists switch_hidden on public.%I', t);
    execute format('create policy switch_hidden on public.%I as restrictive for all to authenticated
                    using (not (select public.fn_is_switched())) with check (not (select public.fn_is_switched()))', t);
  end loop;
end $$;

drop policy if exists switch_hidden_documents on storage.objects;
create policy switch_hidden_documents on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'documents' or not (select public.fn_is_switched()))
  with check (bucket_id <> 'documents' or not (select public.fn_is_switched()));

-- ---------------------------------------------------------------------------
-- second lock, independent of the guard: no money, debt or signature row can be
-- written by a switched request, whatever function tries it (this includes the
-- pickup fee charged when an order is handed to the carrier)
-- ---------------------------------------------------------------------------
create or replace function public.fn_switch_forbid() returns trigger
language plpgsql set search_path = public as $$
begin
  if public.fn_is_switched() then
    raise sqlstate 'PT403' using message = 'switch_blocked';
  end if;
  return coalesce(new, old);
end $$;
do $$
declare t text;
begin
  foreach t in array array['withdrawal_requests','legal_acceptances','ad_orders','ad_order_payments',
                           'service_orders','service_order_payments','packaging_orders','packaging_payments',
                           'packaging_returns','pickup_charges','vendor_documents','user_verified_phones'] loop
    execute format('drop trigger if exists switch_forbid on public.%I', t);
    execute format('create trigger switch_forbid before insert or update or delete on public.%I
                    for each row execute function public.fn_switch_forbid()', t);
  end loop;
end $$;

-- the owner's name, phone and store address (slug) stay theirs, directly or
-- through a change request
create or replace function public.fn_switch_guard_identity() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.fn_is_switched() then return new; end if;
  if tg_table_name = 'vendors' then
    if btrim(coalesce(new.phone, '')) <> btrim(coalesce(old.phone, ''))
       or btrim(coalesce(new.first_name, '')) <> btrim(coalesce(old.first_name, ''))
       or btrim(coalesce(new.last_name, '')) <> btrim(coalesce(old.last_name, ''))
       or new.slug is distinct from old.slug
       or new.onboarding_step is distinct from old.onboarding_step then
      raise sqlstate 'PT403' using message = 'switch_blocked';
    end if;
  elsif new.changes ?| array['phone', 'first_name', 'last_name', 'slug'] then
    raise sqlstate 'PT403' using message = 'switch_blocked';
  end if;
  return new;
end $$;
drop trigger if exists switch_guard_identity on public.vendors;
create trigger switch_guard_identity before update on public.vendors
  for each row execute function public.fn_switch_guard_identity();
drop trigger if exists switch_guard_identity on public.vendor_change_requests;
create trigger switch_guard_identity before insert or update on public.vendor_change_requests
  for each row execute function public.fn_switch_guard_identity();

-- ---------------------------------------------------------------------------
-- grants
-- ---------------------------------------------------------------------------
revoke all on function public.fn_user_can_switch(uuid) from public, anon, authenticated;
revoke all on function public.fn_switch_target_ok(uuid, uuid) from public, anon, authenticated;
revoke all on function public.fn_switch_valid(uuid, uuid, uuid) from public, anon, authenticated;
revoke all on function public.fn_switch_start(uuid, text, text, text) from public, anon;
revoke all on function public.fn_switch_check(uuid) from public, anon;
revoke all on function public.fn_switch_end(uuid) from public, anon;
grant execute on function public.fn_switch_start(uuid, text, text, text) to authenticated;
grant execute on function public.fn_switch_check(uuid) to authenticated;
grant execute on function public.fn_switch_end(uuid) to authenticated;
grant execute on function public.fn_switch_claims(), public.fn_is_switched(), public.fn_request_guard()
  to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.fn_request_guard';
notify pgrst, 'reload config';
notify pgrst, 'reload schema';

commit;
