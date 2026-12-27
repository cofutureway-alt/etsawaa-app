begin;

-- Sales for the Hug administrator home (site and team app), since the start and in the running Cairo month.
-- Merchants' stores only, the same rule as the product numbers: goods from a store that a staff or administrator
-- account owns are left out, and an order with nothing else in it is not counted at all.
-- An order counts on the Cairo day it was made when it is live, not cancelled, not waiting for payment and not
-- refunded (the same orders as the admin money pages). Amounts are in piastres.
--   total       = goods after discount + shipping + cash on delivery fee
--   in_progress = every counted order that is not completed; shipping = the part of it that left the store
--   paid        = orders the customer has paid for = merchants + commission + fees
create or replace function public.fn_portal_sales(p_day date)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with sold as (
    select (o.created_at at time zone 'Africa/Cairo')::date >= date_trunc('month', p_day::timestamp)::date as in_month,
           o.status = 'completed' as completed,
           o.payment_status in ('paid', 'cod_collected') as paid,
           o.total_piastres - g.left_out as total, g.merchants, g.commission, g.shipping
    from public.orders o
    cross join lateral (
      select count(*) filter (where counted) as stores,
             coalesce(sum(net) filter (where not counted), 0) as left_out,
             coalesce(sum(net - commission_piastres) filter (where counted), 0) as merchants,
             coalesce(sum(commission_piastres) filter (where counted), 0) as commission,
             coalesce(bool_or(counted and status in ('handed_to_carrier', 'out_for_delivery')), false) as shipping
      from (
        select i.status, i.commission_piastres, i.items_subtotal_piastres - i.discount_piastres as net,
               i.status <> 'cancelled' and coalesce(p.role, '') not in ('staff', 'admin') as counted
        from public.order_vendor_groups i
        join public.vendors v on v.id = i.vendor_id
        left join public.profiles p on p.id = v.owner_id
        where i.order_id = o.id
      ) parts
    ) g
    where o.payment_mode = 'live' and o.status in ('processing', 'on_hold', 'completed')
      and o.payment_status not in ('refunded', 'partially_refunded')
      and o.created_at < ((p_day + 1)::timestamp at time zone 'Africa/Cairo')
      and g.stores > 0
  ),
  spans as (
    select span, jsonb_build_object(
      'orders', count(s.total), 'total_piastres', coalesce(sum(s.total), 0),
      'completed_orders', count(*) filter (where s.completed),
      'completed_piastres', coalesce(sum(s.total) filter (where s.completed), 0),
      'in_progress_orders', count(*) filter (where not s.completed),
      'in_progress_piastres', coalesce(sum(s.total) filter (where not s.completed), 0),
      'shipping_orders', count(*) filter (where not s.completed and s.shipping),
      'shipping_piastres', coalesce(sum(s.total) filter (where not s.completed and s.shipping), 0),
      'paid_orders', count(*) filter (where s.paid),
      'paid_piastres', coalesce(sum(s.total) filter (where s.paid), 0),
      'merchants_piastres', coalesce(sum(s.merchants) filter (where s.paid), 0),
      'commission_piastres', coalesce(sum(s.commission) filter (where s.paid), 0),
      'fees_piastres', coalesce(sum(s.total - s.merchants - s.commission) filter (where s.paid), 0)) as numbers
    from (values ('all'), ('month')) k(span)
    left join sold s on k.span = 'all' or s.in_month
    group by span
  )
  select jsonb_build_object('as_of', to_char(p_day, 'YYYY-MM-DD'), 'sales', jsonb_object_agg(span, numbers)) from spans
$$;
revoke all on function public.fn_portal_sales(date) from public, anon, authenticated;
grant execute on function public.fn_portal_sales(date) to service_role;

commit;
