begin;

-- L74/L119/L82 base kept from 20261218000090, plus L86 (X-173cbf0ccd): reject unsafe link_url schemes (only http(s) and root-relative paths).
CREATE OR REPLACE FUNCTION public.fn_vendor_place_ad_order(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_vendor public.vendors%rowtype;
  v_key uuid := nullif(p_payload->>'attempt_key', '')::uuid;
  v_method text := coalesce(p_payload->>'method', 'card');
  v_pkg public.ad_packages%rowtype;
  v_existing public.ad_orders%rowtype;
  v_item jsonb; v_place public.ad_placements%rowtype;
  v_assign jsonb := coalesce(p_payload->'assignments', '[]'::jsonb);
  v_a jsonb; v_n int; v_price int; v_order public.ad_orders%rowtype; v_wallet public.wallets%rowtype;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_vendor from public.vendors where id = public.own_vendor_id();
  if v_vendor.id is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_vendor.status <> 'active' then return jsonb_build_object('ok', false, 'reason', 'store_not_active'); end if;
  if v_key is null then return jsonb_build_object('ok', false, 'reason', 'attempt_key_required'); end if;
  select * into v_existing from public.ad_orders where attempt_key = v_key;
  if found then
    if v_existing.vendor_id <> v_vendor.id then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'number', v_existing.number, 'status', v_existing.status,
      'amount_piastres', v_existing.amount_piastres, 'method', v_existing.payment_method);
  end if;
  if v_method not in ('card', 'wallet') then return jsonb_build_object('ok', false, 'reason', 'bad_method'); end if;
  select * into v_pkg from public.ad_packages where id = nullif(p_payload->>'package_id', '')::uuid;
  if not found or not v_pkg.is_active or v_pkg.visibility <> 'vendors' then return jsonb_build_object('ok', false, 'reason', 'package_unavailable'); end if;

  -- every assignment must be for a placement the package contains
  if exists (select 1 from jsonb_array_elements(v_assign) a
              where not exists (select 1 from jsonb_array_elements(v_pkg.items) i where i->>'placement' = a->>'placement')) then
    return jsonb_build_object('ok', false, 'reason', 'placement_not_in_package');
  end if;

  -- every slot of every item filled with what that placement needs
  for v_item in select * from jsonb_array_elements(v_pkg.items) loop
    select * into v_place from public.ad_placements where code = v_item->>'placement';
    if not found then return jsonb_build_object('ok', false, 'reason', 'bad_package'); end if;
    select count(*) into v_n from jsonb_array_elements(v_assign) a where a->>'placement' = v_place.code;
    if v_n > coalesce((v_item->>'count')::int, 1) or (v_place.kind <> 'service' and v_n <> coalesce((v_item->>'count')::int, 1)) then
      return jsonb_build_object('ok', false, 'reason', 'slots_incomplete', 'placement', v_place.code);
    end if;
    for v_a in select a from jsonb_array_elements(v_assign) a where a->>'placement' = v_place.code loop
      if v_place.needs_product then
        if not exists (select 1 from public.products p where p.id = nullif(v_a->>'product_id', '')::uuid
                        and p.vendor_id = v_vendor.id and p.status = 'approved' and p.deleted_at is null) then
          return jsonb_build_object('ok', false, 'reason', 'bad_product', 'placement', v_place.code);
        end if;
      end if;
      if v_place.code = 'offer_campaign' and not exists (select 1 from public.v_storefront_products sp
           where sp.id = nullif(v_a->>'product_id', '')::uuid and (sp.has_sale or coalesce(sp.event_percent, 0) > 0)) then
        return jsonb_build_object('ok', false, 'reason', 'not_discounted');
      end if;
      if v_place.needs_image and coalesce(v_a->>'image_path', '') !~ ('^u/' || auth.uid()::text || '/') then
        return jsonb_build_object('ok', false, 'reason', 'image_required', 'placement', v_place.code);
      end if;
      if v_place.code = 'home_section' and coalesce(v_a->>'section', '') not in ('best', 'discounts', 'best_selling', 'top_rated', 'recent') then
        return jsonb_build_object('ok', false, 'reason', 'bad_section');
      end if;
      if v_place.code = 'category_featured'  -- banner slots are filled by the admin
         and not exists (select 1 from public.categories c where c.id = nullif(v_a->>'category_id', '')::uuid and c.deleted_at is null) then
        return jsonb_build_object('ok', false, 'reason', 'bad_category');
      end if;
      if v_place.code = 'home_spot' and coalesce(v_a->>'spot', '') <> '' and coalesce(v_a->>'spot', '') not in ('after_brands', 'after_categories', 'after_best', 'after_best_selling',
           'after_top_rated', 'after_vendors', 'after_recent', 'bottom') then
        return jsonb_build_object('ok', false, 'reason', 'bad_spot');
      end if;
      if v_place.code = 'popup' and jsonb_array_length(coalesce(v_item->'templates', '[]'::jsonb)) > 0
         and not (coalesce(v_item->'templates', '[]'::jsonb) ? coalesce(v_a->>'template', '')) then
        return jsonb_build_object('ok', false, 'reason', 'bad_template');
      end if;
      if nullif(btrim(coalesce(v_a->>'link_url', '')), '') is not null
         and btrim(v_a->>'link_url') !~* '^(https?://[^[:space:]]+|/(?![/\\])[^[:space:]]*)$' then
        return jsonb_build_object('ok', false, 'reason', 'bad_link', 'placement', v_place.code);
      end if;
    end loop;
  end loop;

  v_price := public.fn_ad_package_price(v_pkg);
  insert into public.ad_orders (number, attempt_key, vendor_id, package_id, package_snapshot, assignments, amount_piastres,
      payment_method, status, payment_status, notes, created_by)
  values ('AD-' || to_char(now(), 'YY') || lpad(nextval('public.ad_order_seq')::text, 6, '0'), v_key, v_vendor.id, v_pkg.id,
      to_jsonb(v_pkg) || jsonb_build_object('charged_piastres', v_price), v_assign, v_price, v_method,
      'pending_payment', 'unpaid', left(coalesce(p_payload->>'notes', ''), 1000), auth.uid())
  returning * into v_order;

  if v_method = 'wallet' or v_price = 0 then
    if v_price > 0 then
      select * into v_wallet from public.wallets where vendor_id = v_vendor.id for update;
      if coalesce(v_wallet.available_piastres, 0) < v_price then
        raise exception 'insufficient_balance' using errcode = 'P0001';
      end if;
      perform public.fn_post_transaction(v_vendor.id, 'ad_purchase', -v_price, 'ad:' || v_order.number,
        'Ad package ' || v_pkg.name_en || ' (' || v_order.number || ')', null, null, jsonb_build_object('ad_order', v_order.id));
    end if;
    update public.ad_orders set status = 'in_review', payment_status = 'paid', paid_at = now() where id = v_order.id returning * into v_order;
    perform public.fn_ads_notify_admins(v_order);
  end if;
  perform public.fn_audit('ads.order_placed', 'ad_orders', v_order.id::text, null,
    jsonb_build_object('number', v_order.number, 'amount_piastres', v_price, 'method', v_method));
  return jsonb_build_object('ok', true, 'number', v_order.number, 'status', v_order.status, 'amount_piastres', v_price, 'method', v_method);
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
end $function$;

-- L74/L119/L82 base kept from 20261218000090, plus L76 (X-66b8d0f9ae): never approve a test-mode paid ad order or refund test money; L86 (X-173cbf0ccd): validate/neutralize unsafe banner link_url schemes on approval.
CREATE OR REPLACE FUNCTION public.fn_admin_decide_ad_order(p_order_id uuid, p_decision text, p_reason text DEFAULT NULL::text, p_refund_method text DEFAULT 'wallet'::text, p_banners jsonb DEFAULT '[]'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order public.ad_orders%rowtype; v_days int; v_a jsonb; v_place public.ad_placements%rowtype;
  v_banner uuid; v_camp uuid; v_owner uuid; v_pos int := 0; v_details jsonb; v_method text; v_wr uuid;
  v_name text; v_limit int; v_seen jsonb := '{}'::jsonb; v_cnt int; v_b jsonb; v_bplace text; v_bcat uuid; v_img text; v_link text; v_store_ar text; v_store_en text;
begin
  perform public.fn_assert_active_actor();
  if not (public.is_admin() or public.has_permission('ads.manage')) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_order from public.ad_orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_order.status <> 'in_review' then return jsonb_build_object('ok', false, 'reason', 'not_in_review'); end if;
  select owner_id, store_name_ar, store_name_en into v_owner, v_store_ar, v_store_en from public.vendors where id = v_order.vendor_id;
  v_name := coalesce(v_order.package_snapshot->>'name_ar', '');

  if p_decision = 'approve' then
    if v_order.payment_mode = 'test' then return jsonb_build_object('ok', false, 'reason', 'test_order'); end if;
    v_days := greatest(1, coalesce((v_order.package_snapshot->>'duration_days')::int, 7));
    v_limit := nullif((v_order.package_snapshot->>'impressions_included')::int, 0);
    for v_a in select * from jsonb_array_elements(v_order.assignments) loop
      v_pos := v_pos + 1;
      -- only assignments the package snapshot contains are activated, up to its count per placement
      select (i->>'count')::int into v_cnt from jsonb_array_elements(coalesce(v_order.package_snapshot->'items', '[]'::jsonb)) i
       where i->>'placement' = v_a->>'placement' limit 1;
      if not found then continue; end if;
      v_cnt := coalesce(v_cnt, 1);
      continue when coalesce((v_seen->>(v_a->>'placement'))::int, 0) >= v_cnt;
      v_seen := v_seen || jsonb_build_object(v_a->>'placement', coalesce((v_seen->>(v_a->>'placement'))::int, 0) + 1);
      select * into v_place from public.ad_placements where code = v_a->>'placement';
      continue when v_place.code is null or v_place.kind = 'service';
      v_banner := null; v_img := nullif(v_a->>'image_path', ''); v_link := nullif(btrim(coalesce(v_a->>'link_url', '')), '');
      if v_link is not null and v_link !~* '^(https?://[^[:space:]]+|/(?![/\\])[^[:space:]]*)$' then
        raise exception 'bad_link' using errcode = 'P0001';
      end if;
      v_bplace := null; v_bcat := nullif(v_a->>'category_id', '')::uuid;
      if v_place.kind = 'banner' then
        v_b := coalesce(p_banners -> (v_pos - 1), '{}'::jsonb);
        v_bplace := coalesce(nullif(v_b->>'placement', ''),
          case v_place.code when 'home_hero' then 'hero' when 'category_banner' then 'category' else nullif(v_a->>'spot', '') end);
        if v_bplace is null or v_bplace not in ('hero', 'after_brands', 'after_categories', 'after_best', 'after_best_selling',
             'after_top_rated', 'after_vendors', 'after_recent', 'bottom', 'category') then
          raise exception 'banner_placement_required' using errcode = 'P0001';
        end if;
        v_bcat := case when v_bplace = 'category' then coalesce(nullif(v_b->>'category_id', '')::uuid, v_bcat) end;
        if v_bplace = 'category' and (v_bcat is null or not exists (select 1 from public.categories c where c.id = v_bcat and c.deleted_at is null)) then
          raise exception 'banner_category_required' using errcode = 'P0001';
        end if;
        if nullif(v_b->>'banner_id', '') is not null then
          -- #82: only banners.manage may reuse an existing banner, and only a site banner or this vendor's own
          if not (public.is_admin() or public.has_permission('banners.manage')) then
            raise exception 'forbidden' using errcode = 'P0001';
          end if;
          update public.banners set placement = v_bplace, category_id = v_bcat, vendor_id = v_order.vendor_id, is_active = true,
                 starts_at = now(), ends_at = now() + make_interval(days => v_days),
                 link_url = coalesce(nullif(btrim(v_b->>'link_url'), ''), link_url)
           where id = (v_b->>'banner_id')::uuid
             and (vendor_id is null or vendor_id = v_order.vendor_id)
          returning id, image_path, link_url into v_banner, v_img, v_link;
          if v_banner is null then raise exception 'banner_not_found' using errcode = 'P0001'; end if;
        else
          v_img := nullif(v_b->>'image_path', '');
          if v_img is null or v_img !~ '^(u/[0-9a-fA-F-]{36}|banners)/[A-Za-z0-9._-]+$' then
            raise exception 'banner_image_required' using errcode = 'P0001';
          end if;
          v_link := coalesce(nullif(btrim(v_b->>'link_url'), ''), v_link, '');
          insert into public.banners (title_ar, title_en, image_path, link_url, position, is_active, starts_at, ends_at, placement, vendor_id, category_id)
          values (coalesce(nullif(v_b->>'title', ''), v_store_ar, ''), coalesce(nullif(v_b->>'title', ''), v_store_en, v_store_ar, ''),
                  v_img, v_link, 100 + v_pos, true, now(), now() + make_interval(days => v_days), v_bplace, v_order.vendor_id, v_bcat)
          returning id into v_banner;
        end if;
        if coalesce(v_link, '') <> '' and v_link !~* '^(https?://[^[:space:]]+|/(?![/\\])[^[:space:]]*)$' then
          raise exception 'bad_link' using errcode = 'P0001';
        end if;
      end if;
      insert into public.ad_campaigns (package_id, vendor_id, product_id, source, status, started_at, ends_at, order_id, placement,
          section, spot, category_id, template, image_path, link_url, position, impressions_limit, banner_id, granted_by)
      values (v_order.package_id, v_order.vendor_id, nullif(v_a->>'product_id', '')::uuid, 'paid', 'active', now(),
          now() + make_interval(days => v_days), v_order.id, v_place.code, nullif(v_a->>'section', ''),
          coalesce(v_bplace, nullif(v_a->>'spot', '')), v_bcat, nullif(v_a->>'template', ''), v_img, v_link,
          coalesce((v_a->>'position')::int, v_pos), case when v_place.kind = 'product_page' then v_limit end, v_banner, auth.uid())
      returning id into v_camp;
    end loop;
    update public.ad_orders set status = 'approved', decided_by = auth.uid(), decided_at = now(),
           starts_at = now(), ends_at = now() + make_interval(days => v_days) where id = v_order.id;
    perform public.fn_notify(v_owner, 'ad_order_approved', jsonb_build_object(
      'ar', jsonb_build_object('title', 'تمت الموافقة على إعلانك ' || v_order.number, 'body', 'إعلانك يظهر الآن لمدة ' || v_days || ' يوم'),
      'en', jsonb_build_object('title', 'Your ad ' || v_order.number || ' is approved', 'body', 'It is live now for ' || v_days || ' days'),
      'link', '/vendor/ads'));
  elsif p_decision = 'reject' then
    if coalesce(trim(p_reason), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
    if p_refund_method not in ('wallet', 'withdrawal') then return jsonb_build_object('ok', false, 'reason', 'bad_refund_method'); end if;
    update public.ad_orders set status = 'rejected', decided_by = auth.uid(), decided_at = now(), reject_reason = trim(p_reason)
     where id = v_order.id;
    if v_order.payment_status = 'paid' and v_order.amount_piastres > 0 and v_order.payment_mode <> 'test' then
      perform public.fn_post_transaction(v_order.vendor_id, 'ad_refund', v_order.amount_piastres, 'ad-refund:' || v_order.number,
        'Refund of rejected ad order ' || v_order.number, null, null, jsonb_build_object('ad_order', v_order.id));
      if p_refund_method = 'withdrawal' then
        select method, details into v_method, v_details from public.withdrawal_requests
         where vendor_id = v_order.vendor_id and kind = 'withdrawal' order by created_at desc limit 1;
        insert into public.withdrawal_requests (vendor_id, amount_piastres, method, details, requested_by, kind, reference)
        values (v_order.vendor_id, v_order.amount_piastres, coalesce(v_method, 'wallet'), coalesce(v_details, '{}'::jsonb), auth.uid(),
                'ad_refund', v_order.number)
        returning id into v_wr;
        insert into public.wallet_transactions (vendor_id, type, amount_piastres, reference, reason, created_by)
        values (v_order.vendor_id, 'withdrawal', -v_order.amount_piastres, 'withdrawal:' || v_wr::text,
                'Ad refund paid out (' || v_order.number || ')', auth.uid());
      end if;
      update public.ad_orders set payment_status = 'refunded', refund_method = p_refund_method, refunded_at = now() where id = v_order.id;
    end if;
    perform public.fn_notify(v_owner, 'ad_order_rejected', jsonb_build_object(
      'ar', jsonb_build_object('title', 'تم رفض طلب الإعلان ' || v_order.number, 'body', trim(p_reason) ||
            case when v_order.payment_status = 'paid' and v_order.payment_mode <> 'test' then case when p_refund_method = 'wallet' then ' — تم رد المبلغ لمحفظتك' else ' — سيُحوَّل المبلغ لوسيلة السحب الخاصة بك' end else '' end),
      'en', jsonb_build_object('title', 'Ad order ' || v_order.number || ' rejected', 'body', trim(p_reason) ||
            case when v_order.payment_status = 'paid' and v_order.payment_mode <> 'test' then case when p_refund_method = 'wallet' then ' — refunded to your wallet' else ' — the amount will be paid to your payout method' end else '' end),
      'link', '/vendor/ads'));
  else
    return jsonb_build_object('ok', false, 'reason', 'bad_decision');
  end if;
  perform public.fn_audit('ads.order_' || p_decision, 'ad_orders', v_order.id::text, null,
    jsonb_build_object('number', v_order.number, 'reason', p_reason, 'refund', p_refund_method));
  return jsonb_build_object('ok', true);
exception when sqlstate 'P0001' then
  -- nothing above is kept: the order stays in review
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
end $function$;

-- L76 (X-66b8d0f9ae): test-mode paid service order rejection must not post a real wallet refund.
CREATE OR REPLACE FUNCTION public.fn_admin_service_order(p_order uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_order public.service_orders%rowtype; v_note text := nullif(trim(coalesce(p_payload->>'note', '')), '');
  v_amount int; v_when timestamptz; v_files text[]; v_links text[];
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('services.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_order from public.service_orders where id = p_order for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  if p_action = 'quote' then
    if v_order.status not in ('awaiting_quote', 'pending_payment') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
    v_amount := nullif(p_payload->>'amount_piastres', '')::int;
    if v_amount is null or v_amount <= 0 then return jsonb_build_object('ok', false, 'reason', 'bad_amount'); end if;
    update public.service_orders set amount_piastres = v_amount, status = 'pending_payment', quote_note = v_note, updated_at = now()
     where id = v_order.id returning * into v_order;
    perform public.fn_service_event(v_order.id, 'quoted', v_note, jsonb_build_object('amount_piastres', v_amount));
    perform public.fn_service_notify_vendor(v_order, 'service_quoted', 'وصلك عرض سعر للخدمة', 'Your service quote is ready');
  elsif p_action = 'schedule' then
    if v_order.status not in ('new', 'scheduled') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
    begin v_when := (p_payload->>'scheduled_at')::timestamptz; exception when others then v_when := null; end;
    if v_when is null then return jsonb_build_object('ok', false, 'reason', 'date_required'); end if;
    update public.service_orders set status = 'scheduled', scheduled_at = v_when, updated_at = now() where id = v_order.id returning * into v_order;
    perform public.fn_service_event(v_order.id, 'scheduled', v_note, jsonb_build_object('scheduled_at', v_when));
    perform public.fn_service_notify_vendor(v_order, 'service_scheduled', 'تم تحديد موعد الخدمة', 'Your service is scheduled');
  elsif p_action = 'start' then
    if v_order.status not in ('new', 'scheduled') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
    update public.service_orders set status = 'in_progress', updated_at = now() where id = v_order.id returning * into v_order;
    perform public.fn_service_event(v_order.id, 'started', v_note);
    perform public.fn_service_notify_vendor(v_order, 'service_started', 'بدأ تنفيذ خدمتك', 'Work on your service has started');
  elsif p_action = 'deliver' then
    if v_order.status not in ('new', 'scheduled', 'in_progress', 'delivered') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
    select coalesce(array_agg(x), '{}') into v_files from jsonb_array_elements_text(coalesce(p_payload->'files', '[]'::jsonb)) x
     where x ~ '^u/[0-9a-fA-F-]{36}/[A-Za-z0-9._-]+$';
    select coalesce(array_agg(trim(x)), '{}') into v_links from jsonb_array_elements_text(coalesce(p_payload->'links', '[]'::jsonb)) x
     where trim(x) ~ '^https://[^\s]+$';
    if coalesce(array_length(v_files, 1), 0) + coalesce(array_length(v_links, 1), 0) = 0 then
      return jsonb_build_object('ok', false, 'reason', 'files_required');
    end if;
    update public.service_orders set status = 'delivered', delivered_files = v_files, delivered_links = v_links,
           delivery_note = v_note, delivered_at = now(), updated_at = now()
     where id = v_order.id returning * into v_order;
    perform public.fn_service_event(v_order.id, 'delivered', v_note,
      jsonb_build_object('files', coalesce(array_length(v_files, 1), 0), 'links', coalesce(array_length(v_links, 1), 0)));
    perform public.fn_service_notify_vendor(v_order, 'service_delivered', 'تم تسليم خدمتك', 'Your service is delivered');
  elsif p_action = 'complete' then
    if v_order.status not in ('delivered', 'in_progress') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
    update public.service_orders set status = 'completed', completed_at = now(), updated_at = now() where id = v_order.id returning * into v_order;
    perform public.fn_service_event(v_order.id, 'completed', v_note);
  elsif p_action = 'note' then
    if v_note is null then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
    perform public.fn_service_event(v_order.id, 'note', v_note);
    if coalesce((p_payload->>'notify')::boolean, false) then
      perform public.fn_service_notify_vendor(v_order, 'service_note', 'رسالة جديدة على طلب الخدمة', 'New message on your service order');
    end if;
  elsif p_action = 'reject' then
    if v_order.status in ('completed', 'cancelled', 'rejected') then return jsonb_build_object('ok', false, 'reason', 'bad_state'); end if;
    if v_note is null then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
    update public.service_orders set status = 'rejected', reject_reason = v_note, updated_at = now() where id = v_order.id returning * into v_order;
    if v_order.payment_status = 'paid' and v_order.amount_piastres > 0 and v_order.payment_mode <> 'test' then
      perform public.fn_post_transaction(v_order.vendor_id, 'service_refund', v_order.amount_piastres, 'service-refund:' || v_order.number,
        'Refund of service order ' || v_order.number, null, null, jsonb_build_object('service_order', v_order.id));
      update public.service_orders set payment_status = 'refunded', refund_method = 'wallet', refunded_at = now() where id = v_order.id returning * into v_order;
    end if;
    perform public.fn_service_event(v_order.id, 'rejected', v_note, jsonb_build_object('refunded', v_order.payment_status = 'refunded'));
    perform public.fn_service_notify_vendor(v_order, 'service_rejected', 'تم إلغاء طلب الخدمة', 'Your service order was cancelled');
  else
    return jsonb_build_object('ok', false, 'reason', 'bad_action');
  end if;
  perform public.fn_audit('services.order_' || p_action, 'service_orders', v_order.id::text, null,
    jsonb_build_object('number', v_order.number, 'status', v_order.status));
  return jsonb_build_object('ok', true, 'status', v_order.status);
end $function$;

commit;
