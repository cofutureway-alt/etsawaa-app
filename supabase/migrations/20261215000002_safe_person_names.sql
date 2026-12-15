-- Person names must never carry markup or code.
--
-- 2026-12-15 someone signed up with the name
--   '"><script src=https://xss.report/...></script>
-- straight into auth metadata. The site escaped it everywhere, but a name has
-- no reason to hold < > / " = and similar, so the database now refuses them for
-- every path (site forms, the auth API called directly, RPCs, admin tools).
-- Mirrors app/lib/person-name.ts — keep the two in step.

begin;

create or replace function public.fn_person_name_is_safe(p_name text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_name is null or (
    normalize(p_name, NFKC) !~ '[\u0001-\u001f\u007f‎‏‪-‮⁦-⁩]'
    and normalize(p_name, NFKC) !~ '[<>{}\[\]\\`"=;/@#$%^&*|~+]'
    and normalize(p_name, NFKC) !~* '(://|javascript:|script|on[a-z]+\s*=)'
  )
$$;

-- one trigger function for every table; TG_ARGV[0] names the column to check
create or replace function public.fn_guard_person_name()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_name text := to_jsonb(new) ->> tg_argv[0];
begin
  if not public.fn_person_name_is_safe(v_name) then
    raise exception 'name_invalid' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists profiles_safe_name on public.profiles;
create trigger profiles_safe_name
  before insert or update of full_name on public.profiles
  for each row execute function public.fn_guard_person_name('full_name');

drop trigger if exists user_addresses_safe_name on public.user_addresses;
create trigger user_addresses_safe_name
  before insert or update of full_name on public.user_addresses
  for each row execute function public.fn_guard_person_name('full_name');

drop trigger if exists orders_safe_ship_name on public.orders;
create trigger orders_safe_ship_name
  before insert or update of ship_name on public.orders
  for each row execute function public.fn_guard_person_name('ship_name');

-- auth metadata: signup (and later updateUser calls) with a bad name fail
-- before anything is stored. Google's own 'name' is checked as well.
create or replace function public.fn_guard_auth_user_name()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not public.fn_person_name_is_safe(new.raw_user_meta_data ->> 'full_name')
     or not public.fn_person_name_is_safe(new.raw_user_meta_data ->> 'name') then
    raise exception 'name_invalid' using errcode = '22023';
  end if;
  return new;
end $$;

drop trigger if exists auth_users_safe_name on auth.users;
create trigger auth_users_safe_name
  before insert or update of raw_user_meta_data on auth.users
  for each row execute function public.fn_guard_auth_user_name();

commit;
