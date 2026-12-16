-- Refusal tests for 20261216000001_account_switch. Run inside a transaction that
-- is ROLLED BACK (never commit): begin; [migration without begin/commit]; this file; rollback;
do $test$
declare
  v_admin uuid; v_staff uuid; v_customer uuid;
  v_vendor uuid; v_owner uuid;
  s_admin uuid := gen_random_uuid(); s_staff uuid := gen_random_uuid();
  r jsonb; v_id uuid; n int; v_path text;

begin
  select id into v_admin from public.profiles where role = 'admin' and status = 'active' limit 1;
  select v.id, v.owner_id into v_vendor, v_owner from public.vendors v join public.profiles p on p.id = v.owner_id
   where v.status = 'active' and p.role = 'vendor' and p.status = 'active' limit 1;
  select id into v_customer from public.profiles where role = 'customer' and status = 'active' and id <> v_owner limit 1;
  select id into v_staff from public.profiles where role = 'staff' and status = 'active' limit 1;
  assert v_admin is not null and v_vendor is not null and v_customer is not null and v_staff is not null, 'fixtures missing';
  insert into auth.sessions (id, user_id, created_at, updated_at) values (s_admin, v_admin, now(), now()), (s_staff, v_staff, now(), now());
  delete from public.user_permissions where user_id = v_staff and permission = 'vendors.switch';

  -- a customer cannot start one
  perform set_config('request.jwt.claims', json_build_object('sub', v_customer, 'role', 'authenticated', 'session_id', s_staff)::text, true);
  r := public.fn_switch_start(v_vendor, 'test reason');
  assert r->>'reason' = 'forbidden', 'customer: ' || r::text;

  -- staff without the permission cannot
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated', 'session_id', s_staff)::text, true);
  r := public.fn_switch_start(v_vendor, 'test reason');
  assert r->>'reason' = 'forbidden', 'staff without permission: ' || r::text;

  insert into public.user_permissions (user_id, permission, granted) values (v_staff, 'vendors.switch', true);
  r := public.fn_switch_start(v_vendor, 'x');
  assert r->>'reason' = 'reason_required', 'short reason: ' || r::text;

  -- never into an admin or staff owner, a blocked owner, or an unfinished store
  update public.profiles set role = 'staff' where id = v_owner;
  r := public.fn_switch_start(v_vendor, 'test reason');
  assert r->>'reason' = 'target_not_allowed', 'staff target: ' || r::text;
  update public.profiles set role = 'admin' where id = v_owner;
  r := public.fn_switch_start(v_vendor, 'test reason');
  assert r->>'reason' = 'target_not_allowed', 'admin target: ' || r::text;
  update public.profiles set role = 'vendor', status = 'blocked' where id = v_owner;
  r := public.fn_switch_start(v_vendor, 'test reason');
  assert r->>'reason' = 'target_not_allowed', 'blocked target: ' || r::text;
  update public.profiles set status = 'active' where id = v_owner;

  -- allowed
  r := public.fn_switch_start(v_vendor, 'test reason');
  assert (r->>'ok')::boolean, 'start: ' || r::text;
  v_id := (r->>'id')::uuid;
  assert public.fn_switch_check(v_id), 'check';

  -- another person cannot use or end it
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated', 'session_id', s_admin)::text, true);
  assert not public.fn_switch_check(v_id), 'foreign check';
  perform public.fn_switch_end(v_id);
  assert exists (select 1 from public.account_switches where id = v_id and ended_at is null), 'foreign end';

  -- the table itself is closed
  begin
    perform set_config('role', 'authenticated', true);
    perform count(*) from public.account_switches;
    raise exception 'account_switches is readable';
  exception when insufficient_privilege then null;
  end;
  perform set_config('role', 'postgres', true);

  -- as the merchant token
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated',
    'session_id', v_id, 'switch_id', v_id, 'switch_staff', v_staff)::text, true);
  perform set_config('request.method', 'POST', true);
  perform set_config('request.path', '/rpc/fn_save_product', true);
  perform public.fn_request_guard();
  assert exists (select 1 from public.audit_logs where switch_id = v_id and action = 'switch.write'
                  and actor = v_staff and acting_as = v_owner), 'write not attributed to staff';
  perform public.fn_audit('switch.test', 'vendors', v_vendor::text, null, null);
  assert exists (select 1 from public.audit_logs where switch_id = v_id and action = 'switch.test' and actor = v_staff), 'fn_audit attribution';

  foreach v_path in array array['/rpc/fn_request_withdrawal', '/rpc/fn_cancel_withdrawal', '/rpc/fn_accept_legal',
    '/rpc/fn_vendor_onboard', '/rpc/fn_vendor_autosave', '/rpc/fn_vendor_resubmit_verification',
    '/rpc/fn_vendor_place_ad_order', '/rpc/fn_vendor_place_packaging_order', '/rpc/fn_vendor_place_service_order',
    '/rpc/fn_vendor_pay_service_wallet', '/rpc/fn_switch_start', '/rpc/fn_anything_new',
    '/profiles', '/withdrawal_requests', '/user_addresses', '/vendor_documents', '/legal_acceptances', '/notifications'] loop
    perform set_config('request.path', v_path, true);
    begin
      perform public.fn_request_guard();
      raise exception 'allowed: %', v_path;
    exception when sqlstate 'PT403' then null;
    end;
  end loop;
  perform set_config('request.method', 'DELETE', true);
  perform set_config('request.path', '/vendors', true);
  begin
    perform public.fn_request_guard();
    raise exception 'allowed: delete vendors';
  exception when sqlstate 'PT403' then null;
  end;

  -- the second lock holds even without the guard
  begin
    insert into public.withdrawal_requests default values; raise exception 'withdrawal written';
  exception when sqlstate 'PT403' then null;
  end;
  begin
    update public.vendors set phone = '01099999999' where id = v_vendor; raise exception 'phone changed';
  exception when sqlstate 'PT403' then null;
  end;
  begin
    insert into public.vendor_change_requests (vendor_id, changes, previous, requested_by)
      values (v_vendor, '{"phone":"01099999999"}', '{}', v_owner); raise exception 'phone change requested';
  exception when sqlstate 'PT403' then null;
  end;

  -- identity documents and buyer data are invisible
  insert into public.user_addresses (user_id, full_name, phone, governorate_id, area_id, address1)
    select v_owner, 'Test Name', '01000000000', a.governorate_id, a.id, 'street' from public.areas a limit 1;
  perform set_config('role', 'authenticated', true);
  select count(*) into n from public.user_addresses; assert n = 0, 'addresses visible';
  select count(*) into n from public.vendor_documents; assert n = 0, 'documents visible';
  select count(*) into n from public.customer_wallets; assert n = 0, 'wallet visible';
  select count(*) into n from storage.objects where bucket_id = 'documents'; assert n = 0, 'private files visible';
  perform set_config('role', 'postgres', true);

  -- revoking the permission ends it at once
  perform set_config('request.method', 'GET', true);
  perform set_config('request.path', '/products', true);
  perform public.fn_request_guard();
  update public.user_permissions set granted = false where user_id = v_staff and permission = 'vendors.switch';
  begin
    perform public.fn_request_guard(); raise exception 'revoked still works';
  exception when sqlstate 'PT403' then null;
  end;
  update public.user_permissions set granted = true where user_id = v_staff and permission = 'vendors.switch';

  -- signing out (the Auth session goes) ends it
  delete from auth.sessions where id = s_staff;
  begin
    perform public.fn_request_guard(); raise exception 'signed out still works';
  exception when sqlstate 'PT403' then null;
  end;
  insert into auth.sessions (id, user_id, created_at, updated_at) values (s_staff, v_staff, now(), now());

  -- returning ends it
  perform set_config('request.jwt.claims', json_build_object('sub', v_staff, 'role', 'authenticated', 'session_id', s_staff)::text, true);
  perform public.fn_switch_end(v_id);
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'role', 'authenticated',
    'session_id', v_id, 'switch_id', v_id, 'switch_staff', v_staff)::text, true);
  begin
    perform public.fn_request_guard(); raise exception 'ended still works';
  exception when sqlstate 'PT403' then null;
  end;
  -- sub-roles decide, exactly as has_permission() does
  delete from public.user_permissions where user_id = v_staff and permission = 'vendors.switch';
  insert into public.roles (slug, name_ar, name_en, permissions) values ('role_switchtest', 'x', 'x', '["vendors.switch"]');
  update public.profiles set staff_role = 'role_switchtest' where id = v_staff;
  assert public.fn_user_can_switch(v_staff), 'sub-role grant';
  update public.roles set permissions = '[]' where slug = 'role_switchtest';
  update public.roles set permissions = permissions || '["vendors.switch"]'::jsonb where slug = 'staff';
  assert not public.fn_user_can_switch(v_staff), 'base staff role must not leak into a sub-role';
  raise notice 'ACCOUNT SWITCH TESTS PASSED';
end $test$;
