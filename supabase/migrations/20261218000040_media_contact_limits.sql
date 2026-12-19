begin;

-- #72/#104/#105: contact bucket only takes the supported image/video types, capped at the video maximum (50 MB)
update storage.buckets
   set allowed_mime_types = array['image/jpeg','image/png','image/webp','image/gif','image/avif',
                                  'video/mp4','video/quicktime','video/webm','video/3gpp','video/x-matroska'],
       file_size_limit = 50000000
 where id = 'contact';

-- #73: also reclaim abandoned contact uploads under quarantine/ (older than 2 days)
CREATE OR REPLACE FUNCTION public.fn_media_cleanup_candidates(p_days integer DEFAULT 30, p_limit integer DEFAULT 500)
 RETURNS TABLE(bucket_id text, name text, size_bytes bigint, media_file_id uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $function$
begin
  return query
  with ref as (select distinct r.path from public.fn_media_referenced_paths() r)
  select o.bucket_id::text, o.name::text, coalesce((o.metadata->>'size')::bigint, 0), mf.id, o.created_at
    from storage.objects o
    left join public.media_files mf on mf.bucket = o.bucket_id and mf.path = o.name
   where o.bucket_id in ('media', 'documents', 'contact')
     and (
       (o.name ~ '^(u/|inbox/)' and o.created_at < now() - make_interval(days => greatest(p_days, 0)))
       or (o.bucket_id = 'contact' and o.name ~ '^quarantine/' and o.created_at < now() - interval '2 days')
     )
     and not exists (select 1 from ref where ref.path = o.name)
   order by o.created_at
   limit greatest(least(p_limit, 1000), 1);
end;
$function$
;

-- #101: evidence count/size guard
CREATE OR REPLACE FUNCTION public.fn_request_refund(p_order_id uuid, p_kind text, p_items jsonb, p_description text, p_evidence jsonb, p_resolution text DEFAULT 'refund'::text, p_replacements jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_order orders%rowtype;
  v_request_id uuid;
  v_item jsonb;
  v_oi record;
  v_already integer;
  v_qty integer;
  v_reason text;
  v_window_days integer;
  v_resolution text := coalesce(nullif(p_resolution, ''), 'refund');
  v_products uuid[] := '{}'::uuid[];
  v_rep jsonb;
  v_var record;
  v_settings jsonb;
  v_seen uuid[] := '{}'::uuid[];
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  -- #101: bound the evidence list (the UI allows 5 files)
  if p_evidence is not null and (jsonb_typeof(p_evidence) <> 'array'
      or jsonb_array_length(p_evidence) > 5 or octet_length(p_evidence::text) > 4000) then
    return jsonb_build_object('ok', false, 'reason', 'bad_evidence');
  end if;
  -- the order row is the lock every request creator takes before counting
  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if p_kind not in ('return', 'warranty') then
    return jsonb_build_object('ok', false, 'reason', 'bad_kind');
  end if;
  if v_order.delivered_at is null then
    return jsonb_build_object('ok', false, 'reason', 'not_delivered');
  end if;
  v_window_days := case when p_kind = 'return' then 14 else 30 end;
  if v_order.delivered_at + make_interval(days => v_window_days) < now() then
    return jsonb_build_object('ok', false, 'reason', 'window_expired', 'days', v_window_days);
  end if;
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_items');
  end if;
  if v_resolution not in ('refund', 'same_product', 'other_products') then
    return jsonb_build_object('ok', false, 'reason', 'bad_resolution');
  end if;

  -- 1) every returned line, before anything is saved
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'qty')::integer, 0);
    v_reason := coalesce(nullif(v_item->>'reason', ''), 'defect');
    select * into v_oi from public.order_items oi
      where oi.id = (v_item->>'order_item_id')::uuid and oi.order_id = p_order_id;
    if not found then
      return jsonb_build_object('ok', false, 'reason', 'item_not_in_order');
    end if;
    if v_qty <= 0 then
      return jsonb_build_object('ok', false, 'reason', 'qty_exceeded', 'order_item_id', v_oi.id, 'remaining', 0);
    end if;
    if v_reason not in ('defect', 'wrong_item', 'damaged', 'not_received', 'change_of_mind') then
      return jsonb_build_object('ok', false, 'reason', 'bad_reason');
    end if;
    -- requested across open requests never exceeds the purchased qty
    -- (a rejected or closed request frees its units again)
    select coalesce(sum(rri.qty), 0) into v_already
      from public.refund_request_items rri join public.refund_requests rr on rr.id = rri.refund_request_id
      where rri.order_item_id = v_oi.id and rr.status not in ('rejected', 'closed')
        and coalesce(rri.decision, '') <> 'reject';
    if v_already + v_qty > v_oi.qty then
      return jsonb_build_object('ok', false, 'reason', 'qty_exceeded',
        'order_item_id', v_oi.id, 'remaining', greatest(v_oi.qty - v_already, 0));
    end if;
    v_products := v_products || v_oi.product_id;
  end loop;

  -- 2) the replacement products (exchange only)
  if v_resolution <> 'refund' then
    select value into v_settings from public.settings where key = 'returns';
    if coalesce((v_settings->>'exchange_enabled')::boolean, true) = false then
      return jsonb_build_object('ok', false, 'reason', 'exchange_disabled');
    end if;
    if jsonb_array_length(coalesce(p_replacements, '[]'::jsonb)) = 0 then
      return jsonb_build_object('ok', false, 'reason', 'no_replacements');
    end if;
    if jsonb_array_length(p_replacements) > 10 then
      return jsonb_build_object('ok', false, 'reason', 'too_many_replacements');
    end if;
    for v_rep in select * from jsonb_array_elements(p_replacements) loop
      v_qty := coalesce((v_rep->>'qty')::integer, 0);
      if v_qty <= 0 or v_qty > 20 then
        return jsonb_build_object('ok', false, 'reason', 'bad_replacement_qty');
      end if;
      select v.id, v.product_id into v_var from public.variants v
       where v.id = nullif(v_rep->>'variant_id', '')::uuid;
      if not found then
        return jsonb_build_object('ok', false, 'reason', 'replacement_unavailable');
      end if;
      if v_var.id = any(v_seen) then
        return jsonb_build_object('ok', false, 'reason', 'duplicate_replacement');
      end if;
      v_seen := v_seen || v_var.id;
      if v_resolution = 'same_product' and not (v_var.product_id = any(v_products)) then
        return jsonb_build_object('ok', false, 'reason', 'not_same_product');
      end if;
      if not public.fn_variant_sellable(v_var.id, v_qty)
         or not exists (select 1 from public.v_storefront_products sp where sp.id = v_var.product_id and sp.is_listable) then
        return jsonb_build_object('ok', false, 'reason', 'replacement_unavailable', 'variant_id', v_var.id);
      end if;
    end loop;
  end if;

  -- 3) save
  insert into public.refund_requests (order_id, user_id, kind, description, evidence, status, resolution)
  values (p_order_id, v_uid, p_kind, left(coalesce(p_description, ''), 2000),
      coalesce(p_evidence, '[]'::jsonb), 'pending_admin', v_resolution)
  returning id into v_request_id;

  for v_item in select * from jsonb_array_elements(p_items) loop
    insert into public.refund_request_items (refund_request_id, order_item_id, qty, reason)
    values (v_request_id, (v_item->>'order_item_id')::uuid, (v_item->>'qty')::integer,
            coalesce(nullif(v_item->>'reason', ''), 'defect'));
  end loop;
  if v_resolution <> 'refund' then
    for v_rep in select * from jsonb_array_elements(p_replacements) loop
      insert into public.refund_replacements (refund_request_id, variant_id, product_id, qty)
      select v_request_id, v.id, v.product_id, (v_rep->>'qty')::integer
        from public.variants v where v.id = (v_rep->>'variant_id')::uuid;
    end loop;
  end if;

  insert into public.order_status_history (order_id, status, note)
  values (p_order_id, v_order.status, case when v_resolution = 'refund' then 'refund_requested' else 'exchange_requested' end);
  perform public.fn_refund_event(v_request_id, 'created', null,
    jsonb_build_object('source', 'customer', 'resolution', v_resolution));

  -- notify the customer + everyone who handles refunds
  perform public.fn_notify(v_uid, 'refund_submitted', jsonb_build_object(
    'ar', jsonb_build_object('title', case when v_resolution = 'refund' then 'تم استلام طلب الاسترجاع' else 'تم استلام طلب الاستبدال' end,
                             'body', 'ستراجع الإدارة طلبك قريبًا'),
    'en', jsonb_build_object('title', case when v_resolution = 'refund' then 'Refund request received' else 'Exchange request received' end,
                             'body', 'Your request is now under review'),
    'link', '/account/returns'));
  perform public.fn_notify(a.actor_id, 'refund_submitted_admin', jsonb_build_object(
    'ar', jsonb_build_object('title', case when v_resolution = 'refund' then 'طلب استرجاع جديد' else 'طلب استبدال جديد' end,
                             'body', 'الطلب ' || v_order.number),
    'en', jsonb_build_object('title', case when v_resolution = 'refund' then 'New refund request' else 'New exchange request' end,
                             'body', 'Order ' || v_order.number),
    'link', '/admin/refunds'))
    from (select id as actor_id from public.profiles where role = 'admin') a;

  return jsonb_build_object('ok', true, 'refund_request_id', v_request_id);
end $function$
;

commit;
