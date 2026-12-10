-- Seller panel: how many of the store's orders sit in each status.
-- Feeds the status tabs on "طلبات متجري", the sidebar counter and the
-- "tasks" list on the dashboard (new orders + when the oldest one arrived).
-- SECURITY DEFINER scoped to own_vendor_id(), like fn_vendor_orders_page.
begin;

create or replace function public.fn_vendor_order_counts()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_vendor uuid := public.own_vendor_id();
  v_counts jsonb;
  v_all int;
  v_oldest timestamptz;
begin
  if v_vendor is null then
    return jsonb_build_object('ok', false, 'reason', 'no_vendor');
  end if;

  select coalesce(jsonb_object_agg(status, n), '{}'::jsonb), coalesce(sum(n), 0)::int
    into v_counts, v_all
    from (select g.status, count(*)::int as n
            from public.order_vendor_groups g
           where g.vendor_id = v_vendor
           group by g.status) s;

  select min(g.created_at) into v_oldest
    from public.order_vendor_groups g
   where g.vendor_id = v_vendor and g.status = 'pending';

  return jsonb_build_object('ok', true, 'counts', v_counts, 'all', v_all, 'oldest_pending', v_oldest);
end;
$$;

revoke all on function public.fn_vendor_order_counts() from public, anon;
grant execute on function public.fn_vendor_order_counts() to authenticated;

commit;
