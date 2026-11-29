-- Review/apply separately. Patch installed bodies; never restore historical ones.
begin;

do $patch$
declare source text; revised text;
begin
  source := pg_get_functiondef('public.fn_expire_grace()'::regprocedure);
  revised := regexp_replace(source, 'if\s+not public\.is_admin\(\)\s+then',
    'if auth.uid() is not null and not public.is_admin() then', 'i');
  if revised = source then raise exception 'grace identity patch did not match'; end if;
  source := revised;
  -- Signup needs only ID. At the deadline an UNVERIFIED store must have all three
  -- documents (rejected ones do not count). Verified stores are never expired here.
  revised := regexp_replace(source, 'verification_status\s*=\s*''unverified''',
    $rule$verification_status = 'unverified'
      and exists (select 1 from (values ('national_id'), ('commercial_register'), ('tax_card')) required(type)
        where not exists (select 1 from public.vendor_documents d
          where d.vendor_id = public.vendors.id and d.type = required.type and d.status is distinct from 'rejected'))$rule$, 'i');
  if revised = source then raise exception 'grace documents patch did not match'; end if;
  execute revised;
end $patch$;
revoke execute on function public.fn_expire_grace() from public, anon, authenticated;

-- These are internal calls, not browser RPCs. Explicit service grants survive.
revoke execute on function public.fn_notify_vendor_new_order(uuid),
  public.fn_ads_notify_admins(public.ad_orders), public.fn_cart_resolve(uuid),
  public.fn_resolve_role(text), public.fn_packaging_order_cap_reached(uuid),
  public.fn_signup_phone_taken(text), public.fn_media_usage(text)
  from public, anon, authenticated;
grant execute on function public.fn_signup_phone_taken(text), public.fn_media_usage(text) to service_role;

-- Public views used this helper. Inline its boolean expression in the installed
-- views before closing the RPC, preserving all other columns and predicates.
do $patch$
declare v regclass; source text; revised text;
begin
  foreach v in array array['public.v_storefront_stores'::regclass, 'public.v_storefront_products'::regclass] loop
    source := pg_get_viewdef(v, true);
    revised := regexp_replace(source, '(public\.)?fn_vendor_team_owned\((v\.)?owner_id\)',
      '(exists (select 1 from public.profiles team_owner where team_owner.id = v.owner_id and team_owner.role in (''admin'', ''staff'')))', 'g');
    if revised = source then raise exception 'team view patch did not match: %', v; end if;
    execute format('create or replace view %s as %s', v, revised);
  end loop;
end $patch$;
revoke execute on function public.fn_vendor_team_owned(uuid) from public, anon, authenticated;

revoke execute on function public.fn_ad_event(uuid, text) from public, anon, authenticated;

-- Expose the existing public banner association for exact placement tracking.
do $patch$
declare source text; revised text;
begin
  source := pg_get_viewdef('public.v_active_ads'::regclass, true);
  if source ~ 'ac\.banner_id' then return; end if;
  revised := regexp_replace(source, '(\s+FROM\s+(public\.)?ad_campaigns\s+ac)', ', ac.banner_id\1', 'i');
  if revised = source then raise exception 'active ad banner association patch did not match'; end if;
  execute 'create or replace view public.v_active_ads as ' || revised;
end $patch$;

create table public.ad_event_dedupe (
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  visitor_hash text not null check (visitor_hash ~ '^[a-f0-9]{64}$'),
  kind text not null check (kind in ('view', 'click')),
  day date not null,
  primary key (campaign_id, visitor_hash, kind, day)
);
create index ad_event_dedupe_day_idx on public.ad_event_dedupe(day);
alter table public.ad_event_dedupe enable row level security;
revoke all on public.ad_event_dedupe from public, anon, authenticated;

create table public.ad_campaign_daily (
  campaign_id uuid not null references public.ad_campaigns(id) on delete cascade,
  day date not null,
  views integer not null default 0 check (views >= 0),
  clicks integer not null default 0 check (clicks >= 0),
  primary key (campaign_id, day)
);
alter table public.ad_campaign_daily enable row level security;
revoke all on public.ad_campaign_daily from public, anon, authenticated;
grant select on public.ad_campaign_daily to authenticated;
create policy ad_daily_read on public.ad_campaign_daily for select to authenticated using (
  public.is_admin() or public.has_permission('ads.manage') or exists (
    select 1 from public.ad_campaigns c where c.id = campaign_id and c.vendor_id = public.own_vendor_id()
  )
);

-- A campaign lock serializes totals, dedupe and the CPM cap in one transaction.
-- Day is computed here in Cairo time, never accepted from the browser/server caller.
create function public.fn_record_ad_event(p_campaign uuid, p_kind text, p_visitor_hash text, p_placement text)
returns void language plpgsql security definer set search_path = public as $$
declare c public.ad_campaigns%rowtype; today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if p_kind is null or p_kind not in ('view', 'click') or p_visitor_hash is null or p_visitor_hash !~ '^[a-f0-9]{64}$' then return; end if;
  select * into c from public.ad_campaigns where id = p_campaign for update;
  if not found or c.status <> 'active' or c.ends_at <= now() or c.started_at > now()
    or c.placement is distinct from p_placement then return; end if;
  insert into public.ad_event_dedupe(campaign_id, visitor_hash, kind, day)
    values (c.id, p_visitor_hash, p_kind, today) on conflict do nothing;
  if not found then return; end if;
  update public.ad_campaigns set
    impressions = impressions + case when p_kind = 'view' then 1 else 0 end,
    clicks = clicks + case when p_kind = 'click' then 1 else 0 end,
    status = case when p_kind = 'view' and impressions_limit is not null
      and impressions + 1 >= impressions_limit then 'expired' else status end
    where id = c.id;
  insert into public.ad_campaign_daily(campaign_id, day, views, clicks)
    values (c.id, today, case when p_kind = 'view' then 1 else 0 end, case when p_kind = 'click' then 1 else 0 end)
    on conflict (campaign_id, day) do update set
      views = ad_campaign_daily.views + excluded.views, clicks = ad_campaign_daily.clicks + excluded.clicks;
end $$;
revoke all on function public.fn_record_ad_event(uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.fn_record_ad_event(uuid, text, text, text) to service_role;

create function public.fn_cleanup_ad_event_dedupe() returns void
language sql security definer set search_path = public as $$
  delete from public.ad_event_dedupe where day < (now() at time zone 'Africa/Cairo')::date - 3;
$$;
revoke all on function public.fn_cleanup_ad_event_dedupe() from public, anon, authenticated;
grant execute on function public.fn_cleanup_ad_event_dedupe() to service_role;

create table public.app_error_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  route text not null, method text not null, status integer not null,
  code text not null, message text not null check (length(message) <= 500),
  user_id uuid null, request_id uuid not null
);
create index app_error_logs_created_idx on public.app_error_logs(created_at desc);
create index app_error_logs_route_created_idx on public.app_error_logs(route, created_at desc);
alter table public.app_error_logs enable row level security;
revoke all on public.app_error_logs from public, anon, authenticated;
grant select on public.app_error_logs to authenticated;
grant insert on public.app_error_logs to service_role;
create policy app_errors_admin_read on public.app_error_logs for select to authenticated
  using (public.is_admin() or public.has_permission('settings.view'));
create function public.fn_cleanup_app_error_logs() returns void
language sql security definer set search_path = public as $$
  delete from public.app_error_logs where created_at < now() - interval '30 days';
$$;
revoke all on function public.fn_cleanup_app_error_logs() from public, anon, authenticated;
grant execute on function public.fn_cleanup_app_error_logs() to service_role;

do $patch$
declare source text; revised text;
begin
  source := pg_get_functiondef('public.fn_set_cod_collected(uuid)'::regprocedure);
  -- Lock order + its parts before checking, preserving installed permissions,
  -- payment checks, history and any other installed behavior.
  revised := regexp_replace(source, '(update\s+public\.orders\s+set\s+payment_status\s*=\s*''cod_collected'')',
    $guard$perform 1 from public.orders where id = p_order_id for update;
  if exists (select 1 from public.orders where id = p_order_id and payment_status = 'cod_collected') then
    return jsonb_build_object('ok', false, 'reason', 'already_collected');
  end if;
  perform 1 from public.order_vendor_groups where order_id = p_order_id for update;
  if not exists (select 1 from public.order_vendor_groups where order_id = p_order_id)
    or exists (select 1 from public.order_vendor_groups where order_id = p_order_id and status is distinct from 'delivered') then
    return jsonb_build_object('ok', false, 'reason', 'not_delivered');
  end if;
  \1$guard$, 'i');
  if revised = source then raise exception 'COD delivery patch did not match'; end if;
  execute revised;
end $patch$;
commit;
