begin;

alter table public.ad_campaign_daily add column if not exists guest_views integer not null default 0;

-- #35 (F-1e9bbd2757): signed-out views are capped per campaign and can never expire a capped campaign
-- (the old 4-argument call defaults to guest, the safe side until the app deploy passes p_guest explicitly).
drop function if exists public.fn_record_ad_event(uuid, text, text, text);
CREATE OR REPLACE FUNCTION public.fn_record_ad_event(p_campaign uuid, p_kind text, p_visitor_hash text, p_placement text, p_guest boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c public.ad_campaigns%rowtype; today date := (now() at time zone 'Africa/Cairo')::date; guest_total int; guest_cap int;
begin
  p_guest := coalesce(p_guest, true);
  if p_kind is null or p_kind not in ('view', 'click') or p_visitor_hash is null or p_visitor_hash !~ '^[a-f0-9]{64}$' then return; end if;
  select * into c from public.ad_campaigns where id = p_campaign for update;
  if not found or c.status <> 'active' or c.ends_at <= now() or c.started_at > now()
    or c.placement is distinct from p_placement then return; end if;
  -- signed-out views never expire a capped campaign: their lifetime share stays below 20% of the limit (and
  -- below the limit itself), and a guest view can never bring impressions to the limit. Signed-in views are not capped.
  if p_guest and p_kind = 'view' and c.impressions_limit is not null then
    guest_cap := greatest(0, least(c.impressions_limit - 1, floor(c.impressions_limit * 0.2)::int));
    select coalesce(sum(guest_views), 0) into guest_total from public.ad_campaign_daily where campaign_id = c.id;
    if guest_total >= guest_cap or c.impressions + 1 >= c.impressions_limit then return; end if;
  end if;
  insert into public.ad_event_dedupe(campaign_id, visitor_hash, kind, day)
    values (c.id, p_visitor_hash, p_kind, today) on conflict do nothing;
  if not found then return; end if;
  update public.ad_campaigns set
    impressions = impressions + case when p_kind = 'view' then 1 else 0 end,
    clicks = clicks + case when p_kind = 'click' then 1 else 0 end,
    status = case when p_kind = 'view' and not p_guest and impressions_limit is not null
      and impressions + 1 >= impressions_limit then 'expired' else status end
    where id = c.id;
  insert into public.ad_campaign_daily(campaign_id, day, views, clicks, guest_views)
    values (c.id, today, case when p_kind = 'view' then 1 else 0 end, case when p_kind = 'click' then 1 else 0 end,
            case when p_kind = 'view' and p_guest then 1 else 0 end)
    on conflict (campaign_id, day) do update set
      views = ad_campaign_daily.views + excluded.views, clicks = ad_campaign_daily.clicks + excluded.clicks,
      guest_views = ad_campaign_daily.guest_views + excluded.guest_views;
end $function$;
revoke all on function public.fn_record_ad_event(uuid, text, text, text, boolean) from public, anon, authenticated;
grant execute on function public.fn_record_ad_event(uuid, text, text, text, boolean) to service_role;

-- #85 (X-1a5f9e0336): cooldown, counters and code supersession are per (phone, user); the per-phone ceiling is 9 per 10 minutes and 30 per day.
CREATE OR REPLACE FUNCTION public.fn_issue_phone_code(p_id uuid, p_phone text, p_purpose text, p_user uuid, p_hash text, p_ip text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare last_at timestamptz; recent integer; daily integer; phone_recent integer; phone_daily integer;
begin
  perform pg_advisory_xact_lock(hashtextextended('phone-code:' || p_phone, 0));
  if p_purpose = 'reset' and public.fn_lock_phone_recovery_factor(p_user, p_phone) is null then
    return jsonb_build_object('ok', false, 'reason', 'send_failed');
  end if;
  if p_user is not null and exists(select 1 from public.profiles where id = p_user and status = 'blocked') then
    return jsonb_build_object('ok', false, 'reason', 'send_failed');
  end if;
  -- cooldown and counters are scoped to (phone, requesting user); a separate wider ceiling per phone limits SMS cost
  select max(created_at) filter(where user_id is not distinct from p_user),
         count(*) filter(where user_id is not distinct from p_user and created_at > now() - interval '10 minutes'),
         count(*) filter(where user_id is not distinct from p_user),
         count(*) filter(where created_at > now() - interval '10 minutes'), count(*)
  into last_at, recent, daily, phone_recent, phone_daily from public.phone_codes
  where phone = p_phone and created_at > now() - interval '1 day';
  if last_at > now() - interval '60 seconds' then
    return jsonb_build_object('ok', false, 'reason', 'too_soon', 'resendIn', ceil(extract(epoch from last_at + interval '60 seconds' - now())));
  end if;
  if recent >= 3 or daily >= 10 or phone_recent >= 9 or phone_daily >= 30 then return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
  update public.phone_codes set consumed_at = now()
  where phone = p_phone and purpose = p_purpose and consumed_at is null
    and user_id is not distinct from p_user;
  insert into public.phone_codes(id, phone, purpose, user_id, code_hash, expires_at, ip)
  values(p_id, p_phone, p_purpose, p_user, p_hash, now() + interval '10 minutes', p_ip);
  return jsonb_build_object('ok', true, 'id', p_id);
end $function$;

-- #74, #119 (F-70e8a089be, F-ab68cba61f): reject assignments outside the package or beyond its counts.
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

-- #74, #119, #82 (F-70e8a089be, F-ab68cba61f, X-d5e5325217): approve only package-backed assignments; reuse an existing banner only with banners.manage, and only a site banner or the order vendor's own.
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
      v_banner := null; v_img := nullif(v_a->>'image_path', ''); v_link := nullif(v_a->>'link_url', '');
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
                 link_url = coalesce(nullif(v_b->>'link_url', ''), link_url)
           where id = (v_b->>'banner_id')::uuid
             and (vendor_id is null or vendor_id = v_order.vendor_id)
          returning id, image_path, link_url into v_banner, v_img, v_link;
          if v_banner is null then raise exception 'banner_not_found' using errcode = 'P0001'; end if;
        else
          v_img := nullif(v_b->>'image_path', '');
          if v_img is null or v_img !~ '^(u/[0-9a-fA-F-]{36}|banners)/[A-Za-z0-9._-]+$' then
            raise exception 'banner_image_required' using errcode = 'P0001';
          end if;
          v_link := coalesce(nullif(v_b->>'link_url', ''), v_link, '');
          insert into public.banners (title_ar, title_en, image_path, link_url, position, is_active, starts_at, ends_at, placement, vendor_id, category_id)
          values (coalesce(nullif(v_b->>'title', ''), v_store_ar, ''), coalesce(nullif(v_b->>'title', ''), v_store_en, v_store_ar, ''),
                  v_img, v_link, 100 + v_pos, true, now(), now() + make_interval(days => v_days), v_bplace, v_order.vendor_id, v_bcat)
          returning id into v_banner;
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
    if v_order.payment_status = 'paid' and v_order.amount_piastres > 0 then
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
            case when v_order.payment_status = 'paid' then case when p_refund_method = 'wallet' then ' — تم رد المبلغ لمحفظتك' else ' — سيُحوَّل المبلغ لوسيلة السحب الخاصة بك' end else '' end),
      'en', jsonb_build_object('title', 'Ad order ' || v_order.number || ' rejected', 'body', trim(p_reason) ||
            case when v_order.payment_status = 'paid' then case when p_refund_method = 'wallet' then ' — refunded to your wallet' else ' — the amount will be paid to your payout method' end else '' end),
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

commit;
