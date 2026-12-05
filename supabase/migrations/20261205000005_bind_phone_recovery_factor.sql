begin;

-- A reset may use only the verified phone currently attached to this account.
-- Lock that profile before touching codes so a concurrent change serializes
-- with issuance and consumption. Signup and checkout have separate purposes.
create function public.fn_lock_phone_recovery_factor(p_user uuid, p_phone text)
returns timestamptz language plpgsql set search_path = '' as $$
declare verified_since timestamptz;
begin
  select greatest(p.phone_verified_at, v.verified_at) into verified_since
  from public.profiles p
  join public.user_verified_phones v on v.user_id = p.id and v.phone = p.phone
  where p.id = p_user and p.phone = p_phone and p.status = 'active'
    and p.phone_verified_at is not null
  for share of p;
  return verified_since;
end $$;
revoke all on function public.fn_lock_phone_recovery_factor(uuid, text) from public, anon, authenticated;

create or replace function public.fn_issue_phone_code(p_id uuid, p_phone text, p_purpose text, p_user uuid, p_hash text, p_ip text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare last_at timestamptz; recent integer; daily integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('phone-code:' || p_phone, 0));
  if p_purpose = 'reset' and public.fn_lock_phone_recovery_factor(p_user, p_phone) is null then
    return jsonb_build_object('ok', false, 'reason', 'send_failed');
  end if;
  if p_user is not null and exists(select 1 from public.profiles where id = p_user and status = 'blocked') then
    return jsonb_build_object('ok', false, 'reason', 'send_failed');
  end if;
  select max(created_at), count(*) filter(where created_at > now() - interval '10 minutes'), count(*)
  into last_at, recent, daily from public.phone_codes
  where phone = p_phone and created_at > now() - interval '1 day';
  if last_at > now() - interval '60 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'too_soon', 'resendIn', ceil(extract(epoch from last_at + interval '60 seconds' - now())));
  end if;
  if recent >= 3 or daily >= 10 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
  update public.phone_codes set consumed_at = now()
  where phone = p_phone and purpose = p_purpose and consumed_at is null;
  insert into public.phone_codes(id, phone, purpose, user_id, code_hash, expires_at, ip)
  values(p_id, p_phone, p_purpose, p_user, p_hash, now() + interval '10 minutes', p_ip);
  return jsonb_build_object('ok', true, 'id', p_id);
end $$;

create or replace function public.fn_check_phone_code(p_phone text, p_purpose text, p_code text, p_user uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare c public.phone_codes%rowtype; verified_since timestamptz;
begin
  if p_purpose = 'reset' then
    verified_since := public.fn_lock_phone_recovery_factor(p_user, p_phone);
    if verified_since is null then return jsonb_build_object('ok', false, 'reason', 'expired'); end if;
  end if;
  select * into c from public.phone_codes
  where phone = p_phone and purpose = p_purpose and consumed_at is null and code_hash <> 'pending'
    and (p_user is null or user_id = p_user)
  order by created_at desc, id desc limit 1 for update;
  if not found or c.expires_at <= now() or c.created_at < verified_since then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if c.attempts >= 5 then return jsonb_build_object('ok', false, 'reason', 'too_many_tries'); end if;
  if exists(select 1 from public.profiles where id = c.user_id and status = 'blocked') then
    return jsonb_build_object('ok', false, 'reason', 'expired');
  end if;
  if c.code_hash is distinct from encode(sha256(convert_to(c.id::text || ':' || btrim(p_code), 'UTF8')), 'hex') then
    update public.phone_codes set attempts = attempts + 1 where id = c.id;
    return jsonb_build_object('ok', false, 'reason', case when c.attempts + 1 >= 5 then 'too_many_tries' else 'wrong' end);
  end if;
  update public.phone_codes set consumed_at = now() where id = c.id and consumed_at is null;
  return jsonb_build_object('ok', true, 'userId', c.user_id);
end $$;

create function public.fn_invalidate_phone_recovery_codes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.phone_codes set consumed_at = now()
  where user_id = old.id and phone = old.phone and purpose = 'reset' and consumed_at is null;
  return new;
end $$;
revoke all on function public.fn_invalidate_phone_recovery_codes() from public, anon, authenticated;
create trigger profiles_invalidate_phone_recovery after update of phone on public.profiles
  for each row when (old.phone is distinct from new.phone)
  execute function public.fn_invalidate_phone_recovery_codes();

revoke all on function public.fn_issue_phone_code(uuid, text, text, uuid, text, text) from public, anon, authenticated;
revoke all on function public.fn_check_phone_code(text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.fn_issue_phone_code(uuid, text, text, uuid, text, text),
  public.fn_check_phone_code(text, text, text, uuid) to service_role;

commit;
