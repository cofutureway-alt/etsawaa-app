begin;

create or replace function public.fn_log_document(
  p_order_id uuid, p_doc_type text, p_vendor_id uuid, p_copies integer
) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_vendor_id uuid := public.own_vendor_id();
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;

  insert into public.order_documents (order_id, vendor_id, doc_type, copies, printed_by)
  select o.id, p_vendor_id, p_doc_type,
         greatest(1, least(coalesce(p_copies, 1), 50)), v_uid
  from public.orders o
  where o.id = p_order_id
    and (
      public.has_permission('orders.view')
      or (
        p_vendor_id = v_vendor_id
        and p_doc_type in ('invoice_vendor', 'label_vendor')
        and exists (
          select 1 from public.order_vendor_groups g
          where g.order_id = o.id and g.vendor_id = v_vendor_id
        )
      )
    );

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.fn_log_document(uuid, text, uuid, integer) from public, anon;
grant execute on function public.fn_log_document(uuid, text, uuid, integer) to authenticated;

commit;
