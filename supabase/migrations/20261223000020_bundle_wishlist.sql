-- Favourite bundles: the heart on a bundle card. Rows belong to one shopper.
begin;
create table public.bundle_wishlist (
  user_id uuid not null references auth.users(id) on delete cascade,
  bundle_id uuid not null references public.bundles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, bundle_id)
);
create index bundle_wishlist_bundle_idx on public.bundle_wishlist (bundle_id);
alter table public.bundle_wishlist enable row level security;
revoke all on public.bundle_wishlist from anon, authenticated;
grant select, delete on public.bundle_wishlist to authenticated;
create policy bundle_wishlist_own_select on public.bundle_wishlist for select to authenticated using (user_id = (select auth.uid()));
create policy bundle_wishlist_own_delete on public.bundle_wishlist for delete to authenticated using (user_id = (select auth.uid()));
create policy audit_active_delete on public.bundle_wishlist as restrictive for delete to authenticated using (public.fn_actor_active());

create function public.fn_bundle_wish_toggle(p_bundle uuid, p_add_only boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid();
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if exists (select 1 from public.bundle_wishlist where user_id = v_uid and bundle_id = p_bundle) then
    if not p_add_only then delete from public.bundle_wishlist where user_id = v_uid and bundle_id = p_bundle; end if;
    return jsonb_build_object('added', p_add_only);
  end if;
  if not exists (select 1 from public.bundles where id = p_bundle and status = 'approved' and deleted_at is null) then
    return jsonb_build_object('error', 'unavailable'); end if;
  if (select count(*) from public.bundle_wishlist where user_id = v_uid) >= 200 then return jsonb_build_object('error', 'limit'); end if;
  insert into public.bundle_wishlist (user_id, bundle_id) values (v_uid, p_bundle) on conflict do nothing;
  return jsonb_build_object('added', true);
end $$;

create function public.fn_bundle_wishlist()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(j order by at desc), '[]'::jsonb) from (
    select public.fn_bundle_json(w.bundle_id, false) - 'review_note' - 'status' - 'paused' - 'submitted_at' as j, w.created_at as at
      from public.bundle_wishlist w join public.bundles b on b.id = w.bundle_id and b.deleted_at is null and b.status = 'approved'
     where w.user_id = auth.uid()) s
$$;
revoke all on function public.fn_bundle_wish_toggle(uuid, boolean), public.fn_bundle_wishlist() from public, anon, authenticated;
grant execute on function public.fn_bundle_wish_toggle(uuid, boolean), public.fn_bundle_wishlist() to authenticated, service_role;
commit;
