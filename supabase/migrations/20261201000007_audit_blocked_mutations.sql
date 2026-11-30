begin;

-- H-03: outstanding JWTs do not override current profile status.
-- Read-only access is retained; mutation policies and definer entrypoints reject blocked/missing profiles.
CREATE OR REPLACE FUNCTION public.fn_actor_active() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT auth.uid() IS NULL OR EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND status = 'active');
$$;
REVOKE ALL ON FUNCTION public.fn_actor_active() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_actor_active() TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.fn_assert_active_actor() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF NOT public.fn_actor_active() THEN RAISE EXCEPTION 'account_blocked' USING ERRCODE = '42501'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.fn_assert_active_actor() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.fn_assert_active_actor() TO authenticated, service_role;

DO $policies$
DECLARE t record;
BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
  EXECUTE format('DROP POLICY IF EXISTS audit_active_insert ON public.%I', t.tablename);
  EXECUTE format('CREATE POLICY audit_active_insert ON public.%I AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (public.fn_actor_active())', t.tablename);
  EXECUTE format('DROP POLICY IF EXISTS audit_active_update ON public.%I', t.tablename);
  EXECUTE format('CREATE POLICY audit_active_update ON public.%I AS RESTRICTIVE FOR UPDATE TO authenticated USING (public.fn_actor_active()) WITH CHECK (public.fn_actor_active())', t.tablename);
  EXECUTE format('DROP POLICY IF EXISTS audit_active_delete ON public.%I', t.tablename);
  EXECUTE format('CREATE POLICY audit_active_delete ON public.%I AS RESTRICTIVE FOR DELETE TO authenticated USING (public.fn_actor_active())', t.tablename);
 END LOOP;
END $policies$;

-- fn_accept_legal: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_accept_legal(p_kind text, p_version text, p_context text DEFAULT 'gate'::text, p_signature text DEFAULT NULL::text, p_ip text DEFAULT NULL::text, p_user_agent text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_doc public.legal_documents%rowtype;
  v_vendor uuid := public.own_vendor_id();
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then return jsonb_build_object('ok', false, 'reason', 'auth_required'); end if;
  select * into v_doc from public.legal_documents where kind = p_kind and is_current;
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_document'); end if;
  if p_version is distinct from v_doc.version then return jsonb_build_object('ok', false, 'reason', 'version_changed'); end if;
  if p_context not in ('signup', 'gate', 'vendor_onboarding') then return jsonb_build_object('ok', false, 'reason', 'bad_context'); end if;
  if p_kind = 'seller_agreement' then
    if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'not_a_seller'); end if;
    if length(trim(coalesce(p_signature, ''))) < 3 then return jsonb_build_object('ok', false, 'reason', 'signature_required'); end if;
  end if;
  insert into public.legal_acceptances (user_id, vendor_id, document_id, kind, version, context, signature, ip, user_agent)
  values (v_uid, case when p_kind = 'seller_agreement' then v_vendor end, v_doc.id, p_kind, v_doc.version, p_context,
          nullif(trim(coalesce(p_signature, '')), ''), left(p_ip, 64), left(p_user_agent, 300))
  on conflict (user_id, document_id) do nothing;
  if p_kind = 'seller_agreement' then
    update public.vendors set terms_version = v_doc.version, terms_accepted_at = now(), terms_signature = trim(p_signature)
     where id = v_vendor;
  end if;
  perform public.fn_audit('legal.accepted', 'legal_documents', v_doc.id::text, null,
    jsonb_build_object('kind', p_kind, 'version', v_doc.version, 'context', p_context));
  return jsonb_build_object('ok', true, 'version', v_doc.version);
end $$;

-- fn_admin_accept_brand: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_accept_brand(p_brand uuid, p_name_ar text, p_name_en text, p_thumb_path text, p_description_ar text, p_description_en text, p_country_ar text, p_country_en text, p_founded_year integer, p_category_ids uuid[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_brand  public.brands%rowtype;
  v_ar     text := btrim(coalesce(p_name_ar, ''));
  v_en     text := btrim(coalesce(p_name_en, ''));
  v_slug_en text;
  v_slug_ar text;
begin
  perform public.fn_assert_active_actor();
  if not (public.has_catalog('brands') or public.has_permission('products.review')) then
    raise exception 'not allowed: catalog permission required' using errcode = '42501';
  end if;
  select * into v_brand from public.brands
   where id = p_brand and deleted_at is null for update;
  if v_brand.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_brand.review_status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;
  if char_length(v_ar) < 2 or char_length(v_ar) > 60
     or char_length(v_en) < 2 or char_length(v_en) > 60 then
    return jsonb_build_object('ok', false, 'reason', 'bad_name');
  end if;
  if exists (
    select 1 from public.brands b
     where b.id <> v_brand.id and b.deleted_at is null
       and b.is_active and b.review_status = 'approved'
       and (public.ar_norm(b.name_ar) = public.ar_norm(v_ar)
            or lower(btrim(b.name_en)) = lower(v_en))
  ) then
    return jsonb_build_object('ok', false, 'reason', 'duplicate');
  end if;

  -- clean slugs when free; otherwise keep the collision-safe suffixed ones
  v_slug_en := trim(both '-' from regexp_replace(lower(v_en), '[^a-z0-9]+', '-', 'g'));
  if v_slug_en <> '' and exists (
    select 1 from public.brands where slug_en = v_slug_en and id <> v_brand.id and deleted_at is null
  ) then
    v_slug_en := v_brand.slug_en;
  end if;
  if v_slug_en = '' then v_slug_en := v_brand.slug_en; end if;

  v_slug_ar := trim(both '-' from regexp_replace(v_ar, '\s+', '-', 'g'));
  if v_slug_ar <> '' and exists (
    select 1 from public.brands where slug_ar = v_slug_ar and id <> v_brand.id and deleted_at is null
  ) then
    v_slug_ar := v_brand.slug_ar;
  end if;
  if v_slug_ar = '' then v_slug_ar := v_brand.slug_ar; end if;

  update public.brands set
    name_ar = v_ar,
    name_en = v_en,
    slug_ar = v_slug_ar,
    slug_en = v_slug_en,
    thumb_path = nullif(btrim(coalesce(p_thumb_path, '')), ''),
    description_ar = coalesce(btrim(coalesce(p_description_ar, '')), ''),
    description_en = coalesce(btrim(coalesce(p_description_en, '')), ''),
    country_ar = coalesce(btrim(coalesce(p_country_ar, '')), ''),
    country_en = coalesce(btrim(coalesce(p_country_en, '')), ''),
    founded_year = case when p_founded_year between 1500 and 2100 then p_founded_year else null end,
    is_active = true,
    review_status = 'approved',
    review_note = null
  where id = v_brand.id
  returning * into v_brand;

  if coalesce(cardinality(p_category_ids), 0) > 0 then
    delete from public.brand_categories where brand_id = v_brand.id;
    insert into public.brand_categories (brand_id, category_id)
    select distinct v_brand.id, c.id
      from public.categories c
     where c.id = any(p_category_ids)
       and c.depth = 2
       and c.is_active and c.deleted_at is null;
  end if;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (auth.uid(), 'brand.accepted', 'brands', v_brand.id::text,
          jsonb_build_object('name_ar', v_brand.name_ar, 'name_en', v_brand.name_en));

  if v_brand.proposed_by is not null then
    perform public.fn_notify(v_brand.proposed_by, 'brand.approved', jsonb_build_object(
      'brand_id', v_brand.id, 'name_ar', v_brand.name_ar, 'name_en', v_brand.name_en));
  end if;

  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_add_slug_redirect: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_add_slug_redirect(p_kind text, p_old_ar text, p_old_en text, p_new_ar text, p_new_en text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_kind not in ('page','post') then return jsonb_build_object('ok', false, 'reason', 'bad_kind'); end if;
  if coalesce(p_old_ar,'') = '' or coalesce(p_new_ar,'') = '' then
    return jsonb_build_object('ok', false, 'reason', 'slugs_required');
  end if;
  if p_old_ar = p_new_ar and p_old_en = p_new_en then
    return jsonb_build_object('ok', false, 'reason', 'same_slug');
  end if;
  insert into public.slug_redirects (kind, old_slug_ar, old_slug_en, new_slug_ar, new_slug_en, created_by)
  values (p_kind, p_old_ar, p_old_en, p_new_ar, p_new_en, auth.uid());
  perform public.fn_audit('slug.redirect.added', 'slug_redirects',
    p_kind || ':' || coalesce(p_old_en, p_old_ar), null,
    jsonb_build_object('old_ar', p_old_ar, 'old_en', p_old_en, 'new_ar', p_new_ar, 'new_en', p_new_en));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_adjust_wallet: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_adjust_wallet(p_vendor_id uuid, p_amount_piastres bigint, p_reason text, p_reference text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('withdrawals.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_amount_piastres is null or p_amount_piastres = 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_amount');
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  if not exists (select 1 from public.vendors where id = p_vendor_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  perform public.fn_post_transaction(p_vendor_id, 'admin_adjustment', p_amount_piastres,
    coalesce(nullif(trim(p_reference), ''), 'adjustment:' || extract(epoch from now())::bigint::text),
    trim(p_reason));
  perform public.fn_audit('wallet.adjusted', 'wallets', p_vendor_id::text, null,
    jsonb_build_object('amount', p_amount_piastres, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_apply_penalty: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_apply_penalty(p_vendor_id uuid, p_amount_piastres integer, p_reason text, p_rule_key text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_pen uuid; v_ref text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('penalties.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_amount_piastres is null or p_amount_piastres <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_amount');
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;

  insert into public.vendor_penalties (vendor_id, source, rule_key, amount_piastres, reason, reference)
  values (p_vendor_id, case when p_rule_key is null then 'manual' else 'rule' end,
          p_rule_key, p_amount_piastres, trim(p_reason), null)
  returning id into v_pen;
  v_ref := 'penalty:' || v_pen::text;
  update public.vendor_penalties set reference = v_ref where id = v_pen;

  perform public.fn_post_transaction(p_vendor_id, 'penalty', p_amount_piastres, v_ref,
    trim(p_reason));

  -- notify the vendor (bilingual payload)
  perform public.fn_notify((select owner_id from public.vendors where id = p_vendor_id),
    'penalty',
    jsonb_build_object(
      'ar', jsonb_build_object('title', 'غرامة جديدة', 'body', 'تم تطبيق غرامة على متجرك: ' || trim(p_reason)),
      'en', jsonb_build_object('title', 'New penalty', 'body', 'A penalty was applied to your store: ' || trim(p_reason)),
      'link', '/vendor/wallet'));

  perform public.fn_audit('penalty.applied', 'vendor_penalties', v_pen::text, null,
    jsonb_build_object('vendor_id', p_vendor_id, 'amount', p_amount_piastres, 'reason', p_reason));
  return jsonb_build_object('ok', true, 'penalty_id', v_pen);
end $$;

-- fn_admin_archive_product: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_archive_product(p_product_id uuid, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_before jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('products.edit') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select to_jsonb(p) into v_before from public.products p where id = p_product_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  update public.products set deleted_at = now(), updated_at = now() where id = p_product_id;
  perform public.fn_audit('product.archived', 'products', p_product_id::text,
    jsonb_build_object('deleted_at', v_before->>'deleted_at'),
    jsonb_build_object('reason', p_reason, 'archived', true));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_bulk_order_status: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_bulk_order_status(p_order_ids uuid[], p_status text, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare o record; v_ok int := 0; v_failed jsonb := '[]'::jsonb; v_why text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('orders.edit') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_status not in ('processing','completed','cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  if p_reason is null or length(trim(p_reason)) < 3 then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  foreach o in array p_order_ids loop
    begin
      if p_status = 'cancelled' then
        -- validation + side effects live in fn_cancel_order (phase 05)
        perform public.fn_cancel_order_admin(o, trim(p_reason));
      else
        perform public.fn_admin_set_order_status(o, p_status, trim(p_reason));
      end if;
      v_ok := v_ok + 1;
    exception when others then
      v_failed := v_failed || jsonb_build_object(jsonb_build_object('id', o)::text, SQLERRM);
    end;
  end loop;
  perform public.fn_audit('orders.bulk_status', 'orders', null, null,
    jsonb_build_object('count', v_ok, 'status', p_status, 'failed', v_failed));
  return jsonb_build_object('ok', true, 'changed', v_ok, 'failed', v_failed);
end $$;

-- fn_admin_clear_commission: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_clear_commission(p_category uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_before numeric(5,2);
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then
    raise exception 'forbidden_admin_only' using errcode = '42501';
  end if;
  select percent into v_before from public.category_commissions where category_id = p_category;
  delete from public.category_commissions where category_id = p_category;
  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), 'admin.commission.cleared', 'category_commissions', p_category::text,
          jsonb_build_object('percent', v_before), jsonb_build_object('percent', null));
  return jsonb_build_object('ok', true, 'category', p_category);
end $$;

-- fn_admin_create_packaging_return: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_create_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_res jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  v_res := public.fn_packaging_create_return(p_order_id, p_items, p_reason, 'admin');
  if not (v_res->>'ok')::boolean then return v_res; end if;
  perform public.fn_admin_packaging_return_action((v_res->>'id')::uuid, 'approve', '{}'::jsonb);
  return v_res;
end $$;

-- fn_admin_create_return: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_create_return(p_order_id uuid, p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_order public.orders%rowtype;
  v_req uuid;
  v_row jsonb; v_state jsonb; v_qty int; v_reason text; v_kind text;
  v_items jsonb := '[]'::jsonb;
  v_res jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('refunds.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if jsonb_array_length(coalesce(p_payload->'items', '[]'::jsonb)) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_items');
  end if;
  v_kind := case when p_payload->>'kind' = 'warranty' then 'warranty' else 'return' end;

  insert into public.refund_requests (order_id, user_id, kind, description, evidence, status, source, created_by)
  values (p_order_id, v_order.user_id, v_kind, left(coalesce(p_payload->>'note', ''), 2000), '[]'::jsonb,
          'pending_admin', 'admin', auth.uid())
  returning id into v_req;

  for v_row in select * from jsonb_array_elements(p_payload->'items') loop
    v_qty := coalesce((v_row->>'qty')::int, 0);
    v_state := public.fn_refund_line_state((v_row->>'order_item_id')::uuid, v_req);
    if v_state is null or not exists (select 1 from public.order_items
                                       where id = (v_row->>'order_item_id')::uuid and order_id = p_order_id) then
      raise exception 'item_not_in_order' using errcode = 'P0001';
    end if;
    if v_qty <= 0 or v_qty > (v_state->>'qty_left')::int then
      raise exception 'qty_exceeded' using errcode = 'P0001';
    end if;
    v_reason := coalesce(nullif(v_row->>'reason', ''), 'change_of_mind');
    if v_reason not in ('defect', 'wrong_item', 'damaged', 'not_received', 'change_of_mind') then
      raise exception 'bad_reason' using errcode = 'P0001';
    end if;
    insert into public.refund_request_items (refund_request_id, order_item_id, qty, reason)
    values (v_req, (v_row->>'order_item_id')::uuid, v_qty, v_reason);
    v_items := v_items || jsonb_build_object('item_id', v_row->>'order_item_id', 'decision', 'approve',
      'fault', coalesce(nullif(v_row->>'fault', ''), case v_reason when 'change_of_mind' then 'customer'
                                                                 when 'defect' then 'defect' else 'vendor' end),
      'amount', v_row->'amount', 'restock', coalesce((v_row->>'restock')::boolean, true));
  end loop;

  perform public.fn_refund_event(v_req, 'created', p_payload->>'note', jsonb_build_object('source', 'admin'));
  insert into public.order_status_history (order_id, status, note, actor)
  values (p_order_id, v_order.status, 'return_created_by_admin', auth.uid());
  v_res := public.fn_refund_apply(v_req, v_items,
    jsonb_build_object('shipping_refund_piastres', p_payload->'shipping_refund_piastres',
                       'deduction_piastres', p_payload->'deduction_piastres',
                       'logistics_status', p_payload->>'logistics_status'),
    p_payload->>'note');
  return v_res || jsonb_build_object('refund_request_id', v_req);
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
when unique_violation then
  return jsonb_build_object('ok', false, 'reason', 'duplicate_item');
end $$;

-- fn_admin_create_role: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_create_role(p_name_ar text, p_name_en text, p_permissions jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_slug text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('staff.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if coalesce(length(trim(p_name_ar)), 0) < 2 or coalesce(length(trim(p_name_en)), 0) < 2 then
    return jsonb_build_object('ok', false, 'reason', 'name');
  end if;
  v_slug := 'role_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
  insert into public.roles (slug, name_ar, name_en, permissions, is_system)
  values (v_slug, trim(p_name_ar), trim(p_name_en),
          coalesce((select jsonb_agg(distinct k) from jsonb_array_elements_text(coalesce(p_permissions, '[]'::jsonb)) k
                     where k ~ '^[a-z_]+\.[a-z_]+$' and k <> 'staff.manage'), '[]'::jsonb), false);
  perform public.fn_audit('role.create', 'roles', v_slug, null, jsonb_build_object('name_ar', p_name_ar, 'name_en', p_name_en));
  return jsonb_build_object('ok', true, 'slug', v_slug);
end $_$;

-- fn_admin_customer_wallet: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_customer_wallet(p_user uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_wallet public.customer_wallets%rowtype; v_profile record;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('refunds.view') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  perform public.fn_wallet_expire_gifts_for(p_user);
  select id, full_name, phone, email into v_profile from public.profiles where id = p_user;
  if v_profile.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select * into v_wallet from public.customer_wallets where user_id = p_user;
  return jsonb_build_object(
    'ok', true,
    'user', jsonb_build_object('id', v_profile.id, 'full_name', v_profile.full_name,
                               'phone', v_profile.phone, 'email', v_profile.email),
    'refund_piastres', coalesce(v_wallet.refund_piastres, 0),
    'gift_piastres', coalesce(v_wallet.gift_piastres, 0),
    'gifts', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'amount_piastres', g.amount_piastres,
          'remaining_piastres', g.remaining_piastres, 'expires_at', g.expires_at,
          'reason', g.reason, 'status', g.status)
        order by g.created_at desc)
        from public.customer_wallet_gifts g where g.user_id = p_user), '[]'::jsonb),
    'transactions', coalesce((
      select jsonb_agg(x order by x.created_at desc) from (
        select t.id, t.bucket, t.type, t.amount_piastres, t.reference, t.reason,
               t.order_id, t.created_at, o.number as order_number
          from public.customer_wallet_transactions t
          left join public.orders o on o.id = t.order_id
          where t.user_id = p_user
          order by t.created_at desc
          limit 100) x), '[]'::jsonb));
end $$;

-- fn_admin_decide_ad_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_decide_ad_order(p_order_id uuid, p_decision text, p_reason text DEFAULT NULL::text, p_refund_method text DEFAULT 'wallet'::text, p_banners jsonb DEFAULT '[]'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_order public.ad_orders%rowtype; v_days int; v_a jsonb; v_place public.ad_placements%rowtype;
  v_banner uuid; v_camp uuid; v_owner uuid; v_pos int := 0; v_details jsonb; v_method text; v_wr uuid;
  v_name text; v_limit int; v_b jsonb; v_bplace text; v_bcat uuid; v_img text; v_link text; v_store_ar text; v_store_en text;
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
          update public.banners set placement = v_bplace, category_id = v_bcat, vendor_id = v_order.vendor_id, is_active = true,
                 starts_at = now(), ends_at = now() + make_interval(days => v_days),
                 link_url = coalesce(nullif(v_b->>'link_url', ''), link_url)
           where id = (v_b->>'banner_id')::uuid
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
end $_$;

-- fn_admin_decide_product: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_decide_product(p_product uuid, p_decision text, p_note text DEFAULT NULL::text, p_expected_submitted_at timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_product public.products%rowtype;
  v_owner   uuid;
  v_note    text := nullif(trim(coalesce(p_note, '')), '');
  v_before  text;
begin
  perform public.fn_assert_active_actor();
  if not (public.has_permission('products.review') or public.has_permission('products.review')) then
    raise exception 'not allowed: reviewer permission required' using errcode = '42501';
  end if;
  if p_decision not in ('approve', 'approve_notes', 'reject', 'reject_final') then
    return jsonb_build_object('ok', false, 'reason', 'bad_decision');
  end if;
  select * into v_product from public.products where id = p_product and deleted_at is null for update;
  if v_product.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_product.rejected_final then
    return jsonb_build_object('ok', false, 'reason', 'rejected_final');
  end if;
  if p_decision = 'reject_final' then
    if v_product.status not in ('pending', 'rejected', 'approved') then
      return jsonb_build_object('ok', false, 'reason', 'bad_status');
    end if;
  elsif p_decision = 'reject' and v_product.status in ('pending', 'approved') then
    null; -- return-for-changes: an approved product can be sent back as well
  elsif v_product.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;
  -- the seller sent a new version (or withdrew it for editing) meanwhile
  if p_expected_submitted_at is not null and v_product.submitted_at is distinct from p_expected_submitted_at then
    return jsonb_build_object('ok', false, 'reason', 'stale');
  end if;
  if p_decision in ('approve_notes', 'reject', 'reject_final') and coalesce(length(v_note), 0) < 3 then
    return jsonb_build_object('ok', false, 'reason', 'note_required');
  end if;
  -- the seller's brand is still an unaccepted proposal: decide the brand first
  if p_decision like 'approve%' and exists (
    select 1 from public.brands
     where id = v_product.brand_id and review_status = 'pending' and deleted_at is null
  ) then
    return jsonb_build_object('ok', false, 'reason', 'brand_pending');
  end if;

  v_before := v_product.status;
  update public.products set
    status = case when p_decision like 'approve%' then 'approved' else 'rejected' end,
    rejection_reason = case when p_decision like 'reject%' then v_note else null end,
    review_note = case when p_decision = 'approve_notes' then v_note else null end,
    rejected_final = (p_decision = 'reject_final'),
    published_at = case when p_decision like 'approve%' then now() else null end,
    reviewed_at = now(),
    reviewed_by = auth.uid()
  where id = v_product.id
  returning * into v_product;

  select owner_id into v_owner from public.vendors where id = v_product.vendor_id;
  perform public.fn_notify(v_owner,
    case when p_decision like 'approve%' then 'product.approved' else 'product.rejected' end,
    jsonb_build_object('product_id', v_product.id, 'name_ar', v_product.name_ar, 'name_en', v_product.name_en,
                       'reason', v_note, 'final', p_decision = 'reject_final'));

  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), 'product.review', 'products', v_product.id::text,
          jsonb_build_object('status', v_before),
          jsonb_build_object('status', v_product.status, 'decision', p_decision, 'note', v_note));

  return jsonb_build_object('ok', true, 'status', v_product.status);
end $$;

-- fn_admin_decide_refund: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_decide_refund(p_request_id uuid, p_items jsonb, p_note text DEFAULT NULL::text, p_options jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_req public.refund_requests%rowtype; v_res jsonb; v_ex jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('refunds.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_req from public.refund_requests where id = p_request_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_req.status <> 'pending_admin' then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;
  if v_req.resolution <> 'refund' and coalesce(p_options->>'resolution', '') = 'refund' then
    update public.refund_requests set resolution = 'refund' where id = p_request_id;
    perform public.fn_refund_event(p_request_id, 'resolution_changed', p_note, jsonb_build_object('to', 'refund'));
  end if;
  v_res := public.fn_refund_apply(p_request_id, p_items, p_options, p_note);
  if coalesce((v_res->>'ok')::boolean, false) and v_res->>'status' = 'approved' then
    v_ex := public.fn_refund_make_exchange(p_request_id, p_options->>'credit_destination');
    if not coalesce((v_ex->>'skipped')::boolean, false) then
      v_res := v_res || jsonb_build_object('exchange', v_ex);
    end if;
  end if;
  return v_res;
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
end $$;

-- fn_admin_decide_store_change: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_decide_store_change(p_request uuid, p_decision text, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_req public.vendor_change_requests%rowtype;
  v_rec public.vendors%rowtype;
  v_owner uuid;
  f text;
begin
  perform public.fn_assert_active_actor();
  if not (public.has_permission('store_changes.review') or public.has_permission('vendors.review')) then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_decision not in ('approve', 'reject') then return jsonb_build_object('ok', false, 'reason', 'bad_decision'); end if;
  select * into v_req from public.vendor_change_requests where id = p_request for update;
  if v_req.id is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_req.status <> 'pending' then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;
  if p_decision = 'reject' and length(btrim(coalesce(p_reason, ''))) < 3 then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;

  if p_decision = 'approve' then
    v_rec := jsonb_populate_record(null::public.vendors, v_req.changes);
    foreach f in array public.fn_store_review_fields() loop
      if v_req.changes ? f then
        execute format('update public.vendors set %I = ($1).%I, updated_at = now() where id = $2', f, f) using v_rec, v_req.vendor_id;
      end if;
    end loop;
  end if;

  update public.vendor_change_requests set
    status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
    reason = nullif(btrim(coalesce(p_reason, '')), ''),
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = v_req.id;

  select owner_id into v_owner from public.vendors where id = v_req.vendor_id;
  perform public.fn_notify(v_owner, 'vendor.change_' || p_decision || 'd',
    jsonb_build_object('vendor_id', v_req.vendor_id, 'request_id', v_req.id, 'reason', nullif(btrim(coalesce(p_reason, '')), '')));
  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), 'vendor.change_' || p_decision, 'vendors', v_req.vendor_id::text, v_req.previous,
          case when p_decision = 'approve' then v_req.changes else jsonb_build_object('rejected', v_req.changes, 'reason', p_reason) end);
  return jsonb_build_object('ok', true);
end $_$;

-- fn_admin_delete_packaging_item: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_delete_packaging_item(p_item_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_item public.packaging_items%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_item from public.packaging_items where id = p_item_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if exists (select 1 from public.packaging_order_items where item_id = p_item_id) then
    update public.packaging_items set is_active = false, deleted_at = now(), updated_at = now() where id = p_item_id;
    perform public.fn_audit('packaging.item_archived', 'packaging_items', p_item_id::text, to_jsonb(v_item), null);
    return jsonb_build_object('ok', true, 'archived', true);
  end if;
  delete from public.packaging_items where id = p_item_id;
  perform public.fn_audit('packaging.item_deleted', 'packaging_items', p_item_id::text, to_jsonb(v_item), null);
  return jsonb_build_object('ok', true, 'archived', false);
end $$;

-- fn_admin_delete_products: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_delete_products(p_ids uuid[], p_reason text, p_mode text DEFAULT 'delete'::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid;
  v_before jsonb;
  v_deleted int := 0;
  v_archived int := 0;
  v_sold_archived int := 0;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_mode not in ('delete', 'archive') then return jsonb_build_object('ok', false, 'reason', 'bad_mode'); end if;
  if coalesce(length(trim(p_reason)), 0) < 3 then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 or array_length(p_ids, 1) > 200 then
    return jsonb_build_object('ok', false, 'reason', 'bad_selection');
  end if;

  foreach v_id in array p_ids loop
    select to_jsonb(p) into v_before from public.products p where p.id = v_id;
    continue when v_before is null;

    if p_mode = 'delete' and not exists (select 1 from public.order_items oi where oi.product_id = v_id) then
      delete from public.products where id = v_id;
      perform public.fn_audit('product.deleted', 'products', v_id::text,
        jsonb_build_object('name_ar', v_before->>'name_ar', 'name_en', v_before->>'name_en', 'vendor_id', v_before->>'vendor_id', 'status', v_before->>'status'),
        jsonb_build_object('reason', p_reason, 'deleted', true));
      v_deleted := v_deleted + 1;
    else
      if (v_before->>'deleted_at') is null then
        update public.products set deleted_at = now(), updated_at = now() where id = v_id;
        perform public.fn_audit('product.archived', 'products', v_id::text,
          jsonb_build_object('deleted_at', null),
          jsonb_build_object('reason', p_reason, 'archived', true, 'sold_before', p_mode = 'delete'));
      end if;
      v_archived := v_archived + 1;
      if p_mode = 'delete' then v_sold_archived := v_sold_archived + 1; end if;
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'deleted', v_deleted, 'archived', v_archived, 'sold_archived', v_sold_archived);
end $$;

-- fn_admin_delete_role: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_delete_role(p_slug text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('staff.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_slug in ('admin', 'staff', 'vendor', 'customer') or exists (select 1 from public.roles where slug = p_slug and is_system) then
    return jsonb_build_object('ok', false, 'reason', 'system_role');
  end if;
  -- members fall back to the default staff role (FK on delete set null)
  delete from public.roles where slug = p_slug;
  perform public.fn_audit('role.delete', 'roles', p_slug, null, null);
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_delete_user: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_delete_user(p_user uuid, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_role text; v_name text; v_email text; v_vendor uuid; v_wallet bigint;
begin
  perform public.fn_assert_active_actor();
  if not (public.is_admin() or public.has_permission('users.delete')) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_user = auth.uid() then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  select role, full_name, email into v_role, v_name, v_email from public.profiles where id = p_user;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_role = 'admin' then return jsonb_build_object('ok', false, 'reason', 'higher_rank'); end if; -- admin accounts are out of reach
  if v_role in ('admin', 'staff') and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_role = 'admin' and (select count(*) from public.profiles where role = 'admin' and id <> p_user) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'last_admin');
  end if;
  if exists (select 1 from public.orders where user_id = p_user) then
    return jsonb_build_object('ok', false, 'reason', 'has_orders');
  end if;
  select id into v_vendor from public.vendors where owner_id = p_user limit 1;
  if v_vendor is not null then
    if exists (select 1 from public.order_items where vendor_id = v_vendor)
       or exists (select 1 from public.order_vendor_groups where vendor_id = v_vendor)
       or exists (select 1 from public.packaging_orders where vendor_id = v_vendor)
       or exists (select 1 from public.packaging_returns where vendor_id = v_vendor) then
      return jsonb_build_object('ok', false, 'reason', 'store_has_orders');
    end if;
    select coalesce(available_piastres, 0) + coalesce(pending_piastres, 0) into v_wallet from public.wallets where vendor_id = v_vendor;
    if coalesce(v_wallet, 0) <> 0 then
      return jsonb_build_object('ok', false, 'reason', 'wallet_balance');
    end if;
    delete from public.packaging_balances where vendor_id = v_vendor;
  end if;

  -- clear "touched by" references (NO ACTION foreign keys)
  update public.vendors set reviewed_by = null where reviewed_by = p_user;
  update public.vendor_documents set reviewed_by = null where reviewed_by = p_user;
  update public.refund_requests set executed_by = null where executed_by = p_user;
  update public.refund_request_items set decided_by = null where decided_by = p_user;
  update public.withdrawal_requests set reviewed_by = null where reviewed_by = p_user;
  update public.vendor_penalties set waived_by = null where waived_by = p_user;
  update public.ad_campaigns set granted_by = null where granted_by = p_user;
  update public.vendor_level_history set actor = null where actor = p_user;
  update public.staging_templates set reviewed_by = null where reviewed_by = p_user;
  update public.vendor_status_history set actor = null where actor = p_user;
  if exists (select 1 from public.withdrawal_requests w where w.requested_by = p_user
             and (v_vendor is null or w.vendor_id <> v_vendor)) then
    return jsonb_build_object('ok', false, 'reason', 'has_history');
  end if;

  perform public.fn_audit('user.deleted', 'profiles', p_user::text,
    jsonb_build_object('role', v_role, 'full_name', v_name, 'email', v_email, 'vendor_id', v_vendor),
    jsonb_build_object('reason', nullif(trim(coalesce(p_reason, '')), '')));
  delete from auth.users where id = p_user;
  return jsonb_build_object('ok', true);
exception when foreign_key_violation or not_null_violation then
  return jsonb_build_object('ok', false, 'reason', 'has_history');
end $$;

-- fn_admin_edit_email_template: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_edit_email_template(p_key text, p_revision integer, p_intent text, p_content jsonb DEFAULT NULL::jsonb, p_restore_version integer DEFAULT NULL::integer, p_html_ar text DEFAULT NULL::text, p_html_en text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare t public.email_templates; c jsonb; updated public.email_templates;
begin
  perform public.fn_assert_active_actor();
  if not public.can_edit_email_templates() then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  select * into t from public.email_templates where key=p_key for update;
  if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
  if t.revision<>p_revision then return jsonb_build_object('ok',false,'reason','conflict'); end if;
  if p_intent not in ('draft','publish','restore') then return jsonb_build_object('ok',false,'reason','bad_intent'); end if;
  if p_intent='restore' then
    select jsonb_build_object('ar',snapshot->'content_ar','en',snapshot->'content_en') into c
      from public.email_template_versions where template_key=p_key and version=p_restore_version;
  else c:=p_content; end if;
  if c is null or not public.email_content_valid(c,t.variables) then
    return jsonb_build_object('ok',false,'reason','invalid_content');
  end if;
  if p_key like 'auth:%' then
    if p_key='auth:invite' then
      if c->'ar'->>'buttonUrl' !~ '\{\{\s*confirmation_url\s*\}\}' or c->'en'->>'buttonUrl' !~ '\{\{\s*confirmation_url\s*\}\}' then
        return jsonb_build_object('ok',false,'reason','invalid_content');
      end if;
    elsif ((c->'ar'->>'body') || (c->'ar'->>'code')) !~ '\{\{\s*code\s*\}\}' or ((c->'en'->>'body') || (c->'en'->>'code')) !~ '\{\{\s*code\s*\}\}' then
      return jsonb_build_object('ok',false,'reason','invalid_content');
    end if;
  end if;
  if p_intent='draft' then
    update public.email_templates set draft_content=c,draft_updated_at=now(),revision=revision+1 where key=p_key returning * into updated;
  else
    update public.email_templates set content_ar=c->'ar',content_en=c->'en',
      subject_ar=c->'ar'->>'subject',subject_en=c->'en'->>'subject',
      html_ar=coalesce(p_html_ar,html_ar),html_en=coalesce(p_html_en,html_en),
      draft_content=null,draft_updated_at=null,version=version+1,revision=revision+1,
      updated_at=now(),updated_by=auth.uid() where key=p_key returning * into updated;
    insert into public.email_template_versions(template_key,version,snapshot,published_by)
      values(p_key,updated.version,to_jsonb(updated),auth.uid());
  end if;
  perform public.fn_audit('email_template.' || p_intent,'email_templates',p_key,null,
    jsonb_build_object('version',updated.version,'revision',updated.revision));
  return jsonb_build_object('ok',true,'version',updated.version,'revision',updated.revision);
end $$;

-- fn_admin_evaluate_achievements: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_evaluate_achievements() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('badges.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  return public.fn_evaluate_all_achievements();
end
$$;

-- fn_admin_execute_refund: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_execute_refund(p_request_id uuid, p_note text DEFAULT NULL::text, p_method text DEFAULT 'original'::text, p_reference text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_req public.refund_requests%rowtype;
  v_order public.orders%rowtype;
  v_refunded bigint;
  v_wallet_res jsonb;
  v_due integer;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('refunds.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_req from public.refund_requests where id = p_request_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_req.status = 'refunded' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if v_req.status <> 'approved' then return jsonb_build_object('ok', false, 'reason', 'not_approved'); end if;
  if v_req.logistics_status = 'awaiting_return' then
    return jsonb_build_object('ok', false, 'reason', 'awaiting_return');
  end if;
  -- an exchange pays out only what the replacement order and the wallet did not take
  v_due := v_req.refund_total_piastres - coalesce(v_req.exchange_applied_piastres, 0)
           - coalesce(v_req.exchange_wallet_piastres, 0);
  if v_req.resolution <> 'refund' and v_due <= 0 then
    perform public.fn_refund_close_exchange(p_request_id);
    return jsonb_build_object('ok', true, 'exchange', true);
  end if;
  if coalesce(p_method, '') not in ('original', 'bank_transfer', 'wallet', 'cash', 'other', 'store_wallet') then
    return jsonb_build_object('ok', false, 'reason', 'bad_method');
  end if;
  update public.refund_requests set status = 'refunded', executed_at = now(), executed_by = auth.uid(),
         execution_note = nullif(trim(coalesce(p_note, '')), ''),
         refund_method = p_method, refund_reference = nullif(trim(coalesce(p_reference, '')), '')
   where id = p_request_id;
  -- refund into the customer's wallet (refund balance, never expires)
  if p_method = 'store_wallet' and v_due > 0 then
    v_wallet_res := public.fn_wallet_post(
      v_req.user_id, 'refund',
      case when v_req.source = 'cancel' then 'cancel_credit' else 'refund_credit' end,
      v_due, 'refund:' || v_req.id::text,
      coalesce(nullif(trim(coalesce(p_note, '')), ''), 'refund'),
      v_req.order_id, v_req.id, null, '{}'::jsonb);
    if not coalesce((v_wallet_res->>'ok')::boolean, false) then
      raise exception 'wallet_failed:%', coalesce(v_wallet_res->>'reason', 'unknown');
    end if;
    perform public.fn_notify(v_req.user_id, 'wallet_credited', jsonb_build_object(
      'ar', jsonb_build_object('title', 'رصيد في محفظتك',
        'body', 'أضيف ' || round(v_due / 100.0, 2) || ' ج.م إلى محفظتك'),
      'en', jsonb_build_object('title', 'Money added to your wallet',
        'body', 'EGP ' || round(v_due / 100.0, 2) || ' was added to your wallet balance'),
      'link', '/account/wallet'));
  end if;
  select * into v_order from public.orders where id = v_req.order_id for update;
  select coalesce(sum(refund_total_piastres), 0) into v_refunded
    from public.refund_requests where order_id = v_order.id and status = 'refunded';
  update public.orders set payment_status = case when v_refunded >= v_order.total_piastres then 'refunded'
                                                 else 'partially_refunded' end, updated_at = now()
   where id = v_order.id and v_refunded > 0;
  insert into public.order_status_history (order_id, status, note, actor)
  values (v_order.id, v_order.status, 'refund_executed', auth.uid());
  perform public.fn_refund_event(p_request_id, 'refunded', p_note,
    jsonb_build_object('method', p_method, 'reference', p_reference, 'amount_piastres', v_due));
  perform public.fn_audit('refund.executed', 'refund_requests', p_request_id::text,
    jsonb_build_object('status', 'approved'),
    jsonb_build_object('status', 'refunded', 'method', p_method, 'reference', p_reference,
                       'amount_piastres', v_due));
  perform public.fn_notify(v_order.user_id, 'refund_executed', jsonb_build_object(
    'ar', jsonb_build_object('title', 'تم رد المبلغ', 'body', 'تم رد ' || round(v_due / 100.0, 2) || ' ج.م — الطلب ' || v_order.number),
    'en', jsonb_build_object('title', 'Refund issued', 'body', 'EGP ' || round(v_due / 100.0, 2) || ' refunded — order ' || v_order.number),
    'link', '/account/returns'));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_finalize_new_user: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_finalize_new_user(p_user uuid, p_role text, p_full_name text, p_phone text, p_locale text, p_grants text[] DEFAULT '{}'::text[], p_revokes text[] DEFAULT '{}'::text[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_doc public.legal_documents%rowtype; v_base text; v_staff text;
begin
  perform public.fn_assert_active_actor();
  select base, staff_role into v_base, v_staff from public.fn_resolve_role(p_role);
  if v_base is null then return jsonb_build_object('ok', false, 'reason', 'bad_role'); end if;
  if v_base in ('admin', 'staff') and not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_base = 'vendor' and not (public.has_permission('users.create') or public.has_permission('vendors.create')) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_base = 'customer' and not public.has_permission('users.create') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if not exists (select 1 from public.profiles where id = p_user) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  update public.profiles
     set role = v_base,
         staff_role = v_staff,
         full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
         phone = coalesce(nullif(trim(coalesce(p_phone, '')), ''), phone),
         locale = case when p_locale in ('ar', 'en') then p_locale else locale end,
         updated_at = now()
   where id = p_user;

  if v_base = 'staff' and (cardinality(coalesce(p_grants, '{}')) > 0 or cardinality(coalesce(p_revokes, '{}')) > 0) then
    insert into public.user_permissions (user_id, permission, granted)
      select p_user, k, true from unnest(p_grants) k where k ~ '^[a-z_]+\.[a-z_]+$'
      union select p_user, k, false from unnest(p_revokes) k where k ~ '^[a-z_]+\.[a-z_]+$' and k <> all (coalesce(p_grants, '{}'))
    on conflict do nothing;
  end if;

  select * into v_doc from public.legal_documents where kind = 'terms' and is_current;
  if v_doc.id is not null then
    insert into public.legal_acceptances (user_id, document_id, kind, version, context, accepted_at)
    values (p_user, v_doc.id, 'terms', v_doc.version, 'admin_created', now())
    on conflict (user_id, document_id) do nothing;
  end if;

  perform public.fn_audit('user.created', 'profiles', p_user::text, null,
    jsonb_build_object('role', v_base, 'staff_role', v_staff, 'grants', to_jsonb(coalesce(p_grants, '{}')), 'revokes', to_jsonb(coalesce(p_revokes, '{}'))));
  return jsonb_build_object('ok', true);
end $_$;

-- fn_admin_grant_ad: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_grant_ad(p_vendor_id uuid, p_package_id uuid, p_days integer DEFAULT NULL::integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_pkg public.ad_packages%rowtype; v_days integer; v_campaign uuid; v_product uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('ads.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_pkg from public.ad_packages where id = p_package_id;
  if not found or not v_pkg.is_active then
    return jsonb_build_object('ok', false, 'reason', 'package_unavailable');
  end if;
  v_days := coalesce(p_days, v_pkg.duration_days);
  if v_days is null or v_days <= 0 then return jsonb_build_object('ok', false, 'reason', 'bad_days'); end if;

  insert into public.ad_campaigns (package_id, vendor_id, product_id, source, status,
      started_at, ends_at, granted_by)
  values (p_package_id, p_vendor_id,
          (select id from public.products
            where vendor_id = p_vendor_id and status = 'approved' and deleted_at is null
            order by created_at desc limit 1),
          'admin_grant', 'active', now(), now() + make_interval(days => v_days), auth.uid())
  returning id into v_campaign;

  perform public.fn_audit('ad.granted', 'ad_campaigns', v_campaign::text, null,
    jsonb_build_object('vendor_id', p_vendor_id, 'package_id', p_package_id, 'days', v_days));
  return jsonb_build_object('ok', true, 'campaign_id', v_campaign);
end $$;

-- fn_admin_hide_product: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_hide_product(p_product_id uuid, p_hide boolean, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_before boolean;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('products.edit') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_hide and (p_reason is null or length(trim(p_reason)) < 3) then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  select event_hidden into v_before from public.products where id = p_product_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  update public.products set event_hidden = p_hide, updated_at = now() where id = p_product_id;
  perform public.fn_audit('product.hidden', 'products', p_product_id::text,
    jsonb_build_object('event_hidden', v_before),
    jsonb_build_object('event_hidden', p_hide, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_import_areas: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_import_areas(p_rows jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare r jsonb; v_gid smallint; v_pickup integer;
  v_created int := 0; v_updated int := 0; v_skipped int := 0; v_errors jsonb := '[]'::jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('zones.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  for r in select j from jsonb_array_elements(p_rows) j loop
    v_gid := null; v_pickup := null;
    begin
      v_gid := (r->>'governorate_id')::smallint;
    exception when others then
      v_errors := v_errors || jsonb_build_object('row', r, 'error', 'bad_governorate'); continue;
    end;
    if v_gid is null or not exists (select 1 from public.governorates g where g.id = v_gid) then
      v_errors := v_errors || jsonb_build_object('row', r, 'error', 'unknown_governorate'); continue;
    end if;
    if coalesce(trim(coalesce(r->>'name_ar','')), '') = '' then
      v_errors := v_errors || jsonb_build_object('row', r, 'error', 'name_required'); continue;
    end if;
    if coalesce(r->>'pickup_fee_piastres', '')::text <> '' then
      v_pickup := (r->>'pickup_fee_piastres')::integer;
      if v_pickup is null or v_pickup < 0 then
        v_errors := v_errors || jsonb_build_object('row', r, 'error', 'bad_fee'); continue;
      end if;
    end if;

    if exists (select 1 from public.areas a
               where a.governorate_id = v_gid and a.name_ar = r->>'name_ar') then
      update public.areas set
          name_en = coalesce(nullif(trim(coalesce(r->>'name_en','')), ''), name_en),
          pickup_fee_piastres = coalesce(v_pickup, pickup_fee_piastres)
        where governorate_id = v_gid and name_ar = r->>'name_ar';
      v_updated := v_updated + 1;
    else
      insert into public.areas (governorate_id, name_ar, name_en, pickup_fee_piastres, sort)
      values (v_gid, r->>'name_ar', coalesce(nullif(trim(coalesce(r->>'name_en','')), ''), ''),
              coalesce(v_pickup, (select shipping_fee_piastres from public.governorates where id = v_gid)),
              (select coalesce(max(sort),0)+1 from public.areas where governorate_id = v_gid));
      v_created := v_created + 1;
    end if;
  end loop;
  perform public.fn_audit('areas.imported', 'areas', null, null,
    jsonb_build_object('created', v_created, 'updated', v_updated, 'errors', jsonb_array_length(v_errors)));
  return jsonb_build_object('ok', true, 'created', v_created, 'updated', v_updated,
    'errors', v_errors);
end $$;

-- fn_admin_log_product_edit: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_log_product_edit(p_product_id uuid, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_reason  text := nullif(trim(coalesce(p_reason, '')), '');
  v_product public.products%rowtype;
  v_owner   uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('products.edit') then
    raise exception 'not allowed: products.edit permission required' using errcode = '42501';
  end if;
  if v_reason is null or length(v_reason) < 5 then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  select * into v_product from public.products where id = p_product_id and deleted_at is null;
  if v_product.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (auth.uid(), 'product.admin_edit', 'products', v_product.id::text,
          jsonb_build_object('reason', v_reason, 'status', v_product.status));

  select owner_id into v_owner from public.vendors where id = v_product.vendor_id;
  if v_owner is not null then
    perform public.fn_notify(v_owner, 'product.admin_edited', jsonb_build_object(
      'product_id', v_product.id, 'name_ar', v_product.name_ar, 'name_en', v_product.name_en,
      'reason', v_reason));
  end if;

  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_log_test_email: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_log_test_email(p_template text, p_to text, p_status text, p_error text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_status not in ('sent', 'failed', 'not_configured') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  insert into public.email_logs (to_email, template, provider, status, error, message_id)
  values (p_to, p_template, 'resend', p_status, p_error, null);
  perform public.fn_audit('email_template.test_send', 'email_templates', p_template, null,
    jsonb_build_object('to', p_to, 'status', p_status));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_packaging_order_action: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_packaging_order_action(p_order_id uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_order public.packaging_orders%rowtype;
  v_bal public.packaging_balances%rowtype;
  v_refund integer;
  v_method text := coalesce(nullif(p_payload->>'refund_method', ''), 'wallet');
  v_owner uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_order from public.packaging_orders where id = p_order_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;

  if p_action = 'process' then
    if v_order.status <> 'confirmed' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
    update public.packaging_orders set status = 'processing', updated_at = now() where id = p_order_id;
  elsif p_action = 'ship' then
    if v_order.status not in ('confirmed', 'processing') then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
    update public.packaging_orders set status = 'shipped', shipped_at = now(), updated_at = now(),
           carrier = nullif(trim(coalesce(p_payload->>'carrier', '')), ''),
           tracking_number = nullif(trim(coalesce(p_payload->>'tracking_number', '')), '')
     where id = p_order_id;
  elsif p_action = 'deliver' then
    if v_order.status <> 'shipped' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
    update public.packaging_orders set status = 'delivered', delivered_at = now(), updated_at = now() where id = p_order_id;
    -- cash on delivery: the courier collected the full amount
    if v_order.payment_method = 'cod' and v_order.payment_status = 'cod_pending' then
      insert into public.packaging_payments (order_id, kind, method, provider, provider_ref, amount_piastres, status, created_by)
      values (p_order_id, 'cod', 'cod', 'cod', 'cod:' || p_order_id::text, v_order.total_piastres, 'succeeded', auth.uid())
      on conflict (provider, provider_ref) do nothing;
      update public.packaging_orders set paid_piastres = total_piastres, payment_status = 'paid' where id = p_order_id;
    end if;
  elsif p_action = 'cancel' then
    if v_order.status in ('delivered', 'cancelled') then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
    if coalesce(trim(p_payload->>'reason'), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
    if v_method not in ('wallet', 'original') then return jsonb_build_object('ok', false, 'reason', 'bad_method'); end if;
    update public.packaging_orders set status = 'cancelled', cancelled_at = now(), cancel_reason = trim(p_payload->>'reason'),
           payment_status = case when paid_piastres = 0 then 'unpaid' else payment_status end, updated_at = now()
     where id = p_order_id returning * into v_order;
    perform public.fn_packaging_restock(p_order_id);
    -- the open balance dies with the order; whatever was paid goes back
    update public.packaging_balances set status = 'cancelled', amount_piastres = 0, updated_at = now(),
           note = 'Order cancelled'
     where order_id = p_order_id and status = 'open';
    v_refund := v_order.paid_piastres - v_order.refunded_piastres;
    -- a balance already collected from the wallet always returns to the wallet
    select * into v_bal from public.packaging_balances where order_id = p_order_id and status = 'collected';
    if v_bal.id is not null and v_refund > 0 then
      perform public.fn_packaging_refund_money(v_order, least(v_bal.original_piastres, v_refund), 'wallet', null,
        'pkgcancel-bal:' || p_order_id::text, 'Packaging order cancelled — collected balance returned');
      v_refund := v_refund - least(v_bal.original_piastres, v_refund);
      select * into v_order from public.packaging_orders where id = p_order_id;
    end if;
    if v_refund > 0 then
      perform public.fn_packaging_refund_money(v_order, v_refund, v_method, p_payload->>'reference',
        'pkgcancel:' || p_order_id::text, 'Packaging order cancelled');
    end if;
  else
    return jsonb_build_object('ok', false, 'reason', 'bad_action');
  end if;

  perform public.fn_packaging_event(p_order_id, null, p_action, p_payload->>'reason', p_payload);
  perform public.fn_audit('packaging.order_' || p_action, 'packaging_orders', p_order_id::text,
    jsonb_build_object('status', v_order.status), p_payload);
  select owner_id into v_owner from public.vendors where id = v_order.vendor_id;
  perform public.fn_notify(v_owner, 'packaging_status', jsonb_build_object(
    'ar', jsonb_build_object('title', 'طلب التغليف ' || v_order.number, 'body', case p_action
      when 'process' then 'جارٍ التجهيز' when 'ship' then 'تم الشحن' when 'deliver' then 'تم التسليم' else 'تم الإلغاء' end),
    'en', jsonb_build_object('title', 'Packaging order ' || v_order.number, 'body', case p_action
      when 'process' then 'Being prepared' when 'ship' then 'Shipped' when 'deliver' then 'Delivered' else 'Cancelled' end),
    'link', '/vendor/packaging/orders/' || v_order.number));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_packaging_record_payment: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_packaging_record_payment(p_order_id uuid, p_amount integer, p_reference text, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_number text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if coalesce(trim(p_reference), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reference_required'); end if;
  select number into v_number from public.packaging_orders where id = p_order_id;
  if v_number is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return public.fn_packaging_apply_payment(v_number, 'manual', trim(p_reference), 'succeeded', p_amount,
    jsonb_build_object('note', p_note), 'manual');
end $$;

-- fn_admin_packaging_return_action: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_packaging_return_action(p_return_id uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_ret public.packaging_returns%rowtype;
  v_order public.packaging_orders%rowtype;
  v_bal public.packaging_balances%rowtype;
  v_value integer; v_amount integer; v_offset integer := 0; v_cash integer;
  v_method text := coalesce(nullif(p_payload->>'refund_method', ''), 'wallet');
  v_owner uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('packaging.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_ret from public.packaging_returns where id = p_return_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select * into v_order from public.packaging_orders where id = v_ret.order_id for update;
  select coalesce(sum(round(oi.line_total_piastres::numeric * ri.qty / oi.qty)), 0)::int into v_value
    from public.packaging_return_items ri join public.packaging_order_items oi on oi.id = ri.order_item_id
   where ri.return_id = p_return_id;

  if p_action = 'approve' then
    if v_ret.status <> 'requested' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
    v_amount := coalesce(nullif(p_payload->>'amount_piastres', '')::int, v_value);
    v_amount := least(greatest(v_amount, 0), v_value, v_order.paid_piastres + coalesce(
      (select amount_piastres from public.packaging_balances where order_id = v_order.id and status = 'open'), 0) - v_order.refunded_piastres);
    update public.packaging_returns set status = 'approved', refund_piastres = v_amount, decided_at = now(),
           admin_note = nullif(trim(coalesce(p_payload->>'note', '')), '') where id = p_return_id;
  elsif p_action = 'reject' then
    if v_ret.status <> 'requested' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
    if coalesce(trim(p_payload->>'note'), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
    update public.packaging_returns set status = 'rejected', decided_at = now(), admin_note = trim(p_payload->>'note') where id = p_return_id;
  elsif p_action = 'receive' then
    if v_ret.status <> 'approved' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
    if not v_ret.restocked then
      update public.packaging_items i set stock_base = i.stock_base + x.base, updated_at = now()
        from (select oi.item_id, sum(round(oi.base_qty::numeric * ri.qty / oi.qty))::int as base
                from public.packaging_return_items ri join public.packaging_order_items oi on oi.id = ri.order_item_id
               where ri.return_id = p_return_id group by oi.item_id) x
       where i.id = x.item_id;
    end if;
    update public.packaging_returns set status = 'received', received_at = now(), restocked = true where id = p_return_id;
  elsif p_action = 'refund' then
    if v_ret.status <> 'received' then return jsonb_build_object('ok', false, 'reason', 'invalid_transition'); end if;
    if v_method not in ('wallet', 'original') then return jsonb_build_object('ok', false, 'reason', 'bad_method'); end if;
    -- an unpaid balance is reduced first: the seller never pays for what came back
    select * into v_bal from public.packaging_balances where order_id = v_order.id and status = 'open' for update;
    if v_bal.id is not null then
      v_offset := least(v_bal.amount_piastres, v_ret.refund_piastres);
      update public.packaging_balances set amount_piastres = amount_piastres - v_offset,
             status = case when amount_piastres - v_offset = 0 then 'settled_by_return' else 'open' end,
             note = 'Reduced by return ' || v_ret.number, updated_at = now()
       where id = v_bal.id;
    end if;
    v_cash := v_ret.refund_piastres - v_offset;
    if v_cash > 0 then
      perform public.fn_packaging_refund_money(v_order, v_cash, v_method, p_payload->>'reference',
        'pkgret:' || p_return_id::text, 'Packaging return ' || v_ret.number);
    end if;
    update public.packaging_returns set status = 'refunded', refunded_at = now(), balance_offset_piastres = v_offset,
           refund_method = v_method, refund_reference = nullif(trim(coalesce(p_payload->>'reference', '')), '')
     where id = p_return_id;
  else
    return jsonb_build_object('ok', false, 'reason', 'bad_action');
  end if;

  perform public.fn_packaging_event(v_ret.order_id, p_return_id, 'return_' || p_action, p_payload->>'note', p_payload);
  perform public.fn_audit('packaging.return_' || p_action, 'packaging_returns', p_return_id::text,
    jsonb_build_object('status', v_ret.status), p_payload);
  select owner_id into v_owner from public.vendors where id = v_ret.vendor_id;
  perform public.fn_notify(v_owner, 'packaging_return', jsonb_build_object(
    'ar', jsonb_build_object('title', 'مرتجع التغليف ' || v_ret.number, 'body', case p_action
      when 'approve' then 'تمت الموافقة' when 'reject' then 'تم الرفض' when 'receive' then 'تم الاستلام' else 'تم رد المبلغ' end),
    'en', jsonb_build_object('title', 'Packaging return ' || v_ret.number, 'body', case p_action
      when 'approve' then 'Approved' when 'reject' then 'Rejected' when 'receive' then 'Received' else 'Refunded' end),
    'link', '/vendor/packaging/orders/' || v_order.number));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_product_commission: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_product_commission(p_product uuid) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_vendor uuid; v_leaf uuid;
begin
  perform public.fn_assert_active_actor();
  if not (public.is_admin() or exists (select 1 from public.profiles where id = auth.uid() and role = 'staff' and status <> 'blocked')) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select p.vendor_id, p.leaf_category_id into v_vendor, v_leaf from public.products p where p.id = p_product;
  if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return public.fn_admin_commission_for(v_vendor, v_leaf);
end $$;

-- fn_admin_publish_batch: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_publish_batch(p_batch uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_batch public.import_batches;
  v_pending int; v_rejected int; v_zero int;
  v_first_pending text;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then
    raise exception 'forbidden_admin_only' using errcode = '42501';
  end if;
  select * into v_batch from public.import_batches where id = p_batch for update;
  if not found then raise exception 'batch_not_found'; end if;
  if v_batch.status <> 'staged' then
    raise exception 'batch_not_staged: status=%', v_batch.status;
  end if;
  if v_batch.dry_run then
    raise exception 'batch_is_dry_run: re-import without --dry-run first';
  end if;

  -- PUBLISH GATE (D-14): templates must be approved/adjusted
  select count(*) into v_pending from public.staging_templates
    where batch_id = p_batch and review_status = 'pending';
  if v_pending > 0 then
    select type_key into v_first_pending from public.staging_templates
      where batch_id = p_batch and review_status = 'pending' order by src_row limit 1;
    raise exception 'publish_gate_blocked: % template(s) pending review (first: %)', v_pending, v_first_pending;
  end if;
  select count(*) into v_rejected from public.staging_templates
    where batch_id = p_batch and review_status = 'rejected';
  if v_rejected > 0 then
    raise exception 'publish_gate_blocked: % template(s) rejected', v_rejected;
  end if;
  select count(*) into v_zero from public.staging_templates
    where batch_id = p_batch and cardinality(fields) = 0;
  if v_zero > 0 then
    raise exception 'publish_gate_blocked: % zero-field template(s)', v_zero;
  end if;

  -- gate passed — production copy is deferred (D-16: no target DB provided)
  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (auth.uid(), 'admin.batch.publish_attempted', 'import_batches', p_batch::text,
          jsonb_build_object('gate', 'passed', 'publish', 'deferred_D16'));
  raise exception 'publish_deferred_D16: production target not provided by owner';
end $$;

-- fn_admin_publish_legal: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_publish_legal(p_kind text, p_version text, p_title_ar text, p_title_en text, p_body jsonb, p_notes text DEFAULT NULL::text, p_source_file text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_id uuid; v_prev text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('legal.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_kind not in ('terms', 'seller_agreement') then return jsonb_build_object('ok', false, 'reason', 'bad_kind'); end if;
  if coalesce(p_version, '') !~ '^[0-9A-Za-z.\-]{1,20}$' then return jsonb_build_object('ok', false, 'reason', 'bad_version'); end if;
  if exists (select 1 from public.legal_documents where kind = p_kind and version = p_version) then
    return jsonb_build_object('ok', false, 'reason', 'version_exists');
  end if;
  if jsonb_typeof(p_body -> 'sections') <> 'array' or jsonb_array_length(p_body -> 'sections') = 0 then
    return jsonb_build_object('ok', false, 'reason', 'empty_body');
  end if;
  if coalesce(trim(p_title_ar), '') = '' or coalesce(trim(p_title_en), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'title_required');
  end if;
  select version into v_prev from public.legal_documents where kind = p_kind and is_current;
  update public.legal_documents set is_current = false where kind = p_kind and is_current;
  insert into public.legal_documents (kind, version, title_ar, title_en, body, content_hash, is_current, source_file, notes, published_by)
  values (p_kind, p_version, trim(p_title_ar), trim(p_title_en), p_body, encode(sha256(convert_to(p_body::text, 'UTF8')), 'hex'),
          true, nullif(trim(coalesce(p_source_file, '')), ''), nullif(trim(coalesce(p_notes, '')), ''), auth.uid())
  returning id into v_id;
  perform public.fn_audit('legal.published', 'legal_documents', v_id::text,
    jsonb_build_object('kind', p_kind, 'version', v_prev), jsonb_build_object('kind', p_kind, 'version', p_version));
  return jsonb_build_object('ok', true, 'id', v_id);
end $_$;

-- fn_admin_reinstate_vendor: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_reinstate_vendor(p_vendor uuid, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.vendors set
    status = 'active', suspension_reason = null, suspended_at = null,
    hidden_from_listings = false, hidden_reason = null,
    verification_status = 'submitted', verification_note = nullif(trim(coalesce(p_note, '')), ''),
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_vendor and status = 'suspended' returning * into v;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_suspended'); end if;
  perform public.fn_notify(v.owner_id, 'vendor.reinstated', jsonb_build_object(
    'ar', jsonb_build_object('title', 'تم إعادة تفعيل متجرك', 'body', 'متجرك نشط مجددًا وتوثيقه قيد المراجعة'),
    'en', jsonb_build_object('title', 'Your store is active again', 'body', 'Your store is active and its verification is under review'),
    'link', '/vendor'));
  perform public.fn_audit('vendor.reinstated', 'vendors', p_vendor::text, null, jsonb_build_object('note', p_note));
  return jsonb_build_object('ok', true);
end
$$;

-- fn_admin_reject_brand: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_reject_brand(p_brand uuid, p_replacement uuid, p_note text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_brand   public.brands%rowtype;
  v_rep     public.brands%rowtype;
  v_note    text := nullif(btrim(coalesce(p_note, '')), '');
  v_first   uuid;
  v_count   integer := 0;
begin
  perform public.fn_assert_active_actor();
  if not (public.has_catalog('brands') or public.has_permission('products.review')) then
    raise exception 'not allowed: catalog permission required' using errcode = '42501';
  end if;
  select * into v_brand from public.brands
   where id = p_brand and deleted_at is null for update;
  if v_brand.id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_brand.review_status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;

  if p_replacement is not null then
    select * into v_rep from public.brands
     where id = p_replacement and deleted_at is null
       and is_active and review_status = 'approved';
    if v_rep.id is null then
      return jsonb_build_object('ok', false, 'reason', 'bad_replacement');
    end if;
  end if;

  select p.id into v_first
    from public.products p
    join public.vendors v on v.id = p.vendor_id
   where p.brand_id = v_brand.id and p.deleted_at is null
     and v.owner_id = v_brand.proposed_by
   order by p.updated_at desc limit 1;

  -- the replacement must be offered in the sub-categories of the products it
  -- lands on, or the seller's next save would fail with brand_not_in_category
  if p_replacement is not null then
    insert into public.brand_categories (brand_id, category_id)
    select distinct p_replacement, split_part(c.path, '/', 2)::uuid
      from public.products p
      join public.categories c on c.id = p.leaf_category_id
     where p.brand_id = v_brand.id and p.deleted_at is null
       and split_part(c.path, '/', 2) <> ''
    on conflict do nothing;
  end if;

  update public.products set brand_id = p_replacement where brand_id = v_brand.id;
  get diagnostics v_count = row_count;

  update public.brands set
    review_status = 'rejected',
    review_note = v_note,
    is_active = false,
    deleted_at = now()
  where id = v_brand.id;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (auth.uid(), 'brand.rejected', 'brands', v_brand.id::text,
          jsonb_build_object('name_ar', v_brand.name_ar, 'name_en', v_brand.name_en,
                             'replacement', p_replacement, 'note', v_note, 'products', v_count));

  if v_brand.proposed_by is not null then
    perform public.fn_notify(v_brand.proposed_by, 'brand.rejected', jsonb_build_object(
      'brand_id', v_brand.id, 'name_ar', v_brand.name_ar, 'name_en', v_brand.name_en,
      'replacement_ar', v_rep.name_ar, 'replacement_en', v_rep.name_en,
      'note', v_note, 'product_id', v_first));
  end if;

  return jsonb_build_object('ok', true, 'products', v_count);
end $$;

-- fn_admin_return_received: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_return_received(p_request_id uuid, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_req public.refund_requests%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('refunds.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_req from public.refund_requests where id = p_request_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_req.status not in ('approved', 'refunded') then return jsonb_build_object('ok', false, 'reason', 'not_approved'); end if;
  if v_req.logistics_status = 'received' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  perform public.fn_audit('refund.received', 'refund_requests', p_request_id::text,
    jsonb_build_object('logistics', v_req.logistics_status), jsonb_build_object('logistics', 'received'));
  return public.fn_refund_receive(p_request_id, p_note);
end $$;

-- fn_admin_review_document: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_review_document(p_doc uuid, p_decision text, p_reason text DEFAULT NULL::text, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_doc public.vendor_documents%rowtype; v_owner uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.verify') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_decision not in ('verified', 'rejected', 'pending') then return jsonb_build_object('ok', false, 'reason', 'bad_decision'); end if;
  if p_decision = 'rejected' and coalesce(p_reason, '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  update public.vendor_documents set
    status = p_decision,
    reject_reason = case when p_decision = 'rejected' then p_reason end,
    review_note = case when p_decision = 'rejected' then nullif(trim(coalesce(p_note, '')), '') end,
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_doc returning * into v_doc;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  select owner_id into v_owner from public.vendors where id = v_doc.vendor_id;
  if p_decision = 'rejected' then
    perform public.fn_notify(v_owner, 'verification.document_rejected', jsonb_build_object(
      'ar', jsonb_build_object('title', 'مستند يحتاج إلى استبدال', 'body', 'رفضت الإدارة أحد مستندات التوثيق — افتح صفحة التوثيق لمعرفة السبب'),
      'en', jsonb_build_object('title', 'A document needs replacing', 'body', 'An admin rejected one of your verification documents — open Verification to see why'),
      'link', '/vendor/verification'));
  end if;
  perform public.fn_audit('vendor.document.' || p_decision, 'vendor_documents', p_doc::text, null,
    jsonb_build_object('reason', p_reason, 'note', p_note));
  return jsonb_build_object('ok', true);
end
$$;

-- fn_admin_review_product: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_review_product(p_product_id uuid, p_decision text, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_product public.products%rowtype;
  v_vendor  public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not (public.has_permission('products.review') or public.has_permission('products.review')) then
    raise exception 'not allowed: reviewer permission required' using errcode = '42501';
  end if;
  if p_decision not in ('approve', 'reject') then
    raise exception 'invalid decision';
  end if;
  select * into v_product from public.products where id = p_product_id;
  if v_product.id is null then
    raise exception 'product not found';
  end if;
  if v_product.status <> 'pending' then
    raise exception 'product is not awaiting review (status %)', v_product.status;
  end if;
  if p_decision = 'reject' and coalesce(trim(p_reason), '') = '' then
    raise exception 'a rejection reason is mandatory';
  end if;

  select * into v_vendor from public.vendors where id = v_product.vendor_id;

  update public.products set
    status = case when p_decision = 'approve' then 'approved' else 'rejected' end,
    rejection_reason = case when p_decision = 'reject' then trim(p_reason) else null end,
    published_at = case when p_decision = 'approve' then now() else null end
  where id = v_product.id
  returning * into v_product;

  perform public.fn_notify(v_vendor.owner_id, 'product.' || p_decision || 'd', jsonb_build_object(
    'product_id', v_product.id,
    'name_ar', v_product.name_ar,
    'name_en', v_product.name_en,
    'reason', case when p_decision = 'reject' then trim(p_reason) else null end
  ));

  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), 'product.review', 'products', v_product.id::text,
          jsonb_build_object('status', 'pending'),
          jsonb_build_object('status', v_product.status, 'reason', v_product.rejection_reason));

  return jsonb_build_object('status', v_product.status);
end $$;

-- fn_admin_review_template: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_review_template(p_template uuid, p_action text, p_fields text[] DEFAULT NULL::text[], p_axes text[] DEFAULT NULL::text[], p_note text DEFAULT ''::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_row public.staging_templates;
  v_new_status text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_catalog('attributes') then
    raise exception 'forbidden_admin_only' using errcode = '42501';
  end if;
  if p_action not in ('approve','adjust','reject') then
    raise exception 'bad_action';
  end if;
  select * into v_row from public.staging_templates where id = p_template for update;
  if not found then raise exception 'template_not_found'; end if;
  if v_row.review_status = 'rejected' and p_action <> 'adjust' then
    raise exception 'template_already_rejected';
  end if;

  v_new_status := case p_action when 'approve' then 'approved'
                                when 'reject'  then 'rejected'
                                else 'adjusted' end;

  update public.staging_templates set
    review_status = v_new_status,
    fields = case when p_action = 'adjust' and p_fields is not null then p_fields else v_row.fields end,
    variant_axes = case when p_action = 'adjust' and p_axes is not null then p_axes else v_row.variant_axes end,
    review_note = p_note,
    reviewed_by = auth.uid(),
    reviewed_at = now()
  where id = p_template;

  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), 'admin.template.review', 'staging_templates', p_template::text,
          to_jsonb(v_row),
          jsonb_build_object('review_status', v_new_status, 'note', p_note));
  return jsonb_build_object('ok', true, 'id', p_template, 'status', v_new_status);
end $$;

-- fn_admin_review_vendor: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_review_vendor(p_vendor_id uuid, p_decision text, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_vendor public.vendors%rowtype;
  v_grace  interval;
  v_cfg    jsonb := public.fn_vendor_config();
begin
  perform public.fn_assert_active_actor();
  if not (public.has_permission('vendors.review') or public.has_permission('vendors.review')) then
    raise exception 'not allowed: reviewer permission required' using errcode = '42501';
  end if;
  if p_decision not in ('approve', 'reject') then
    raise exception 'invalid decision';
  end if;
  select * into v_vendor from public.vendors where id = p_vendor_id;
  if v_vendor.id is null then
    raise exception 'vendor not found';
  end if;
  if v_vendor.status <> 'pending' then
    raise exception 'vendor is not awaiting review (status %)', v_vendor.status;
  end if;
  if p_decision = 'reject' and coalesce(trim(p_reason), '') = '' then
    raise exception 'a rejection reason is mandatory';
  end if;
  -- no store goes live without a signed seller agreement on record
  if p_decision = 'approve' and not exists (
       select 1 from public.legal_acceptances la
        where la.vendor_id = p_vendor_id and la.kind = 'seller_agreement') then
    raise exception 'seller_agreement_not_accepted';
  end if;

  update public.vendors set
    status = case when p_decision = 'approve' then 'active' else 'rejected' end,
    rejection_reason = case when p_decision = 'reject' then trim(p_reason) else null end,
    reviewed_by = auth.uid(),
    reviewed_at = now(),
    -- activation starts the grace clock if still unverified
    grace_until = case
      when p_decision = 'approve' and verification_status = 'unverified' and grace_until is null then
        now() + make_interval(
          days  => case when v_cfg ->> 'grace_unit' = 'days' then greatest((v_cfg ->> 'grace_value')::int, 1) else 0 end,
          hours => case when v_cfg ->> 'grace_unit' = 'hours' then greatest((v_cfg ->> 'grace_value')::int, 1) else 0 end,
          months => case when v_cfg ->> 'grace_unit' = 'months' then greatest((v_cfg ->> 'grace_value')::int, 1) else 0 end
        )
      else grace_until end
  where id = p_vendor_id
  returning * into v_vendor;

  perform public.fn_notify(v_vendor.owner_id, 'vendor.' || p_decision || 'd', jsonb_build_object(
    'vendor_id', v_vendor.id,
    'store_name_ar', v_vendor.store_name_ar,
    'reason', case when p_decision = 'reject' then trim(p_reason) else null end
  ));

  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), 'vendor.review', 'vendors', v_vendor.id::text,
          jsonb_build_object('status', 'pending'),
          jsonb_build_object('status', v_vendor.status, 'reason', v_vendor.rejection_reason));

  return jsonb_build_object('status', v_vendor.status, 'grace_until', v_vendor.grace_until);
end $$;

-- fn_admin_save_achievement: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_save_achievement(p_kind text, p jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_id uuid := nullif(p->>'id', '')::uuid;
  g jsonb; r jsonb; i integer := 0;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('badges.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if coalesce(trim(p->>'name_ar'), '') = '' or coalesce(trim(p->>'name_en'), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'name_required');
  end if;
  if p_kind = 'badge' and jsonb_array_length(coalesce(p->'goals', '[]'::jsonb)) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'goal_required');
  end if;

  if p_kind = 'level' then
    if v_id is null then
      insert into public.vendor_levels (name_ar, name_en, description_ar, description_en, icon, color, sort, is_active, rewards)
      values (trim(p->>'name_ar'), trim(p->>'name_en'), coalesce(p->>'description_ar', ''), coalesce(p->>'description_en', ''),
              coalesce(nullif(p->>'icon', ''), 'award'), coalesce(nullif(p->>'color', ''), '#C8102E'),
              coalesce((p->>'sort')::integer, 0), coalesce((p->>'is_active')::boolean, true),
              jsonb_strip_nulls(jsonb_build_object(
                'commission_percent', (p->>'base_commission_percent')::numeric,
                'hold_days', (p->>'hold_days')::integer)))
      returning id into v_id;
    else
      update public.vendor_levels set
        name_ar = trim(p->>'name_ar'), name_en = trim(p->>'name_en'),
        description_ar = coalesce(p->>'description_ar', ''), description_en = coalesce(p->>'description_en', ''),
        icon = coalesce(nullif(p->>'icon', ''), 'award'), color = coalesce(nullif(p->>'color', ''), '#C8102E'),
        sort = coalesce((p->>'sort')::integer, sort), is_active = coalesce((p->>'is_active')::boolean, true),
        rewards = jsonb_strip_nulls(rewards || jsonb_build_object(
          'commission_percent', (p->>'base_commission_percent')::numeric,
          'hold_days', (p->>'hold_days')::integer))
      where id = v_id;
      if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    end if;
    delete from public.achievement_goals where level_id = v_id;
    delete from public.level_rewards where level_id = v_id;
  else
    if v_id is null then
      insert into public.badges (name_ar, name_en, description_ar, description_en, icon, color, sort, is_active)
      values (trim(p->>'name_ar'), trim(p->>'name_en'), coalesce(p->>'description_ar', ''), coalesce(p->>'description_en', ''),
              coalesce(nullif(p->>'icon', ''), 'award'), coalesce(nullif(p->>'color', ''), '#C8102E'),
              coalesce((p->>'sort')::integer, 0), coalesce((p->>'is_active')::boolean, true))
      returning id into v_id;
    else
      update public.badges set
        name_ar = trim(p->>'name_ar'), name_en = trim(p->>'name_en'),
        description_ar = coalesce(p->>'description_ar', ''), description_en = coalesce(p->>'description_en', ''),
        icon = coalesce(nullif(p->>'icon', ''), 'award'), color = coalesce(nullif(p->>'color', ''), '#C8102E'),
        sort = coalesce((p->>'sort')::integer, sort), is_active = coalesce((p->>'is_active')::boolean, true)
      where id = v_id;
      if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    end if;
    delete from public.achievement_goals where badge_id = v_id;
  end if;

  for g in select * from jsonb_array_elements(coalesce(p->'goals', '[]'::jsonb)) loop
    i := i + 1;
    insert into public.achievement_goals (level_id, badge_id, goal_type, target, min_rating, duration_unit, sort)
    values (case when p_kind = 'level' then v_id end, case when p_kind = 'badge' then v_id end,
            g->>'goal_type', (g->>'target')::integer,
            case when g->>'goal_type' = 'ratings' then nullif(g->>'min_rating', '')::numeric end,
            case when g->>'goal_type' = 'membership' then coalesce(nullif(g->>'duration_unit', ''), 'days') end,
            i);
  end loop;

  if p_kind = 'level' then
    i := 0;
    for r in select * from jsonb_array_elements(coalesce(p->'rewards', '[]'::jsonb)) loop
      i := i + 1;
      insert into public.level_rewards (level_id, reward_type, ad_package_id, featured_count, commission_reduction, sort)
      values (v_id, r->>'reward_type',
              case when r->>'reward_type' = 'ad_package' then nullif(r->>'ad_package_id', '')::uuid end,
              case when r->>'reward_type' = 'featured_products' then (r->>'featured_count')::integer end,
              case when r->>'reward_type' = 'commission_reduction' then (r->>'commission_reduction')::numeric end,
              i);
    end loop;
  end if;

  perform public.fn_audit(p_kind || '.saved', case when p_kind = 'level' then 'vendor_levels' else 'badges' end,
                          v_id::text, null, p);
  return jsonb_build_object('ok', true, 'id', v_id);
exception
  when check_violation or invalid_text_representation or not_null_violation then
    return jsonb_build_object('ok', false, 'reason', 'invalid_goal_or_reward');
end
$$;

-- fn_admin_service_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_service_order(p_order uuid, p_action text, p_payload jsonb DEFAULT '{}'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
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
    if v_order.payment_status = 'paid' and v_order.amount_piastres > 0 then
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
end $_$;

-- fn_admin_set_commission: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_commission(p_category uuid, p_percent numeric) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_before numeric(5,2); v_cat public.categories;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then
    raise exception 'forbidden_admin_only' using errcode = '42501';
  end if;
  if p_percent is null or p_percent < 0 or p_percent > 100 then
    raise exception 'percent_out_of_range';
  end if;
  select * into v_cat from public.categories where id = p_category;
  if not found then raise exception 'category_not_found'; end if;
  if v_cat.depth = 1 then raise exception 'root_category'; end if;
  select percent into v_before from public.category_commissions where category_id = p_category;

  insert into public.category_commissions (category_id, percent, updated_by, updated_at)
  values (p_category, p_percent, auth.uid(), now())
  on conflict (category_id) do update
    set percent = excluded.percent, updated_by = excluded.updated_by, updated_at = now();

  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), 'admin.commission.set', 'category_commissions', p_category::text,
          jsonb_build_object('percent', v_before),
          jsonb_build_object('percent', p_percent));
  return jsonb_build_object('ok', true, 'category', p_category, 'percent', p_percent);
end $$;

-- fn_admin_set_commission: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_commission(p_vendor_id uuid, p_mode text, p_fixed_percent numeric DEFAULT NULL::numeric, p_overrides jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v public.vendors%rowtype; item jsonb; category uuid; percent numeric;
  v_before jsonb; v_mode text;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v from public.vendors where id = p_vendor_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  -- A row/bulk patch passes SQL NULL mode and preserves the mode under this lock.
  v_mode := coalesce(p_mode, v.commission_mode);
  if p_mode = 'fixed' or v_mode not in ('inherit', 'category') then
    return jsonb_build_object('ok', false, 'reason', 'bad_mode');
  end if;
  -- Validate the entire patch before writing anything. Empty rate means inherit.
  if p_overrides is not null then
    if jsonb_typeof(p_overrides) <> 'array' then return jsonb_build_object('ok', false, 'reason', 'bad_category'); end if;
    for item in select value from jsonb_array_elements(p_overrides) loop
      begin
        category := (item->>'category_id')::uuid;
        percent := (item->>'percent')::numeric;
      exception when invalid_text_representation or numeric_value_out_of_range then
        return jsonb_build_object('ok', false, 'reason', 'bad_percent');
      end;
      if not (item ? 'percent') or (percent is not null and (percent < 0 or percent > 100 or percent <> round(percent, 2))) then
        return jsonb_build_object('ok', false, 'reason', 'bad_percent');
      end if;
      if not exists (
        select 1 from public.categories c where c.id = category and c.depth in (2, 3) and c.deleted_at is null
          and exists (select 1 from unnest(v.category_ids) root_id where public.fn_category_within(c.id, root_id))
      ) then return jsonb_build_object('ok', false, 'reason', 'bad_category'); end if;
    end loop;
  end if;
  v_before := jsonb_build_object('mode', v.commission_mode, 'fixed', v.commission_fixed_percent,
    'overrides', (select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) from public.vendor_commission_overrides o where vendor_id = v.id));
  if p_mode is not null then
    update public.vendors set commission_mode = v_mode,
      commission_fixed_percent = null, updated_at = now() where id = v.id;
  end if;
  -- Explicit overrides are a PATCH: never delete unrelated rows, including
  -- overrides outside today's chosen roots. NULL (mode save) touches none.
  if p_overrides is not null then
    for item in select value from jsonb_array_elements(p_overrides) loop
      category := (item->>'category_id')::uuid;
      percent := (item->>'percent')::numeric;
      if percent is null then
        delete from public.vendor_commission_overrides where vendor_id = v.id and category_id = category;
      else
        insert into public.vendor_commission_overrides(vendor_id, category_id, percent)
        values (v.id, category, percent)
        on conflict (vendor_id, category_id) do update set percent = excluded.percent;
      end if;
    end loop;
  end if;
  perform public.fn_audit('vendor.commission.set', 'vendors', v.id::text, v_before,
    jsonb_build_object('mode', v_mode, 'fixed', null, 'overrides_patch', p_overrides));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_set_email_template_active: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_email_template_active(p_key text, p_active boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if not public.can_edit_email_templates() then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
  if p_key like 'auth:%' then return jsonb_build_object('ok',false,'reason','security_required'); end if;
  update public.email_templates set is_active=p_active,revision=revision+1,updated_at=now(),updated_by=auth.uid() where key=p_key;
  if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
  perform public.fn_audit('email_template.active','email_templates',p_key,null,jsonb_build_object('is_active',p_active));
  return jsonb_build_object('ok',true);
end $$;

-- fn_admin_set_home_picks: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_home_picks(p_product uuid, p_sections text[], p_starts timestamp with time zone DEFAULT NULL::timestamp with time zone, p_ends timestamp with time zone DEFAULT NULL::timestamp with time zone) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_before jsonb; v_secs text[] := coalesce(p_sections, '{}');
begin
  perform public.fn_assert_active_actor();
  if not (public.is_admin() or public.has_permission('products.review')) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if not exists (select 1 from public.products where id = p_product) then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if exists (select 1 from unnest(v_secs) s where s not in ('featured', 'best', 'discounts', 'best_selling', 'top_rated', 'recent')) then
    return jsonb_build_object('ok', false, 'reason', 'bad_section');
  end if;
  if p_starts is not null and p_ends is not null and p_ends <= p_starts then return jsonb_build_object('ok', false, 'reason', 'bad_period'); end if;
  select coalesce(jsonb_agg(jsonb_build_object('section', section, 'starts_at', starts_at, 'ends_at', ends_at)), '[]'::jsonb)
    into v_before from public.product_home_picks where product_id = p_product;
  delete from public.product_home_picks where product_id = p_product;
  insert into public.product_home_picks (product_id, section, starts_at, ends_at)
    select p_product, s, p_starts, p_ends from (select distinct unnest(v_secs) s) x;
  perform public.fn_audit('product.home_picks', 'products', p_product::text, v_before,
    jsonb_build_object('sections', to_jsonb(v_secs), 'starts_at', p_starts, 'ends_at', p_ends));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_set_messaging_secret: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_messaging_secret(p_name text, p_value text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_id uuid; v_val text := btrim(coalesce(p_value, '')); v_full text;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_name not in ('rasvio_api_key', 'rasvio_webhook_secret') then return jsonb_build_object('ok', false, 'reason', 'bad_name'); end if;
  v_full := 'messaging.' || p_name;
  select id into v_id from vault.secrets where name = v_full;
  if v_val = '' then
    if v_id is not null then delete from vault.secrets where id = v_id; end if;
    return jsonb_build_object('ok', true, 'cleared', true);
  end if;
  if char_length(v_val) < 12 or char_length(v_val) > 512 or v_val ~ '\s' then
    return jsonb_build_object('ok', false, 'reason', 'invalid');
  end if;
  if v_id is null then
    perform vault.create_secret(v_val, v_full, right(v_val, 4));
  else
    perform vault.update_secret(v_id, v_val, v_full, right(v_val, 4));
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_set_order_status: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_order_status(p_order_id uuid, p_status text, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_old text; v_user uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('orders.edit') then
    raise exception 'forbidden_admin_only' using errcode = '42501';
  end if;
  select status, user_id into v_old, v_user from public.orders where id = p_order_id;
  if not found then raise exception 'order_not_found'; end if;
  if v_old <> p_status then
    update public.orders set status = p_status, updated_at = now() where id = p_order_id;
    insert into public.order_status_history (order_id, status, actor, note)
    values (p_order_id, p_status, auth.uid(), p_reason);
  end if;
end $$;

-- fn_admin_set_role: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_role(p_user_id uuid, p_new_role text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_old text; v_old_staff text; v_base text; v_staff text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('users.edit') then
    raise exception 'not allowed: caller cannot change roles' using errcode = '42501';
  end if;
  if p_user_id = auth.uid() then
    raise exception 'not allowed: nobody changes their own role' using errcode = '42501';
  end if;
  select base, staff_role into v_base, v_staff from public.fn_resolve_role(p_new_role);
  if v_base is null then
    raise exception 'invalid role %', p_new_role;
  end if;
  select role, staff_role into v_old, v_old_staff from public.profiles where id = p_user_id;
  if not found then raise exception 'target profile not found'; end if;
  if v_old = 'admin' then
    raise exception 'not allowed: an admin role cannot be changed by another admin' using errcode = '42501';
  end if;
  if (v_old in ('admin', 'staff') or v_base in ('admin', 'staff')) and not public.is_admin() then
    raise exception 'not allowed: only an admin can change admin or staff roles' using errcode = '42501';
  end if;
  update public.profiles set role = v_base, staff_role = v_staff, updated_at = now() where id = p_user_id;
  if v_base <> 'staff' then delete from public.user_permissions where user_id = p_user_id; end if;
  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), 'role.change', 'profiles', p_user_id::text,
          jsonb_build_object('role', v_old, 'staff_role', v_old_staff), jsonb_build_object('role', v_base, 'staff_role', v_staff));
end $$;

-- fn_admin_set_role_permissions: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_role_permissions(p_slug text, p_permissions jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_before jsonb; v_perms jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then -- ranks: admins only
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_slug in ('admin', 'vendor', 'customer') then return jsonb_build_object('ok', false, 'reason', 'system_role'); end if;
  select to_jsonb(r) into v_before from public.roles r where slug = p_slug;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  v_perms := coalesce((select jsonb_agg(distinct k) from jsonb_array_elements_text(coalesce(p_permissions, '[]'::jsonb)) k
                        where k ~ '^[a-z_]+\.[a-z_]+$' and (public.is_admin() or k <> 'staff.manage')), '[]'::jsonb);
  update public.roles set permissions = v_perms where slug = p_slug;
  perform public.fn_audit('role.permissions', 'roles', p_slug, v_before->'permissions', v_perms);
  return jsonb_build_object('ok', true);
end $_$;

-- fn_admin_set_setting: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_setting(p_key text, p_value jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_before jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_key !~ '^[a-z0-9_.]{2,60}$' then return jsonb_build_object('ok', false, 'reason', 'bad_key'); end if;
  select value into v_before from public.settings where key = p_key;
  insert into public.settings (key, value) values (p_key, p_value)
  on conflict (key) do update set value = excluded.value;
  perform public.fn_audit('settings.saved', 'settings', p_key,
    v_before, p_value);
  return jsonb_build_object('ok', true);
end $_$;

-- fn_admin_set_staff_role: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_staff_role(p_user uuid, p_role text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if p_user = auth.uid() or not public.is_admin() then -- ranks: admins only
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if coalesce(p_role, 'staff') <> 'staff' and not exists (select 1 from public.roles where slug = p_role and not is_system) then
    return jsonb_build_object('ok', false, 'reason', 'unknown_role');
  end if;
  update public.profiles set staff_role = nullif(p_role, 'staff') where id = p_user and role = 'staff';
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_staff'); end if;
  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (auth.uid(), 'staff.role', 'profiles', p_user::text, jsonb_build_object('staff_role', p_role));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_set_user_permissions: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_user_permissions(p_user uuid, p_grants text[], p_revokes text[]) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare v_role text; v_before jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if; -- ranks: admins only
  if p_user = auth.uid() then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  select role into v_role from public.profiles where id = p_user;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_role <> 'staff' then return jsonb_build_object('ok', false, 'reason', 'not_staff'); end if;
  -- nobody widens their own access; only an admin edits staff they are not
  if p_user = auth.uid() and not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  if exists (select 1 from unnest(coalesce(p_grants, '{}') || coalesce(p_revokes, '{}')) k where k !~ '^[a-z_]+\.[a-z_]+$') then
    return jsonb_build_object('ok', false, 'reason', 'bad_key');
  end if;
  select coalesce(jsonb_object_agg(permission, granted), '{}'::jsonb) into v_before from public.user_permissions where user_id = p_user;
  delete from public.user_permissions where user_id = p_user;
  insert into public.user_permissions (user_id, permission, granted)
    select p_user, k, true from unnest(coalesce(p_grants, '{}')) k
    union select p_user, k, false from unnest(coalesce(p_revokes, '{}')) k
          where k <> all (coalesce(p_grants, '{}'))
  on conflict do nothing;
  perform public.fn_audit('staff.permissions', 'profiles', p_user::text, v_before,
    (select coalesce(jsonb_object_agg(permission, granted), '{}'::jsonb) from public.user_permissions where user_id = p_user));
  return jsonb_build_object('ok', true);
end $_$;

-- fn_admin_set_user_status: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_user_status(p_user uuid, p_status text, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_role text; v_before text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('users.block') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_status not in ('active', 'blocked') then return jsonb_build_object('ok', false, 'reason', 'bad_status'); end if;
  if p_user = auth.uid() then return jsonb_build_object('ok', false, 'reason', 'self'); end if;
  select role, status into v_role, v_before from public.profiles where id = p_user;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_role = 'admin' then return jsonb_build_object('ok', false, 'reason', 'higher_rank'); end if; -- admin accounts are out of reach
  if v_role in ('admin', 'staff') and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_status = 'blocked' and v_role = 'admin'
     and (select count(*) from public.profiles where role = 'admin' and status = 'active' and id <> p_user) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'last_admin');
  end if;
  update public.profiles set status = p_status, updated_at = now() where id = p_user;
  update auth.users set banned_until = case when p_status = 'blocked' then 'infinity'::timestamptz else null end where id = p_user;
  if p_status = 'blocked' then delete from auth.sessions where user_id = p_user; end if;
  perform public.fn_audit('user.' || case when p_status = 'blocked' then 'banned' else 'unbanned' end, 'profiles', p_user::text,
    jsonb_build_object('status', v_before), jsonb_build_object('status', p_status, 'reason', nullif(trim(coalesce(p_reason, '')), '')));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_set_vendor_hidden: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_vendor_hidden(p_vendor uuid, p_hidden boolean, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_owner uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.vendors
     set hidden_from_listings = p_hidden,
         hidden_reason = case when p_hidden then nullif(trim(coalesce(p_reason, '')), '') end,
         updated_at = now()
   where id = p_vendor
  returning owner_id into v_owner;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  perform public.fn_notify(v_owner, 'store_visibility', jsonb_build_object(
    'ar', jsonb_build_object('title', case when p_hidden then 'تم إخفاء منتجاتك' else 'منتجاتك ظاهرة مجددًا' end,
                             'body', case when p_hidden then 'أخفت الإدارة منتجات متجرك من المتجر العام' else 'أعادت الإدارة إظهار منتجات متجرك' end),
    'en', jsonb_build_object('title', case when p_hidden then 'Your products were hidden' else 'Your products are visible again' end,
                             'body', case when p_hidden then 'An admin hid your store''s products from the storefront' else 'An admin made your store''s products visible again' end),
    'link', '/vendor'));
  perform public.fn_audit(case when p_hidden then 'vendor.products_hidden' else 'vendor.products_shown' end, 'vendors', p_vendor::text,
    null, jsonb_build_object('hidden', p_hidden, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end
$$;

-- fn_admin_set_verification: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_set_verification(p_vendor uuid, p_status text, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.verify') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_status not in ('submitted', 'needs_changes', 'verified') then return jsonb_build_object('ok', false, 'reason', 'bad_status'); end if;
  if p_status = 'needs_changes' and coalesce(trim(p_note), '') = '' then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
  update public.vendors set
    verification_status = p_status,
    verification_note = nullif(trim(coalesce(p_note, '')), ''),
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_vendor returning * into v;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_status = 'verified' then
    -- verification clears grace: products return to sale
    update public.variants set is_active = true
    where product_id in (select id from public.products where vendor_id = v.id) and deleted_at is null;
  end if;
  perform public.fn_notify(v.owner_id, 'verification.' || p_status, jsonb_build_object(
    'ar', jsonb_build_object('title', case p_status when 'verified' then 'تم توثيق متجرك' when 'needs_changes' then 'مطلوب تعديلات للتوثيق' else 'توثيقك قيد المراجعة' end,
                             'body', coalesce(nullif(trim(coalesce(p_note, '')), ''), 'افتح صفحة التوثيق للتفاصيل')),
    'en', jsonb_build_object('title', case p_status when 'verified' then 'Your store is verified' when 'needs_changes' then 'Changes needed for verification' else 'Your verification is under review' end,
                             'body', coalesce(nullif(trim(coalesce(p_note, '')), ''), 'Open Verification for details')),
    'link', '/vendor/verification'));
  return jsonb_build_object('ok', true);
end
$$;

-- fn_admin_stop_ad_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_stop_ad_order(p_order_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if not (public.is_admin() or public.has_permission('ads.manage')) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.ad_campaigns set status = 'cancelled' where order_id = p_order_id and status = 'active';
  update public.banners set is_active = false where id in (select banner_id from public.ad_campaigns where order_id = p_order_id and banner_id is not null);
  update public.ad_orders set ends_at = least(coalesce(ends_at, now()), now()) where id = p_order_id;
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_suspend_vendor: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_suspend_vendor(p_vendor uuid, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if coalesce(trim(p_reason), '') = '' then return jsonb_build_object('ok', false, 'reason', 'reason_required'); end if;
  update public.vendors set
    suspension_reason = trim(p_reason), suspended_at = now(),
    status = 'suspended', verification_status = 'rejected', verification_note = trim(p_reason),
    hidden_from_listings = true, hidden_reason = trim(p_reason),
    reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_vendor returning * into v;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  perform public.fn_notify(v.owner_id, 'vendor.suspended', jsonb_build_object(
    'ar', jsonb_build_object('title', 'تم رفض الطلب وإيقاف المتجر', 'body', trim(p_reason)),
    'en', jsonb_build_object('title', 'Application rejected — store suspended', 'body', trim(p_reason)),
    'link', '/vendor'));
  perform public.fn_audit('vendor.suspended', 'vendors', p_vendor::text, null, jsonb_build_object('reason', p_reason));
  return jsonb_build_object('ok', true);
end
$$;

-- fn_admin_update_role: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_update_role(p_slug text, p_name_ar text, p_name_en text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('staff.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.roles set name_ar = trim(p_name_ar), name_en = trim(p_name_en)
   where slug = p_slug and not is_system and slug not in ('admin', 'staff', 'vendor', 'customer');
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_verify_vendor: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_verify_vendor(p_vendor_id uuid, p_decision text, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_vendor public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not (public.has_permission('vendors.verify') or public.has_permission('vendors.verify')) then
    raise exception 'not allowed: verifier permission required' using errcode = '42501';
  end if;
  if p_decision not in ('approve', 'reject') then
    raise exception 'invalid decision';
  end if;
  select * into v_vendor from public.vendors where id = p_vendor_id;
  if v_vendor.id is null then
    raise exception 'vendor not found';
  end if;

  update public.vendors set
    verification_status = case when p_decision = 'approve' then 'verified' else 'rejected' end,
    verification_note = case when p_decision = 'reject' then trim(coalesce(p_note, '')) else null end,
    reviewed_by = auth.uid(),
    reviewed_at = now()
  where id = p_vendor_id
  returning * into v_vendor;

  if p_decision = 'approve' then
    -- verification clears grace: products return to sale
    update public.variants set is_active = true
    where product_id in (select id from public.products where vendor_id = v_vendor.id)
      and deleted_at is null;
  end if;

  perform public.fn_notify(v_vendor.owner_id, 'verification.' || p_decision || 'd', jsonb_build_object(
    'vendor_id', v_vendor.id,
    'note', case when p_decision = 'reject' then trim(coalesce(p_note, '')) else null end
  ));

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (auth.uid(), 'vendor.verify', 'vendors', v_vendor.id::text,
          jsonb_build_object('verification_status', v_vendor.verification_status));

  return jsonb_build_object('verification_status', v_vendor.verification_status);
end $$;

-- fn_admin_waive_penalty: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_waive_penalty(p_penalty_id uuid, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_pen public.vendor_penalties%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('penalties.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select * into v_pen from public.vendor_penalties where id = p_penalty_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_pen.status = 'waived' then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;

  update public.vendor_penalties
     set status = 'waived', waived_by = auth.uid(), waived_at = now()
   where id = p_penalty_id;

  -- reversal credit: amount returned to available; keyed to the penalty id
  perform public.fn_post_transaction(v_pen.vendor_id, 'withdrawal_refund', v_pen.amount_piastres,
    v_pen.reference, 'Penalty waived: ' || p_reason);

  perform public.fn_audit('penalty.waived', 'vendor_penalties', p_penalty_id::text,
    jsonb_build_object('status', 'applied'), jsonb_build_object('status', 'waived', 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_wallet_adjust: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_wallet_adjust(p_user uuid, p_amount bigint, p_reason text, p_op uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_balance bigint; v_type text; v_res jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('refunds.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_user is null or p_amount is null or p_amount = 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_amount');
  end if;
  if coalesce(trim(p_reason), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  v_type := case when p_amount > 0 then 'admin_credit' else 'admin_debit' end;
  -- a retried form (same operation id) changes nothing
  if p_op is not null and exists (select 1 from public.customer_wallet_transactions t
       where t.user_id = p_user and t.type = v_type and t.bucket = 'refund'
         and t.reference = v_type || ':' || p_op::text) then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  perform public.fn_wallet_expire_gifts_for(p_user);
  insert into public.customer_wallets (user_id) values (p_user)
    on conflict (user_id) do nothing;
  select refund_piastres into v_balance from public.customer_wallets
   where user_id = p_user for update;
  if p_amount < 0 and v_balance + p_amount < 0 then
    return jsonb_build_object('ok', false, 'reason', 'insufficient_balance',
      'available_piastres', v_balance);
  end if;
  v_res := public.fn_wallet_post(p_user, 'refund', v_type, p_amount,
    v_type || ':' || coalesce(p_op, gen_random_uuid())::text, p_reason, null, null, null, '{}'::jsonb);
  if coalesce((v_res->>'ok')::boolean, false) and not (v_res ? 'duplicate') then
    perform public.fn_audit('customer_wallet.adjusted', 'customer_wallets', p_user::text,
      jsonb_build_object('refund_piastres', v_balance),
      jsonb_build_object('refund_piastres', v_balance + p_amount, 'reason', p_reason));
    perform public.fn_notify(p_user,
      case when p_amount > 0 then 'wallet_credited' else 'wallet_debited_admin' end,
      jsonb_build_object(
        'ar', jsonb_build_object('title', 'تحديث رصيد محفظتك',
          'body', case when p_amount > 0 then 'أضافت الإدارة ' else 'خصمت الإدارة ' end
                  || round(abs(p_amount) / 100.0, 2) || ' ج.م — ' || p_reason),
        'en', jsonb_build_object('title', 'Your wallet balance was updated',
          'body', case when p_amount > 0 then 'The team added ' else 'The team deducted ' end
                  || 'EGP ' || round(abs(p_amount) / 100.0, 2) || ' — ' || p_reason),
        'link', '/account/wallet'));
  end if;
  return v_res;
end $$;

-- fn_admin_wallet_gift: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_wallet_gift(p_user uuid, p_amount bigint, p_expires_at timestamp with time zone, p_reason text, p_op uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_gift uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('refunds.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_user is null or p_amount is null or p_amount <= 0 then
    return jsonb_build_object('ok', false, 'reason', 'bad_amount');
  end if;
  -- a retried form (same operation id) returns the gift it already made
  if p_op is not null then
    select id into v_gift from public.customer_wallet_gifts where op_id = p_op;
    if found then
      return jsonb_build_object('ok', true, 'duplicate', true, 'gift_id', v_gift);
    end if;
  end if;
  if p_expires_at is null or p_expires_at <= now() then
    return jsonb_build_object('ok', false, 'reason', 'bad_expiry');
  end if;
  if coalesce(trim(p_reason), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  insert into public.customer_wallet_gifts (user_id, amount_piastres, remaining_piastres,
      expires_at, reason, status, created_by, op_id)
  values (p_user, p_amount, p_amount, p_expires_at, left(trim(p_reason), 500), 'active', auth.uid(), p_op)
  on conflict (op_id) do nothing
  returning id into v_gift;
  if v_gift is null then
    select id into v_gift from public.customer_wallet_gifts where op_id = p_op;
    return jsonb_build_object('ok', true, 'duplicate', true, 'gift_id', v_gift);
  end if;
  perform public.fn_wallet_post(p_user, 'gift', 'gift_credit', p_amount,
    'gift:' || v_gift::text, p_reason, null, null, v_gift, '{}'::jsonb);
  perform public.fn_audit('customer_wallet.gift_granted', 'customer_wallet_gifts', v_gift::text,
    null, jsonb_build_object('user_id', p_user, 'amount_piastres', p_amount,
                             'expires_at', p_expires_at, 'reason', p_reason));
  perform public.fn_notify(p_user, 'wallet_gift', jsonb_build_object(
    'ar', jsonb_build_object('title', 'هدية في محفظتك',
      'body', 'أضافت الإدارة هدية ' || round(p_amount / 100.0, 2) || ' ج.م تنتهي في '
              || to_char(p_expires_at at time zone 'Africa/Cairo', 'YYYY-MM-DD')),
    'en', jsonb_build_object('title', 'A gift in your wallet',
      'body', 'The team added a gift of EGP ' || round(p_amount / 100.0, 2)
              || ' that expires on ' || to_char(p_expires_at at time zone 'Africa/Cairo', 'YYYY-MM-DD')),
    'link', '/account/wallet'));
  return jsonb_build_object('ok', true, 'gift_id', v_gift);
end $$;

-- fn_admin_wallet_gift_cancel: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_wallet_gift_cancel(p_gift_id uuid, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare g public.customer_wallet_gifts%rowtype; v_user uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('refunds.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if coalesce(trim(p_reason), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  -- wallet first, then the lot: the same lock order as spending
  select user_id into v_user from public.customer_wallet_gifts where id = p_gift_id;
  if v_user is not null then
    perform 1 from public.customer_wallets where user_id = v_user for update;
  end if;
  select * into g from public.customer_wallet_gifts where id = p_gift_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if g.status <> 'active' then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if g.remaining_piastres > 0 then
    perform public.fn_wallet_post(g.user_id, 'gift', 'gift_expiry', -g.remaining_piastres,
      'gift-expiry:' || g.id::text || ':' || gen_random_uuid()::text, p_reason, null, null, g.id, '{}'::jsonb);
  end if;
  update public.customer_wallet_gifts
    set remaining_piastres = 0, status = 'expired', expires_at = least(expires_at, now())
    where id = g.id;
  perform public.fn_audit('customer_wallet.gift_cancelled', 'customer_wallet_gifts', g.id::text,
    jsonb_build_object('remaining_piastres', g.remaining_piastres),
    jsonb_build_object('reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- fn_admin_withdrawal_decision: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_admin_withdrawal_decision(p_id uuid, p_decision text, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_w withdrawal_requests%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('withdrawals.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_decision not in ('approve','cancel') then
    return jsonb_build_object('ok', false, 'reason', 'bad_decision');
  end if;
  select * into v_w from public.withdrawal_requests where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_decision = 'approve' and exists (select 1 from public.vendors where id = v_w.vendor_id and status = 'suspended') then
    return jsonb_build_object('ok', false, 'reason', 'vendor_suspended');
  end if;
  if v_w.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;

  if p_decision = 'approve' then
    update public.withdrawal_requests
       set status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), paid_at = now()
     where id = p_id;
  else
    update public.withdrawal_requests
       set status = 'cancelled', reviewed_by = auth.uid(), reviewed_at = now(),
           cancel_reason = left(coalesce(nullif(trim(coalesce(p_reason, '')), ''), 'admin_cancelled'), 300)
     where id = p_id;
    if not exists (select 1 from public.wallet_transactions
                   where vendor_id = v_w.vendor_id and type = 'withdrawal_refund'
                     and reference = 'withdrawal:' || p_id::text) then
      insert into public.wallet_transactions (vendor_id, type, amount_piastres, reference, reason, created_by)
      values (v_w.vendor_id, 'withdrawal_refund', v_w.amount_piastres, 'withdrawal:' || p_id::text,
              'Withdrawal cancelled by admin — hold restored', auth.uid());
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- fn_approve_vendor_shipping: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_approve_vendor_shipping(p_group_id uuid, p_decision text, p_shipping_piastres integer DEFAULT 0, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_group order_vendor_groups%rowtype;
  v_number text;
  v_other_pending boolean;
  v_res jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('shipping.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_decision not in ('approve','reject') then
    return jsonb_build_object('ok', false, 'reason', 'bad_decision');
  end if;
  perform 1 from public.orders where id=(select order_id from public.order_vendor_groups where id=p_group_id) for update;
  select * into v_group from public.order_vendor_groups where id = p_group_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_group.vendor_ship_status <> 'pending_admin' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;
  select number into v_number from public.orders where id = v_group.order_id;

  if p_decision = 'approve' then
    if coalesce(p_shipping_piastres, 0) < 0 then
      return jsonb_build_object('ok', false, 'reason', 'bad_amount');
    end if;
    -- shipping revenue credited ONLY on approval (AGENT §7); idempotent by ref
    if p_shipping_piastres > 0 then
      v_res := public.fn_post_transaction(
        p_vendor_id => v_group.vendor_id, p_type => 'shipping_revenue',
        p_amount => p_shipping_piastres, p_reference => v_number || ':shipping',
        p_reason => 'shipping revenue — approved vendor shipping', p_order_id => v_group.order_id,
        p_group_id => p_group_id);
      if not coalesce((v_res->>'ok')::boolean, false) then
        return jsonb_build_object('ok', false, 'reason', 'post_failed');
      end if;
    end if;
    update public.order_vendor_groups
       set vendor_ship_status = 'approved', status = 'preparing'
     where id = p_group_id;
  else
    -- rejection requires a reason and posts NOTHING
    if length(trim(coalesce(p_note, ''))) = 0 then
      return jsonb_build_object('ok', false, 'reason', 'reason_required');
    end if;
    update public.order_vendor_groups
       set vendor_ship_status = 'rejected', status = 'preparing'
     where id = p_group_id;
  end if;

  insert into public.order_status_history (order_id, group_id, status, note, actor)
  values (v_group.order_id, p_group_id,
          'preparing',
          case p_decision when 'approve' then 'vendor_shipping_approved'
                          else 'vendor_shipping_rejected: ' || left(p_note, 400) end,
          auth.uid());

  -- the ORDER leaves on_hold only when no other group is still pending review
  select exists (select 1 from public.order_vendor_groups g
                 where g.order_id = v_group.order_id
                   and g.vendor_ship_status = 'pending_admin')
    into v_other_pending;
  if not v_other_pending then
    update public.orders set status = 'processing', updated_at = now()
     where id = v_group.order_id and status = 'on_hold';
  end if;

  perform public.fn_notify(v.owner_id, 'vendor_shipping_decision', jsonb_build_object(
    'ar', jsonb_build_object('title', 'قرار شحن الطلب',
          'body', case p_decision
             when 'approve' then 'تمت الموافقة على شحنك للطلب ' || v_number || ' — يمكنك الشحن الآن.'
             else 'تم رفض طلب شحنك للطلب ' || v_number || ' — ستقوم المنصة بالشحن. السبب: ' || left(coalesce(p_note, ''), 200)
           end),
    'en', jsonb_build_object('title', 'Shipping decision',
          'body', case p_decision
             when 'approve' then 'Your shipping request for order ' || v_number || ' was approved — you can ship now.'
             else 'Your shipping request for order ' || v_number || ' was rejected — the platform will ship. Reason: ' || left(coalesce(p_note, ''), 200)
           end),
    'link', '/ar/vendor/orders'))
  from public.vendors v where v.id = v_group.vendor_id;
  return jsonb_build_object('ok', true);
end $$;

-- fn_archive_product: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_archive_product(p_product_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user uuid := auth.uid();
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.products p join public.vendors v on v.id = p.vendor_id
    where p.id = p_product_id and v.owner_id = v_user and p.deleted_at is null
  ) then
    raise exception 'not allowed: not your product' using errcode = '42501';
  end if;
  update public.products set deleted_at = now() where id = p_product_id;
  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, 'product.archive', 'products', p_product_id::text, jsonb_build_object('archived', true));
  return jsonb_build_object('archived', true);
end $$;

-- fn_audit: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_audit(p_action text, p_entity text, p_entity_id text, p_before jsonb, p_after jsonb) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.fn_assert_active_actor();
  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (auth.uid(), p_action, p_entity, p_entity_id, p_before, p_after);
$$;

-- fn_ban_vendor: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_ban_vendor(p_vendor_id uuid, p_ban boolean, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_before text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select status into v_before from public.vendors where id = p_vendor_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_ban and (p_reason is null or length(trim(p_reason)) < 3) then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  update public.vendors
     set status = case when p_ban then 'suspended' else 'active' end,
         ban_reason = case when p_ban then trim(p_reason) end,
         updated_at = now()
   where id = p_vendor_id;
  perform public.fn_audit('vendor.banned', 'vendors', p_vendor_id::text,
    jsonb_build_object('status', v_before),
    jsonb_build_object('status', case when p_ban then 'suspended' else 'active' end, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- fn_bootstrap_profile: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_bootstrap_profile() RETURNS public.profiles
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_profile public.profiles%rowtype;
  v_email   text;
begin
  perform public.fn_assert_active_actor();
  select * into v_profile from public.profiles where id = auth.uid();
  if not found then
    select email into v_email from auth.users where id = auth.uid();
    insert into public.profiles (id, email) values (auth.uid(), v_email)
      on conflict (id) do nothing
      returning * into v_profile;
  end if;
  return v_profile;
end $$;

-- fn_cancel_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_cancel_order(p_order_id uuid, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_order orders%rowtype;
  it record;
  v_card_paid integer;
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  if coalesce(trim(p_reason), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_order.status not in ('pending_payment', 'processing', 'on_hold') then
    return jsonb_build_object('ok', false, 'reason', 'not_cancellable');
  end if;
  if exists (select 1 from public.order_vendor_groups g
             where g.order_id = v_order.id
               and g.status not in ('pending', 'preparing')) then
    return jsonb_build_object('ok', false, 'reason', 'already_shipping');
  end if;

  -- restore stock
  for it in select variant_id, qty from public.order_items where order_id = v_order.id loop
    update public.variants set stock = stock + it.qty where id = it.variant_id;
  end loop;

  -- release the coupon redemption (cancelled orders don't consume uses)
  delete from public.coupon_redemptions where order_id = v_order.id;

  update public.orders
    set status = 'cancelled', cancel_reason = left(trim(p_reason), 500),
        cancelled_at = now(), updated_at = now()
    where id = v_order.id;
  update public.order_vendor_groups
    set status = 'cancelled', cancelled_at = now()
    where order_id = v_order.id and status in ('pending', 'preparing');

  insert into public.order_status_history (order_id, status, note, actor)
  values (v_order.id, 'cancelled', left(trim(p_reason), 500), v_uid);

  -- customer wallet: the wallet part goes straight back; a card part that
  -- was already paid opens an approved refund the admin settles (wallet or card)
  if coalesce(v_order.wallet_paid_piastres, 0) > 0 then
    perform public.fn_wallet_restore(v_order.id, 'order_cancelled');
  end if;
  v_card_paid := case when v_order.payment_status = 'paid'
                      then greatest(v_order.total_piastres - coalesce(v_order.wallet_paid_piastres, 0), 0)
                      else 0 end;
  if v_card_paid > 0
     and not exists (select 1 from public.refund_requests rr
                      where rr.order_id = v_order.id and rr.source = 'cancel') then
    insert into public.refund_requests (order_id, user_id, kind, description, evidence,
        status, source, logistics_status, refund_total_piastres,
        decided_at, decision_note, created_by)
    values (v_order.id, v_order.user_id, 'return',
        left('إلغاء الطلب ' || v_order.number || ' — ' || coalesce(trim(p_reason), ''), 2000),
        '[]'::jsonb, 'approved', 'cancel', 'not_required', v_card_paid,
        now(), 'card part of a cancelled order', auth.uid());
  end if;
  perform public.fn_notify(v_order.user_id, 'order_cancelled', jsonb_build_object(
    'ar', jsonb_build_object('title', 'تم إلغاء الطلب', 'body', 'تم إلغاء الطلب ' || v_order.number),
    'en', jsonb_build_object('title', 'Order cancelled', 'body', 'Order ' || v_order.number || ' was cancelled'),
    'link', '/account/orders/' || v_order.number));

  return jsonb_build_object('ok', true);
end $$;

-- fn_cancel_order_admin: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_cancel_order_admin(p_order_id uuid, p_reason text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_old text; r record; v_order public.orders%rowtype; v_card_paid integer;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('orders.approve') then
    raise exception 'forbidden_admin_only' using errcode = '42501';
  end if;
  select * into v_order from public.orders where id = p_order_id for update;
  if not found then raise exception 'order_not_found'; end if;
  v_old := v_order.status;
  if v_old in ('completed','cancelled') then raise exception 'not_cancellable'; end if;
  -- part of it already reached the customer: that part goes through returns
  if exists (select 1 from public.order_vendor_groups g
              where g.order_id = p_order_id and g.status = 'delivered') then
    raise exception 'has_delivered_parts';
  end if;
  if exists (select 1 from public.refund_requests rr
              where rr.order_id = p_order_id and rr.status = 'pending_admin') then
    raise exception 'has_open_returns';
  end if;
  update public.orders set status = 'cancelled', cancel_reason = p_reason,
    cancelled_at = now(), updated_at = now() where id = p_order_id;
  insert into public.order_status_history (order_id, status, actor, note)
  values (p_order_id, 'cancelled', auth.uid(), p_reason);
  for r in
    select oi.variant_id, oi.qty from public.order_items oi join public.order_vendor_groups g on g.id=oi.group_id where oi.order_id = p_order_id and g.status not in ('cancelled','delivered') order by oi.variant_id
  loop
    update public.variants set stock = stock + r.qty where id = r.variant_id;
  end loop;
  update public.order_vendor_groups set status = 'cancelled', cancel_reason = p_reason,
    cancelled_at = now() where order_id = p_order_id and status not in ('delivered');
  -- customer wallet: the wallet part goes straight back; a card part that
  -- was already paid opens an approved refund the admin settles (wallet or card)
  if coalesce(v_order.wallet_paid_piastres, 0) > 0 then
    perform public.fn_wallet_restore(p_order_id, 'order_cancelled_admin');
  end if;
  v_card_paid := case when v_order.payment_status = 'paid'
                      then greatest(v_order.total_piastres - coalesce(v_order.wallet_paid_piastres, 0), 0)
                      else 0 end;
  -- money already promised or paid back on this order is not refunded again
  v_card_paid := greatest(v_card_paid - coalesce((select sum(rr.refund_total_piastres)
      from public.refund_requests rr
     where rr.order_id = p_order_id and rr.status in ('approved', 'refunded')), 0), 0);
  if v_card_paid > 0
     and not exists (select 1 from public.refund_requests rr
                      where rr.order_id = p_order_id and rr.source = 'cancel') then
    insert into public.refund_requests (order_id, user_id, kind, description, evidence,
        status, source, logistics_status, refund_total_piastres,
        decided_at, decision_note, created_by)
    values (p_order_id, v_order.user_id, 'return',
        left('إلغاء الطلب ' || v_order.number || ' — ' || coalesce(trim(p_reason), ''), 2000),
        '[]'::jsonb, 'approved', 'cancel', 'not_required', v_card_paid,
        now(), 'card part of a cancelled order', auth.uid());
  end if;
end $$;

-- fn_cancel_withdrawal: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_cancel_withdrawal(p_id uuid, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_w withdrawal_requests%rowtype;
begin
  perform public.fn_assert_active_actor();
  select * into v_w from public.withdrawal_requests where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_w.vendor_id is distinct from public.own_vendor_id() and not public.has_permission('withdrawals.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_w.status <> 'pending' then
    return jsonb_build_object('ok', false, 'reason', 'not_pending');
  end if;

  update public.withdrawal_requests
     set status = 'cancelled', cancel_reason = left(coalesce(p_reason, 'vendor_cancelled'), 300),
         reviewed_at = now()
   where id = p_id;

  -- restore the hold exactly once
  if not exists (select 1 from public.wallet_transactions
                 where vendor_id = v_w.vendor_id and type = 'withdrawal_refund'
                   and reference = 'withdrawal:' || p_id::text) then
    insert into public.wallet_transactions (vendor_id, type, amount_piastres, reference, reason, created_by)
    values (v_w.vendor_id, 'withdrawal_refund', v_w.amount_piastres, 'withdrawal:' || p_id::text,
            'Withdrawal cancelled — hold restored', auth.uid());
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- fn_cart_add: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_cart_add(p_variant_id uuid, p_qty integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_stock integer; v_product uuid; v_prev integer; v_final integer;
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if p_qty is null or p_qty < 1 or p_qty > 99 then
    raise exception 'bad_quantity' using errcode = '22023';
  end if;
  select ov_product_id, ov_stock into v_product, v_stock
    from public.fn_cart_resolve(p_variant_id);
  if v_product is null then
    raise exception 'variant_unavailable' using errcode = 'P0002';
  end if;
  if v_stock < 1 then
    raise exception 'out_of_stock' using errcode = 'P0002';
  end if;
  select coalesce((select qty from public.cart_items
    where user_id = auth.uid() and variant_id = p_variant_id), 0) into v_prev;
  insert into public.cart_items (user_id, variant_id, product_id, qty)
  values (auth.uid(), p_variant_id, v_product, least(v_prev + p_qty, v_stock))
  on conflict (user_id, variant_id) do update
    set qty = least(v_prev + excluded.qty, v_stock);
  select qty into v_final from public.cart_items
    where user_id = auth.uid() and variant_id = p_variant_id;
  return jsonb_build_object(
    'variant_id', p_variant_id, 'qty', v_final, 'stock', v_stock,
    'capped', v_final < v_prev + p_qty
  );
end $$;

-- fn_cart_merge: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_cart_merge(p_lines jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_line jsonb; v_variant uuid; v_qty integer; v_stock integer; v_product uuid;
        v_notices jsonb := '[]'::jsonb; v_local integer; v_existing integer;
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  for v_line in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    v_variant := (v_line->>'variant_id')::uuid;
    v_qty := coalesce((v_line->>'qty')::integer, 0);
    if v_variant is null or v_qty < 1 or v_qty > 99 then continue; end if;
    begin
      select ov_product_id, ov_stock into v_product, v_stock
        from public.fn_cart_resolve(v_variant);
    exception when others then
      v_product := null;
    end;
    if v_product is null or v_stock < 1 then
      v_notices := v_notices || jsonb_build_object('variant_id', v_variant, 'key', 'unavailable');
      continue;
    end if;
    select coalesce((select qty from public.cart_items
      where user_id = auth.uid() and variant_id = v_variant), 0) into v_existing;
    v_local := least(v_qty, v_stock);
    if v_existing > 0 then
      update public.cart_items
        set qty = least(greatest(v_existing, v_local), v_stock)
        where user_id = auth.uid() and variant_id = v_variant;
    else
      insert into public.cart_items (user_id, variant_id, product_id, qty)
      values (auth.uid(), v_variant, v_product, v_local);
    end if;
    if greatest(v_existing, v_qty) > v_stock then
      v_notices := v_notices || jsonb_build_object('variant_id', v_variant, 'key', 'capped');
    end if;
  end loop;
  return jsonb_build_object('lines', public.fn_cart_get(), 'notices', v_notices);
end $$;

-- fn_cart_remove: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_cart_remove(p_variant_id uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.fn_assert_active_actor();
  delete from public.cart_items
  where user_id = auth.uid() and variant_id = p_variant_id;
$$;

-- fn_cart_set_qty: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_cart_set_qty(p_variant_id uuid, p_qty integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_stock integer;
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  select ov_stock into v_stock from public.fn_cart_resolve(p_variant_id);
  if v_stock is null or p_qty is null or p_qty < 1 then
    delete from public.cart_items where user_id = auth.uid() and variant_id = p_variant_id;
    return jsonb_build_object('removed', true);
  end if;
  update public.cart_items
    set qty = least(p_qty, v_stock)
    where user_id = auth.uid() and variant_id = p_variant_id;
  return jsonb_build_object('variant_id', p_variant_id, 'qty', least(p_qty, v_stock), 'stock', v_stock, 'capped', p_qty > v_stock);
end $$;

-- fn_clone_product: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_clone_product(p_product_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_g public.variant_groups%rowtype;
  v_new_group uuid;
  v_user    uuid := auth.uid();
  v_src     public.products%rowtype;
  v_new     public.products%rowtype;
  v_variant record;
  v_new_sku text;
  v_n       integer := 0;
  v_drift   text[] := '{}'::text[];
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  select * into v_src from public.products where id = p_product_id;
  if v_src.id is null then
    raise exception 'product not found';
  end if;
  -- Admin may clone any product (the admin products page calls this); a vendor
  -- only its own. Without the public.has_permission('products.edit') branch the admin button always failed.
  if not public.has_permission('products.edit')
     and not exists (select 1 from public.vendors where id = v_src.vendor_id and owner_id = v_user) then
    raise exception 'not allowed: not your product' using errcode = '42501';
  end if;
  if coalesce((public.fn_vendor_config() ->> 'allow_clone'), 'true') <> 'true' then
    raise exception 'cloning is disabled';
  end if;

  insert into public.products (
    vendor_id, leaf_category_id, brand_id, name_ar, name_en, desc_ar, desc_en, short_ar, short_en,
    is_fragile, shipping_mode, shipping_class, weight_g, dims, status, sale_starts_at, sale_ends_at
  ) values (
    v_src.vendor_id, v_src.leaf_category_id, v_src.brand_id,
    v_src.name_ar || ' (نسخة)', v_src.name_en || ' (copy)',
    v_src.desc_ar, v_src.desc_en, v_src.short_ar, v_src.short_en,
    v_src.is_fragile, v_src.shipping_mode, v_src.shipping_class, v_src.weight_g, v_src.dims,
    'draft', v_src.sale_starts_at, v_src.sale_ends_at
  ) returning * into v_new;

  update public.products set
    slug_ar = public.fn_product_slug(v_new.name_ar),
    slug_en = public.fn_product_slug(v_new.name_en)
  where id = v_new.id;

  insert into public.product_attribute_values (product_id, attribute_id, option_id, option_ids, value_text, value_number, value_bool)
  select v_new.id, attribute_id, option_id, option_ids, value_text, value_number, value_bool
  from public.product_attribute_values where product_id = v_src.id;

  insert into public.product_facets (product_id, attribute_id, option_id)
  select v_new.id, attribute_id, option_id from public.product_facets where product_id = v_src.id;

  insert into public.product_media (product_id, kind, path, position)
  select v_new.id, kind, path, position from public.product_media where product_id = v_src.id;

  insert into public.product_tags (product_id, tag_id)
  select v_new.id, tag_id from public.product_tags where product_id = v_src.id;

  -- child products first, then their per-size rows (SKUs get a -C<n> suffix)
  for v_g in select * from public.variant_groups where product_id = v_src.id and deleted_at is null loop
    insert into public.variant_groups (product_id, color_option_id, price_piastres, sale_price_piastres, sale_starts_at, sale_ends_at, sort)
    values (v_new.id, v_g.color_option_id, v_g.price_piastres, v_g.sale_price_piastres, v_g.sale_starts_at, v_g.sale_ends_at, v_g.sort)
    returning id into v_new_group;
    insert into public.variant_group_media (group_id, path, position)
    select v_new_group, path, position from public.variant_group_media where group_id = v_g.id;
    for v_variant in select * from public.variants where group_id = v_g.id and deleted_at is null loop
      v_new_sku := coalesce(v_variant.sku, 'SKU') || '-C1';
      while exists (select 1 from public.variants where sku = v_new_sku and deleted_at is null) loop
        v_n := v_n + 1;
        v_new_sku := coalesce(v_variant.sku, 'SKU') || '-C' || (v_n + 1)::text;
      end loop;
      v_n := 0;
      insert into public.variants (product_id, group_id, size_option_id, sku, option_key, option_ids, price_piastres, sale_price_piastres,
                                   sale_starts_at, sale_ends_at, stock, image_path, is_active)
      values (v_new.id, v_new_group, v_variant.size_option_id, v_new_sku, v_variant.option_key, v_variant.option_ids,
              v_variant.price_piastres, v_variant.sale_price_piastres, v_variant.sale_starts_at, v_variant.sale_ends_at,
              v_variant.stock, v_variant.image_path, v_variant.is_active);
    end loop;
  end loop;

  -- template drift warning: attributes no longer in the current template
  select coalesce(array_agg(pav.attribute_id::text), '{}'::text[]) into v_drift
  from public.product_attribute_values pav
  where pav.product_id = v_new.id
    and not exists (
      select 1 from public.category_attributes ca
      where ca.category_id = v_new.leaf_category_id and ca.attribute_id = pav.attribute_id
    );

  return jsonb_build_object('id', v_new.id, 'name_en', v_new.name_en, 'drifted_attributes', to_jsonb(v_drift));
end $$;

-- fn_event_set_vendor: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_event_set_vendor(p_event_id uuid, p_vendor_id uuid, p_status text, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('events.manage') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_status not in ('auto','accepted','refused') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  if p_status = 'refused' and (p_reason is null or length(trim(p_reason)) < 3) then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  if not exists (select 1 from public.events where id = p_event_id) then
    return jsonb_build_object('ok', false, 'reason', 'event_not_found');
  end if;
  insert into public.event_vendors (event_id, vendor_id, status)
  values (p_event_id, p_vendor_id, p_status)
  on conflict (event_id, vendor_id) do update set status = excluded.status;
  perform public.fn_audit('event.vendor.' || p_status, 'event_vendors',
    p_event_id || ':' || p_vendor_id, null, jsonb_build_object('status', p_status));
  return jsonb_build_object('ok', true);
end $$;

-- fn_exchange_choose_cod: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_exchange_choose_cod(p_order_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_order public.orders%rowtype;
  v_settings jsonb;
  v_cap integer;
  v_due integer;
begin
  perform public.fn_assert_active_actor();
  select * into v_order from public.orders where id = p_order_id and user_id = auth.uid() for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_order.exchange_request_id is null then return jsonb_build_object('ok', false, 'reason', 'not_exchange'); end if;
  if v_order.payment_method = 'cod' then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if v_order.payment_status <> 'unpaid' or v_order.status not in ('pending_payment', 'on_hold') then
    return jsonb_build_object('ok', false, 'reason', 'not_payable');
  end if;
  select value into v_settings from public.settings where key = 'returns';
  if not (coalesce(v_settings->'exchange_pay_methods', '["kashier","cod"]'::jsonb) ? 'cod') then
    return jsonb_build_object('ok', false, 'reason', 'cod_disabled');
  end if;
  if coalesce((select (s.value->>'cod_enabled')::boolean from public.settings s where s.key = 'payments'), true) = false then
    return jsonb_build_object('ok', false, 'reason', 'cod_disabled');
  end if;
  if exists (select 1 from public.order_vendor_groups g where g.order_id = v_order.id and g.shipping_mode = 'vendor') then
    return jsonb_build_object('ok', false, 'reason', 'cod_vendor_ship');
  end if;
  select coalesce((s.value->>'cod_max_total_piastres')::integer, 500000) into v_cap
    from public.settings s where s.key in ('payments', 'checkout') and s.value ? 'cod_max_total_piastres'
   order by (s.key = 'payments') desc limit 1;
  v_due := v_order.total_piastres - coalesce(v_order.wallet_paid_piastres, 0);
  if v_due > coalesce(v_cap, 500000) then
    return jsonb_build_object('ok', false, 'reason', 'cod_cap', 'cap_piastres', v_cap);
  end if;
  update public.orders set payment_method = 'cod', payment_status = 'cod_pending',
         status = case when status = 'pending_payment' then 'processing' else status end, updated_at = now()
   where id = v_order.id;
  update public.order_vendor_groups set status = 'preparing'
   where order_id = v_order.id and status = 'pending';
  insert into public.order_status_history (order_id, status, note, actor)
  values (v_order.id, case when v_order.status = 'pending_payment' then 'processing' else v_order.status end,
          'exchange_difference_cod', auth.uid());
  return jsonb_build_object('ok', true);
end $$;

-- fn_exchange_pay_wallet: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_exchange_pay_wallet(p_order_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_order public.orders%rowtype;
  v_due bigint;
  v_res jsonb;
  v_status text;
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  select * into v_order from public.orders where id = p_order_id and user_id = v_uid for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_order.exchange_request_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_exchange');
  end if;
  v_due := v_order.total_piastres - coalesce(v_order.wallet_paid_piastres, 0);
  if v_order.payment_status = 'paid' or v_due <= 0 then
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if v_order.status not in ('pending_payment', 'processing', 'on_hold')
     or v_order.payment_status not in ('unpaid', 'cod_pending') then
    return jsonb_build_object('ok', false, 'reason', 'not_payable');
  end if;
  if v_order.payment_mode = 'test' then
    return jsonb_build_object('ok', false, 'reason', 'not_payable');
  end if;
  if exists (select 1 from public.order_vendor_groups g
              where g.order_id = v_order.id and g.status not in ('pending', 'preparing')) then
    return jsonb_build_object('ok', false, 'reason', 'already_shipping');
  end if;
  -- the wallet pays the whole difference (gift lots first), or nothing
  v_res := public.fn_wallet_spend(v_uid, v_due, v_order.id, 'order-topup:' || v_order.id::text);
  if not coalesce((v_res->>'ok')::boolean, false) then
    return jsonb_build_object('ok', false, 'reason', coalesce(v_res->>'reason', 'insufficient_balance'),
      'available_piastres', v_res->'available_piastres');
  end if;
  v_status := case when v_order.status = 'pending_payment'
      and exists (select 1 from public.order_vendor_groups g
                   where g.order_id = v_order.id and g.vendor_ship_status = 'pending_admin')
    then 'on_hold'
    when v_order.status = 'pending_payment' then 'processing'
    else v_order.status end;
  update public.orders set wallet_paid_piastres = total_piastres, payment_method = 'wallet',
         payment_status = 'paid', status = v_status, updated_at = now()
   where id = v_order.id;
  insert into public.order_status_history (order_id, status, note, actor)
  values (v_order.id, v_status, 'exchange_difference_wallet', v_uid);
  return jsonb_build_object('ok', true, 'amount_piastres', v_due);
end $$;

-- fn_generate_variants: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_generate_variants(p_product_id uuid, p_axes jsonb, p_defaults jsonb DEFAULT NULL::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user        uuid := auth.uid();
  v_vendor_id   uuid;
  v_status      text;
  v_axis        jsonb;
  v_attr        record;
  v_opt         uuid;
  v_combos      jsonb;   -- array of arrays of option uuids
  v_new_combos  jsonb;
  v_combo       jsonb;
  v_key         text;
  v_exists      text;    -- 'live' | 'tombstone'
  v_inserted    integer := 0;
  v_removed     integer := 0;
  v_skipped     jsonb := '[]'::jsonb;
  v_price       integer := nullif(p_defaults ->> 'price_piastres', '')::int;
  v_sale        integer := nullif(p_defaults ->> 'sale_price_piastres', '')::int;
  v_i           integer;
  v_j           integer;
  v_sorted      text;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  select vendor_id, status into v_vendor_id, v_status from public.products where id = p_product_id;
  if v_vendor_id is null then
    raise exception 'product not found';
  end if;
  if not exists (select 1 from public.vendors where id = v_vendor_id and owner_id = v_user) then
    raise exception 'not allowed: not your product' using errcode = '42501';
  end if;
  if v_status not in ('draft', 'rejected') then
    raise exception 'variants are locked for products in status %', v_status;
  end if;
  if v_sale is not null and v_price is not null and v_sale >= v_price then
    raise exception 'sale price must be lower than the price';
  end if;

  -- validate axes against the leaf template (variant axes, admin dictionary)
  if jsonb_typeof(p_axes) <> 'array' then
    raise exception 'axes must be an array';
  end if;
  for v_axis in select * from jsonb_array_elements(p_axes) loop
    select * into v_attr from public.attribute_defs
      where id = (v_axis ->> 'attribute_id')::uuid and is_variant_axis and deleted_at is null;
    if v_attr.id is null then
      raise exception 'attribute % is not a variant axis of the template', v_axis ->> 'attribute_id';
    end if;
    if not public.fn_attr_in_template(
      v_attr.id,
      (select leaf_category_id from public.products where id = p_product_id)
    ) then
      raise exception 'attribute % is not linked to this category', v_attr.code;
    end if;
    for v_opt in select jsonb_array_elements_text(v_axis -> 'option_ids')::uuid loop
      if not exists (
        select 1 from public.attribute_options
        where id = v_opt and attribute_id = v_attr.id and deleted_at is null
      ) then
        raise exception 'option % is not an option of attribute %', v_opt, v_attr.code;
      end if;
    end loop;
    if jsonb_array_length(v_axis -> 'option_ids') = 0 then
      raise exception 'axis % has no selected options', v_attr.code;
    end if;
  end loop;

  -- cartesian product of the selected options (ordered by axis order)
  v_combos := jsonb_build_array('[]'::jsonb);
  for v_axis in select * from jsonb_array_elements(p_axes) loop
    v_new_combos := '[]'::jsonb;
    for v_i in 0..jsonb_array_length(v_combos) - 1 loop
      for v_opt in select jsonb_array_elements_text(v_axis -> 'option_ids')::uuid loop
        v_new_combos := v_new_combos || jsonb_build_array(
          (select coalesce(jsonb_agg(value order by value), '[]'::jsonb)
             from jsonb_array_elements(v_combos -> v_i) value) || to_jsonb(v_opt)
        );
      end loop;
    end loop;
    v_combos := v_new_combos;
  end loop;

  -- diff against the desired set
  if jsonb_array_length(p_axes) = 0 then
    -- no axes: ensure exactly one plain row (TV case, option_key='')
    if not exists (select 1 from public.variants where product_id = p_product_id and option_key = '') then
      insert into public.variants (product_id, option_key, option_ids, price_piastres, sale_price_piastres)
      values (p_product_id, '', '{}', v_price, v_sale);
      v_inserted := v_inserted + 1;
    end if;
  else
    -- insert missing combos (skip tombstoned ones — never resurrect silently)
    for v_i in 0..jsonb_array_length(v_combos) - 1 loop
      v_combo := v_combos -> v_i;
      -- option_key is the sorted id list, joined (canonical combination key)
      select string_agg(el #>> '{}', ',' order by el #>> '{}')
        into v_sorted
        from jsonb_array_elements(v_combo) el;
      select case
        when exists (select 1 from public.variants where product_id = p_product_id and option_key = v_sorted and deleted_at is null) then 'live'
        when exists (select 1 from public.variants where product_id = p_product_id and option_key = v_sorted) then 'tombstone'
        else 'new' end
      into v_exists;
      if v_exists = 'new' then
        insert into public.variants (product_id, option_key, option_ids, price_piastres, sale_price_piastres)
        values (
          p_product_id,
          v_sorted,
          (select coalesce(array_agg((el #>> '{}')::uuid order by el #>> '{}'), '{}'::uuid[]) from jsonb_array_elements(v_combo) el),
          v_price, v_sale
        );
        v_inserted := v_inserted + 1;
      elsif v_exists = 'tombstone' then
        v_skipped := v_skipped || to_jsonb(v_sorted);
      end if;
    end loop;

    -- tombstone live rows outside the desired set (UI confirms before calling)
    with desired as (
      select string_agg(el #>> '{}', ',' order by el #>> '{}') as k
      from jsonb_array_elements(v_combos) arr, jsonb_array_elements(arr) el
      group by arr
    )
    update public.variants set deleted_at = now()
    where product_id = p_product_id and deleted_at is null and option_key <> ''
      and option_key not in (select k from desired);
    get diagnostics v_removed = row_count;
  end if;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, 'variants.generate', 'products', p_product_id::text,
          jsonb_build_object('inserted', v_inserted, 'removed', v_removed, 'skipped', v_skipped));

  return jsonb_build_object('inserted', v_inserted, 'removed', v_removed, 'skipped', v_skipped);
end $$;

-- fn_hide_vendor_listings: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_hide_vendor_listings(p_vendor_id uuid, p_hide boolean, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_before boolean;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('vendors.suspend') then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select hidden_from_listings into v_before from public.vendors where id = p_vendor_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_hide and (p_reason is null or length(trim(p_reason)) < 3) then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;
  update public.vendors
     set hidden_from_listings = p_hide,
         hidden_reason = case when p_hide then trim(p_reason) end,
         updated_at = now()
   where id = p_vendor_id;
  perform public.fn_audit('vendor.listings.' || case when p_hide then 'hidden' else 'unhidden' end,
    'vendors', p_vendor_id::text, jsonb_build_object('hidden_from_listings', v_before),
    jsonb_build_object('hidden_from_listings', p_hide, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- fn_log_document: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_log_document(p_order_id uuid, p_doc_type text, p_vendor_id uuid, p_copies integer) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_vendor_id uuid := public.own_vendor_id();
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  if not exists (select 1 from public.orders where id = p_order_id) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if public.has_permission('orders.view') then
    null; -- admins log any document
  elsif v_vendor_id is not null and p_vendor_id = v_vendor_id
        and p_doc_type in ('invoice_vendor', 'label_vendor')
        and exists (select 1 from public.order_vendor_groups g
                    where g.order_id = p_order_id and g.vendor_id = v_vendor_id) then
    null; -- vendors log only their own documents
  else
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  insert into public.order_documents (order_id, vendor_id, doc_type, copies, printed_by)
  values (p_order_id, p_vendor_id, p_doc_type,
          greatest(1, least(coalesce(p_copies, 1), 50)), v_uid);
  return jsonb_build_object('ok', true);
end $$;

-- fn_my_wallet: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_my_wallet() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_uid uuid := auth.uid(); v_wallet public.customer_wallets%rowtype;
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  perform public.fn_wallet_expire_gifts_for(v_uid);
  select * into v_wallet from public.customer_wallets where user_id = v_uid;
  return jsonb_build_object(
    'ok', true,
    'refund_piastres', coalesce(v_wallet.refund_piastres, 0),
    'gift_piastres', coalesce(v_wallet.gift_piastres, 0),
    'gifts', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', g.id, 'amount_piastres', g.amount_piastres,
          'remaining_piastres', g.remaining_piastres,
          'expires_at', g.expires_at, 'reason', g.reason)
        order by g.expires_at)
        from public.customer_wallet_gifts g
        where g.user_id = v_uid and g.status = 'active' and g.remaining_piastres > 0), '[]'::jsonb),
    'transactions', coalesce((
      select jsonb_agg(x order by x.created_at desc) from (
        select t.id, t.bucket, t.type, t.amount_piastres, t.reference, t.reason,
               t.order_id, t.created_at, o.number as order_number
          from public.customer_wallet_transactions t
          left join public.orders o on o.id = t.order_id
          where t.user_id = v_uid
          order by t.created_at desc
          limit 100) x), '[]'::jsonb));
end $$;

-- fn_promote_vendor_level: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_promote_vendor_level(p_vendor_id uuid, p_to_level uuid, p_reason text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_from uuid; v_owner uuid;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('levels.manage') then
    raise exception 'forbidden_admin_only' using errcode = '42501';
  end if;
  select level_id, owner_id into v_from, v_owner from public.vendors where id = p_vendor_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_from = p_to_level then return jsonb_build_object('ok', true, 'duplicate', true); end if;

  update public.vendors set level_id = p_to_level, updated_at = now() where id = p_vendor_id;
  insert into public.vendor_level_history (vendor_id, from_level, to_level, actor, reason)
  values (p_vendor_id, v_from, p_to_level, auth.uid(), nullif(trim(coalesce(p_reason, '')), ''));
  perform public.fn_grant_level_rewards(p_vendor_id, p_to_level);

  perform public.fn_notify(v_owner, 'level',
    jsonb_build_object(
      'ar', jsonb_build_object('title', 'تغيير مستوى المتجر', 'body', 'تم تحديث مستوى متجرك'),
      'en', jsonb_build_object('title', 'Store level changed', 'body', 'Your store level was updated'),
      'link', '/vendor'));

  perform public.fn_audit('vendor.level.changed', 'vendors', p_vendor_id::text,
    jsonb_build_object('level_id', v_from), jsonb_build_object('level_id', p_to_level, 'reason', p_reason));
  return jsonb_build_object('ok', true);
end $$;

-- fn_recently_viewed_clear: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_recently_viewed_clear() RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_count integer;
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  delete from public.recently_viewed where user_id = auth.uid();
  get diagnostics v_count = row_count;
  return v_count;
end $$;

-- fn_recently_viewed_merge: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_recently_viewed_merge(p_items jsonb) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_count integer; v_item jsonb; v_at timestamptz;
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  for v_item in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    if v_item->>'product_id' is null then continue; end if;
    begin
      v_at := coalesce((v_item->>'viewed_at')::timestamptz, now());
      insert into public.recently_viewed (user_id, product_id, viewed_at)
      values (auth.uid(), (v_item->>'product_id')::uuid, v_at)
      on conflict (user_id, product_id) do update
        set viewed_at = greatest(recently_viewed.viewed_at, excluded.viewed_at);
    exception when invalid_text_representation or invalid_datetime_format then
      continue; -- skip malformed guest rows instead of failing the merge
    end;
  end loop;
  perform public.fn_recently_viewed_prune(auth.uid());
  select count(*) into v_count from public.recently_viewed where user_id = auth.uid();
  return v_count;
end $$;

-- fn_recently_viewed_prune: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_recently_viewed_prune(p_user uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select public.fn_assert_active_actor();
  delete from public.recently_viewed
  where user_id = p_user
    and product_id in (
      select product_id from (
        select product_id, row_number() over (order by viewed_at desc) rn
        from public.recently_viewed where user_id = p_user
      ) ranked where rn > 20
    );
$$;

-- fn_record_view: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_record_view(p_product_id uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.product_is_public(p_product_id) then
    return; -- hidden/deleted products are never recorded
  end if;
  insert into public.recently_viewed (user_id, product_id, viewed_at)
  values (auth.uid(), p_product_id, now())
  on conflict (user_id, product_id) do update set viewed_at = now();
  perform public.fn_recently_viewed_prune(auth.uid());
end $$;

-- fn_request_refund: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_request_refund(p_order_id uuid, p_kind text, p_items jsonb, p_description text, p_evidence jsonb, p_resolution text DEFAULT 'refund'::text, p_replacements jsonb DEFAULT '[]'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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
end $$;

-- fn_request_vendor_shipping: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_request_vendor_shipping(p_group_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_group order_vendor_groups%rowtype;
begin
  perform public.fn_assert_active_actor();
  perform 1 from public.orders where id=(select order_id from public.order_vendor_groups where id=p_group_id) for update;
  select * into v_group from public.order_vendor_groups where id = p_group_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_group.vendor_id is distinct from public.own_vendor_id() and not public.has_permission('shipping.manage') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if v_group.shipping_mode <> 'vendor' then
    return jsonb_build_object('ok', false, 'reason', 'not_vendor_mode');
  end if;
  if v_group.vendor_ship_status in ('pending_admin','approved') then
    -- idempotent request; ensure the ORDER hold matches the group state
    -- (fn_create_order stamps pending_admin at creation without holding)
    if v_group.vendor_ship_status = 'pending_admin' and v_group.status not in ('on_hold','delivered','cancelled') then
      update public.order_vendor_groups set status = 'on_hold' where id = p_group_id;
      update public.orders set status = 'on_hold', updated_at = now()
       where id = v_group.order_id and status in ('processing','pending_payment');
    end if;
    return jsonb_build_object('ok', true, 'duplicate', true);
  end if;
  if v_group.status in ('delivered','cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'group_closed');
  end if;

  update public.order_vendor_groups
     set vendor_ship_status = 'pending_admin', status = 'on_hold'
   where id = p_group_id;

  update public.orders set status = 'on_hold', updated_at = now()
   where id = v_group.order_id and status in ('processing','pending_payment');

  insert into public.order_status_history (order_id, group_id, status, note, actor)
  values (v_group.order_id, p_group_id, 'on_hold', 'vendor_shipping_requested', auth.uid());

  perform public.fn_notify(o.user_id, 'vendor_shipping_request', jsonb_build_object(
    'ar', jsonb_build_object('title', 'طلب شحن بائع',
          'body', 'يوجد طلب من بائع لشحن طلبك — تحت مراجعة الإدارة.'),
    'en', jsonb_build_object('title', 'Vendor shipping request',
          'body', 'A vendor requested to ship your order — pending admin review.'),
    'link', '/ar/admin/orders'))
  from public.orders o where o.id = v_group.order_id;
  return jsonb_build_object('ok', true);
end $$;

-- fn_request_withdrawal: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_request_withdrawal(p_amount_piastres integer, p_method text, p_details jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_vendor uuid := public.own_vendor_id();
  v_wallet wallets%rowtype;
  v_min integer;
  v_id uuid;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if p_method not in ('wallet','bank','instapay') then
    return jsonb_build_object('ok', false, 'reason', 'bad_method');
  end if;
  select * into v_wallet from public.wallets where vendor_id = v_vendor for update;
  if v_wallet is null then
    insert into public.wallets (vendor_id) values (v_vendor);
    select * into v_wallet from public.wallets where vendor_id = v_vendor for update;
  end if;
  select coalesce((s.value->>'min_withdrawal_piastres')::integer, 5000) into v_min
    from public.settings s where s.key = 'wallet';
  if p_amount_piastres < v_min then
    return jsonb_build_object('ok', false, 'reason', 'below_min', 'min_piastres', v_min);
  end if;
  if p_amount_piastres > v_wallet.available_piastres then
    return jsonb_build_object('ok', false, 'reason', 'insufficient', 'available_piastres', v_wallet.available_piastres);
  end if;
  if exists (select 1 from public.withdrawal_requests
             where vendor_id = v_vendor and status = 'pending') then
    return jsonb_build_object('ok', false, 'reason', 'pending_exists');
  end if;

  insert into public.withdrawal_requests (vendor_id, amount_piastres, method, details, requested_by)
  values (v_vendor, p_amount_piastres, p_method, coalesce(p_details, '{}'::jsonb), auth.uid())
  returning id into v_id;

  -- hold the funds: a debit row tied to the withdrawal id
  insert into public.wallet_transactions (vendor_id, type, amount_piastres, reference, reason, created_by)
  values (v_vendor, 'withdrawal', -p_amount_piastres, 'withdrawal:' || v_id::text,
          'Withdrawal request held', auth.uid());
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

-- fn_restore_variants: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_restore_variants(p_product_id uuid, p_keys text[]) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user uuid := auth.uid();
  v_n integer := 0;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.products p join public.vendors v on v.id = p.vendor_id
    where p.id = p_product_id and v.owner_id = v_user
  ) then
    raise exception 'not allowed: not your product' using errcode = '42501';
  end if;
  update public.variants set deleted_at = null
  where product_id = p_product_id and deleted_at is not null and option_key = any(p_keys)
    and not exists (
      select 1 from public.variants live
      where live.product_id = variants.product_id and live.option_key = variants.option_key and live.deleted_at is null
    );
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- fn_save_product: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_save_product(p_product jsonb, p_id uuid DEFAULT NULL::uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user      uuid := auth.uid();
  v_vendor    uuid;
  v_product   public.products%rowtype;
  v_is_new    boolean := p_id is null;
  v_is_admin  boolean := false;
  v_was_live  boolean := false;
  v_cat       uuid := nullif(p_product ->> 'leaf_category_id', '')::uuid;
  v_is_leaf   boolean;
  v_attr      record;
  v_val       jsonb;
  v_opt       uuid;
  v_specs     jsonb := '{}'::jsonb;
  v_opts      uuid[];
  v_allowed   uuid[];
  v_media     jsonb;
  v_i         integer;
  v_brand     uuid;
  v_sale_s    timestamptz;
  v_sale_e    timestamptz;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;

  if v_is_new then
    -- a suspended store can look but not act (enforced here, not only in the UI)
    perform public.fn_assert_my_store_operational();
    select id into v_vendor from public.vendors where owner_id = v_user;
    if v_vendor is null then
      raise exception 'not allowed: no store' using errcode = '42501';
    end if;
    if exists (select 1 from public.vendors where id = v_vendor and status = 'pending') then
      raise exception 'vendor_under_review: the store is still under review' using errcode = 'P0001';
    end if;
    insert into public.products (vendor_id, status) values (v_vendor, 'draft') returning * into v_product;
  else
    select * into v_product from public.products where id = p_id and deleted_at is null;
    if v_product.id is null then
      raise exception 'not allowed: product not found' using errcode = '42501';
    end if;
    select id into v_vendor from public.vendors where id = v_product.vendor_id and owner_id = v_user;
    if v_vendor is null then
      -- staff editing someone else's product: no status change, no store gate
      if not public.has_permission('products.edit') then
        raise exception 'not allowed: product not found' using errcode = '42501';
      end if;
      v_is_admin := true;
      v_vendor := v_product.vendor_id;
    else
      -- a suspended store can look but not act (enforced here, not only in the UI)
      perform public.fn_assert_my_store_operational();
      if v_product.rejected_final then
        raise exception 'product_rejected_final: this product was rejected permanently' using errcode = 'P0001';
      end if;
      -- under review or live: the first change pulls it back to draft so the
      -- seller never hits a lock when a reviewer decided at the same moment
      if v_product.status in ('pending', 'approved') then
        v_was_live := v_product.status = 'approved';
        update public.products
           set status = 'draft', submitted_at = null, published_at = null
         where id = v_product.id
         returning * into v_product;
        insert into public.audit_logs (actor, action, entity, entity_id, after)
        values (v_user, 'product.reopened', 'products', v_product.id::text,
                jsonb_build_object('status', 'draft', 'auto', true, 'was_live', v_was_live));
      elsif v_product.status not in ('draft', 'rejected') then
        raise exception 'product is locked in status %', v_product.status;
      end if;
    end if;
  end if;

  -- category: must be an active leaf
  if v_cat is not null then
    select not exists (select 1 from public.categories c where c.parent_id = v_cat and c.deleted_at is null)
      and exists (select 1 from public.categories c where c.id = v_cat and c.is_active and c.deleted_at is null)
      into v_is_leaf;
    if not coalesce(v_is_leaf, false) then
      raise exception 'category must be an active leaf category';
    end if;
  end if;

  -- a brand is usable when it is published, or when it is the pending proposal
  -- of this product's store (or staff is editing)
  v_brand := case when p_product ? 'brand_id' then nullif(p_product ->> 'brand_id', '')::uuid else v_product.brand_id end;
  if v_brand is not null and not exists (
       select 1 from public.brands b
        where b.id = v_brand
          and b.deleted_at is null
          and (
            (b.is_active and b.review_status = 'approved')
            or (not b.is_active and b.review_status = 'pending')
          )
     ) then
    raise exception 'brand not found';
  end if;
  if v_brand is not null
     and coalesce(v_cat, v_product.leaf_category_id) is not null
     and exists (select 1 from public.brand_categories x where x.brand_id = v_brand)
     and not exists (
       select 1 from public.brand_categories x
         join public.categories c on c.id = coalesce(v_cat, v_product.leaf_category_id)
        where x.brand_id = v_brand
          and (c.id = x.category_id or c.path like '%' || x.category_id::text || '%')) then
    raise exception 'brand_not_in_category';
  end if;

  v_sale_s := nullif(p_product ->> 'sale_starts_at', '')::timestamptz;
  v_sale_e := nullif(p_product ->> 'sale_ends_at', '')::timestamptz;
  if v_sale_s is not null and v_sale_e is not null and v_sale_e <= v_sale_s then
    raise exception 'sale schedule end must be after the start';
  end if;

  update public.products set
    name_ar  = coalesce(p_product ->> 'name_ar',  v_product.name_ar),
    name_en  = coalesce(p_product ->> 'name_en',  v_product.name_en),
    desc_ar  = coalesce(p_product ->> 'desc_ar',  v_product.desc_ar),
    desc_en  = coalesce(p_product ->> 'desc_en',  v_product.desc_en),
    short_ar = coalesce(p_product ->> 'short_ar', v_product.short_ar),
    short_en = coalesce(p_product ->> 'short_en', v_product.short_en),
    leaf_category_id = coalesce(v_cat, v_product.leaf_category_id),
    brand_id = case when p_product ? 'brand_id' then nullif(p_product ->> 'brand_id', '')::uuid else v_product.brand_id end,
    is_fragile = coalesce((p_product ->> 'is_fragile')::boolean, v_product.is_fragile),
    shipping_mode = coalesce(p_product ->> 'shipping_mode', v_product.shipping_mode),
    shipping_class = coalesce(p_product ->> 'shipping_class', v_product.shipping_class),
    weight_g = coalesce((p_product ->> 'weight_g')::int, v_product.weight_g),
    dims = coalesce(p_product -> 'dims', v_product.dims),
    size_chart = case when p_product ? 'size_chart' then nullif(p_product -> 'size_chart', 'null'::jsonb) else v_product.size_chart end,
    sale_starts_at = coalesce(v_sale_s, v_product.sale_starts_at),
    sale_ends_at = coalesce(v_sale_e, v_product.sale_ends_at)
  where id = v_product.id
  returning * into v_product;

  -- some categories ship with the platform only (settings.shipping_rules) — shipping-rule
  if v_product.shipping_mode = 'vendor' and public.fn_vendor_shipping_blocked(v_product.leaf_category_id) then
    update public.products set shipping_mode = 'platform' where id = v_product.id returning * into v_product;
  end if;

  if coalesce(v_product.slug_ar, '') = '' and coalesce(v_product.name_ar, '') <> '' then
    update public.products set slug_ar = public.fn_product_slug(v_product.name_ar) where id = v_product.id;
  end if;
  if coalesce(v_product.slug_en, '') = '' and coalesce(v_product.name_en, '') <> '' then
    update public.products set slug_en = public.fn_product_slug(v_product.name_en) where id = v_product.id;
  end if;

  if p_product ? 'attributes' then
    delete from public.product_attribute_values where product_id = v_product.id;
    for v_val in select * from jsonb_array_elements(coalesce(p_product -> 'attributes', '[]'::jsonb)) loop
      select * into v_attr from public.attribute_defs
        where id = (v_val ->> 'attribute_id')::uuid and deleted_at is null;
      if v_attr.id is null then
        raise exception 'attribute % not found', v_val ->> 'attribute_id';
      end if;
      if v_product.leaf_category_id is null
         or not public.fn_attr_in_template(v_attr.id, v_product.leaf_category_id) then
        raise exception 'attribute % does not belong to the product category', v_attr.code;
      end if;
      -- option_ids (multi) or option_id (single); de-duplicated, order kept
      select coalesce(array_agg(x.id order by x.ord), '{}'::uuid[]) into v_opts
        from (select distinct on (e.v) nullif(e.v, '')::uuid id, e.ord
                from jsonb_array_elements_text(
                       case when jsonb_typeof(v_val -> 'option_ids') = 'array' then v_val -> 'option_ids'
                            when coalesce(v_val ->> 'option_id', '') <> '' then jsonb_build_array(v_val ->> 'option_id')
                            else '[]'::jsonb end) with ordinality e(v, ord)
               where nullif(e.v, '') is not null
               order by e.v, e.ord) x;
      v_opt := v_opts[1];
      if v_attr.type in ('enum', 'color') then
        if cardinality(v_opts) = 0 then
          continue; -- nothing chosen: no row (required specs are checked on submit)
        end if;
        if cardinality(v_opts) > 1 and not v_attr.is_multi then
          raise exception 'attribute % accepts a single option', v_attr.code;
        end if;
        if exists (
          select 1 from unnest(v_opts) o(id)
           where not exists (select 1 from public.attribute_options ao
                              where ao.id = o.id and ao.attribute_id = v_attr.id and ao.deleted_at is null)
        ) then
          raise exception 'value for % must come from the admin options', v_attr.code;
        end if;
        -- category scope: only the options the admin allowed for this category
        select ca.allowed_option_ids into v_allowed from public.category_attributes ca
         where ca.category_id = v_product.leaf_category_id and ca.attribute_id = v_attr.id;
        if v_allowed is not null and not (v_opts <@ v_allowed) then
          raise exception 'value for % is not offered in this category', v_attr.code;
        end if;
      else
        v_opts := null;
        if nullif(v_val ->> 'value_text', '') is null and nullif(v_val ->> 'value_text_en', '') is null and nullif(v_val ->> 'value_number', '') is null
           and nullif(v_val ->> 'value_bool', '') is null then
          continue; -- empty free-text / number: no row
        end if;
      end if;
      insert into public.product_attribute_values (product_id, attribute_id, option_id, option_ids, value_text, value_text_en, value_number, value_bool)
      values (
        v_product.id, v_attr.id, v_opt, case when v_opt is null then null else v_opts end,
        nullif(v_val ->> 'value_text', ''),
        left(nullif(btrim(v_val ->> 'value_text_en'), ''), 500),
        nullif(v_val ->> 'value_number', '')::numeric,
        nullif(v_val ->> 'value_bool', '')::boolean
      );
    end loop;

    delete from public.product_facets where product_id = v_product.id;
    insert into public.product_facets (product_id, attribute_id, option_id)
    select distinct v_product.id, pav.attribute_id, o.id
    from public.product_attribute_values pav
    join public.attribute_defs ad on ad.id = pav.attribute_id
    cross join lateral unnest(coalesce(pav.option_ids, array[pav.option_id])) o(id)
    where pav.product_id = v_product.id and ad.is_filterable and pav.option_id is not null;

    select coalesce(jsonb_object_agg(ad.code, jsonb_build_object(
      'type', ad.type,
      'unit', ad.unit,
      'value', case
        when pav.option_id is not null then jsonb_build_object(
          'option_id', pav.option_id,
          'label_ar', ao.label_ar, 'label_en', ao.label_en, 'color_hex', ao.color_hex)
          || case when ad.is_multi then jsonb_build_object('values', (
               select coalesce(jsonb_agg(jsonb_build_object('option_id', mo.id, 'label_ar', mo.label_ar,
                        'label_en', mo.label_en, 'color_hex', mo.color_hex) order by t.ord), '[]'::jsonb)
                 from unnest(coalesce(pav.option_ids, array[pav.option_id])) with ordinality t(id, ord)
                 join public.attribute_options mo on mo.id = t.id)) else '{}'::jsonb end
        when ad.type = 'number' then to_jsonb(pav.value_number)
        when ad.type = 'bool' then to_jsonb(pav.value_bool)
        else to_jsonb(pav.value_text) end
    )), '{}'::jsonb)
    into v_specs
    from public.product_attribute_values pav
    join public.attribute_defs ad on ad.id = pav.attribute_id
    left join public.attribute_options ao on ao.id = pav.option_id
    where pav.product_id = v_product.id;
    update public.products set specs = v_specs where id = v_product.id;
  end if;

  if p_product ? 'media' then
    delete from public.product_media where product_id = v_product.id;
    v_i := 0;
    for v_media in select * from jsonb_array_elements(coalesce(p_product -> 'media', '[]'::jsonb)) loop
      insert into public.product_media (product_id, kind, path, position)
      values (v_product.id, coalesce(v_media ->> 'kind', 'image'), v_media ->> 'path', v_i)
      on conflict (product_id, path) do nothing; -- dedupe-media
      v_i := v_i + 1;
    end loop;
  end if;

  if p_product ? 'tag_ids' then
    delete from public.product_tags where product_id = v_product.id;
    insert into public.product_tags (product_id, tag_id)
    select v_product.id, value::uuid
    from jsonb_array_elements_text(coalesce(p_product -> 'tag_ids', '[]'::jsonb)) value
    where exists (select 1 from public.tags where id = value::uuid and deleted_at is null);
  end if;

  if coalesce((p_product -> 'apply_defaults')::boolean, false) then
    update public.variants set
      price_piastres = coalesce(nullif(p_product ->> 'default_price_piastres', '')::int, price_piastres),
      sale_price_piastres = coalesce(nullif(p_product ->> 'default_sale_piastres', '')::int, sale_price_piastres)
    where product_id = v_product.id and deleted_at is null;
  end if;

  select * into v_product from public.products where id = v_product.id;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, case when v_is_new then 'product.create' when v_is_admin then 'product.admin_update' else 'product.update' end,
          'products', v_product.id::text,
          jsonb_build_object('status', v_product.status, 'name_ar', v_product.name_ar));

  return jsonb_build_object(
    'id', v_product.id,
    'slug_ar', v_product.slug_ar,
    'slug_en', v_product.slug_en,
    'status', v_product.status,
    'updated_at', v_product.updated_at
  );
end $$;

-- fn_save_variants: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_save_variants(p_product_id uuid, p_rows jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user      uuid := auth.uid();
  v_row       jsonb;
  v_variant   record;
  v_seen_sku  text;
  v_skus      text[] := '{}'::text[];
  v_count     integer := 0;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.products p join public.vendors v on v.id = p.vendor_id
    where p.id = p_product_id and v.owner_id = v_user and p.status in ('draft', 'rejected')
  ) then
    raise exception 'not allowed: product not editable' using errcode = '42501';
  end if;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    select * into v_variant from public.variants
      where product_id = p_product_id and option_key = coalesce(v_row ->> 'option_key', '')
        and deleted_at is null;
    if v_variant.id is null then
      raise exception 'variant % not found', v_row ->> 'option_key';
    end if;

    v_seen_sku := nullif(trim(coalesce(v_row ->> 'sku', '')), '');
    if v_seen_sku is null then
      raise exception 'SKU is required for every variant';
    end if;
    if v_seen_sku = any(v_skus) then
      raise exception 'duplicate SKU % in this save', v_seen_sku;
    end if;
    v_skus := v_skus || v_seen_sku;

    if coalesce((v_row ->> 'price_piastres')::int, 0) <= 0 then
      raise exception 'price is required for every variant';
    end if;
    if (v_row ->> 'sale_price_piastres') is not null
       and (v_row ->> 'sale_price_piastres')::int >= (v_row ->> 'price_piastres')::int then
      raise exception 'sale price must be lower than the price';
    end if;
    if coalesce((v_row ->> 'stock')::int, -1) < 0 then
      raise exception 'stock cannot be negative';
    end if;

    update public.variants set
      sku = v_seen_sku,
      price_piastres = (v_row ->> 'price_piastres')::int,
      sale_price_piastres = nullif(v_row ->> 'sale_price_piastres', '')::int,
      stock = (v_row ->> 'stock')::int,
      image_path = nullif(v_row ->> 'image_path', ''),
      is_active = coalesce((v_row ->> 'is_active')::boolean, true)
    where id = v_variant.id;
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('saved', v_count);
end $$;

-- fn_set_cod_collected: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_set_cod_collected(p_order_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_order orders%rowtype;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('orders.edit') or auth.uid() is null then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_order.payment_method <> 'cod' then
    return jsonb_build_object('ok', false, 'reason', 'not_cod');
  end if;
  if v_order.payment_status = 'cod_collected' then
    return jsonb_build_object('ok', false, 'reason', 'already_collected');
  end if;
  perform 1 from public.orders where id = p_order_id for update;
  if exists (select 1 from public.orders where id = p_order_id and payment_status = 'cod_collected') then
    return jsonb_build_object('ok', false, 'reason', 'already_collected');
  end if;
  perform 1 from public.order_vendor_groups where order_id = p_order_id for update;
  if not exists (select 1 from public.order_vendor_groups where order_id = p_order_id)
    or exists (select 1 from public.order_vendor_groups where order_id = p_order_id and status is distinct from 'delivered') then
    return jsonb_build_object('ok', false, 'reason', 'not_delivered');
  end if;
  update public.orders set payment_status = 'cod_collected', updated_at = now()
    where id = p_order_id;
  insert into public.order_status_history (order_id, status, note, actor)
  values (p_order_id, v_order.status, 'cod_collected', auth.uid());
  return jsonb_build_object('ok', true);
end $$;

-- fn_set_preferred_locale: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_set_preferred_locale(p_locale text) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null or p_locale not in ('ar','en') then return false; end if;
  update public.profiles set locale=p_locale where id=auth.uid() and locale is distinct from p_locale;
  return exists(select 1 from public.profiles where id=auth.uid());
end $$;

-- fn_submit_product: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_submit_product(p_product_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user    uuid := auth.uid();
  v_product public.products%rowtype;
  v_vendor  public.vendors%rowtype;
  v_config  jsonb := public.fn_vendor_config();
  v_target  text;
  v_missing text[] := '{}'::text[];
  v_attr    record;
  v_is_leaf boolean;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  select * into v_product from public.products where id = p_product_id;
  if v_product.id is null then
    raise exception 'product not found';
  end if;
  select * into v_vendor from public.vendors where id = v_product.vendor_id;
  if v_vendor.owner_id is distinct from v_user then
    raise exception 'not allowed: not your product' using errcode = '42501';
  end if;
  if v_product.rejected_final then
    raise exception 'product_rejected_final: this product was rejected permanently' using errcode = 'P0001';
  end if;
  -- draft / returned / under review / live: sending always starts a fresh review
  if v_product.status not in ('draft', 'rejected', 'pending', 'approved') then
    raise exception 'product is not submittable in status %', v_product.status;
  end if;

  -- selling gate (grace expiry / suspension blocks publish at API level)
  if not public.vendor_can_sell(v_vendor.id) then
    raise exception 'selling is blocked for this store (% / %)', v_vendor.status, v_vendor.verification_status
      using errcode = 'P0001';
  end if;

  -- completeness validation
  if coalesce(v_product.name_ar, '') = '' or coalesce(v_product.name_en, '') = '' then
    v_missing := array_append(v_missing, ('name')::text);
  end if;
  if v_product.leaf_category_id is null then
    v_missing := array_append(v_missing, ('category')::text);
  else
    select not exists (
      select 1 from public.categories c where c.parent_id = v_product.leaf_category_id and c.deleted_at is null
    ) into v_is_leaf;
    if not coalesce(v_is_leaf, false) then
      raise exception 'category must be a leaf category';
    end if;
  end if;
  if not exists (select 1 from public.product_media where product_id = v_product.id) then
    v_missing := array_append(v_missing, ('media')::text);
  end if;
  if not exists (
    select 1 from public.variants
    where product_id = v_product.id and deleted_at is null
      and sku is not null and price_piastres is not null and price_piastres > 0
  ) then
    v_missing := array_append(v_missing, ('variants')::text);
  end if;
  if exists (
    select 1 from public.variants
    where product_id = v_product.id and deleted_at is null
      and (sku is null or price_piastres is null or price_piastres <= 0)
  ) then
    v_missing := array_append(v_missing, ('variants_incomplete')::text);
  end if;
  for v_attr in
    select ad.code from public.attribute_defs ad
    where (ad.is_required or exists (select 1 from public.category_attributes ca_req
              where ca_req.attribute_id = ad.id and ca_req.category_id = v_product.leaf_category_id and ca_req.is_required))
        and ad.deleted_at is null
      and not ad.is_variant_axis -- axis attrs live in the variant combos
      and public.fn_attr_in_template(ad.id, v_product.leaf_category_id)
      and not exists (
        select 1 from public.product_attribute_values pav
        where pav.product_id = v_product.id and pav.attribute_id = ad.id
      )
  loop
    v_missing := array_append(v_missing, (('attribute:' || v_attr.code))::text);
  end loop;
  if array_length(v_missing, 1) > 0 then
    raise exception 'product is incomplete: %', array_to_string(v_missing, ', ');
  end if;

  if coalesce(v_config ->> 'review_required', 'true') = 'true' then
    v_target := 'pending';
  else
    v_target := 'approved';
  end if;

  update public.products set
    status = v_target,
    rejection_reason = null,
    submitted_at = now(),
    published_at = case when v_target = 'approved' then now() else null end
  where id = v_product.id
  returning * into v_product;

  if v_target = 'pending' then
    perform public.fn_notify(a.id, 'product.pending', jsonb_build_object(
      'product_id', v_product.id, 'name_ar', v_product.name_ar, 'name_en', v_product.name_en,
      'vendor', v_vendor.store_name_ar
    ))
    from public.profiles a where a.role = 'admin';
  end if;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, 'product.submit', 'products', v_product.id::text, jsonb_build_object('status', v_target));

  return jsonb_build_object('status', v_target);
end $$;

-- fn_submit_review: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_submit_review(p_order_item_id uuid, p_rating numeric, p_title text, p_body text, p_media jsonb DEFAULT '[]'::jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_oi order_items%rowtype;
  v_rating numeric;
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  select * into v_oi from public.order_items where id = p_order_item_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if not exists (select 1 from public.orders o
                 where o.id = v_oi.order_id and o.user_id = v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if not exists (select 1 from public.orders o
                 where o.id = v_oi.order_id and o.delivered_at is not null) then
    return jsonb_build_object('ok', false, 'reason', 'not_delivered');
  end if;
  if exists (select 1 from public.reviews rw where rw.order_item_id = p_order_item_id) then
    return jsonb_build_object('ok', false, 'reason', 'already_reviewed');
  end if;
  if p_rating is null or p_rating < 0.5 or p_rating > 5 then
    return jsonb_build_object('ok', false, 'reason', 'bad_rating');
  end if;
  if not public.fn_review_media_ok(p_media, v_uid) then
    return jsonb_build_object('ok', false, 'reason', 'bad_media');
  end if;
  v_rating := round(p_rating * 2) / 2;
  insert into public.reviews (product_id, vendor_id, customer_id, order_item_id,
      rating, title, body, status, media)
  values (v_oi.product_id, v_oi.vendor_id, v_uid, p_order_item_id, v_rating,
      left(coalesce(p_title, ''), 200), left(coalesce(p_body, ''), 2000), 'pending',
      coalesce(p_media, '[]'::jsonb));
  return jsonb_build_object('ok', true);
end $$;

-- fn_update_group_status: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_update_group_status(p_group_id uuid, p_status text, p_note text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid uuid := auth.uid();
  v_group order_vendor_groups%rowtype;
  v_order orders%rowtype;
  r record;
  v_vendor_is_actor boolean := false;
  v_all_delivered boolean;
  v_all_cancelled boolean;
  v_pickup jsonb;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  perform 1 from public.orders where id=(select order_id from public.order_vendor_groups where id=p_group_id) for update;
  select * into v_group from public.order_vendor_groups where id = p_group_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  select * into v_order from public.orders where id = v_group.order_id;
  v_vendor_is_actor := public.own_vendor_id() is not null and coalesce(public.own_vendor_id() = v_group.vendor_id, false);
  if not (public.has_permission('orders.edit') or coalesce(v_vendor_is_actor, false)) then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_status not in ('preparing','handed_to_carrier','out_for_delivery','delivered','cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  if v_vendor_is_actor and not public.has_permission('orders.edit') then
    -- the vendor walks the allowed fulfillment ladder only (phase 06)
    if v_group.shipping_mode = 'vendor' and v_group.vendor_ship_status in ('pending_admin','not_required','rejected')
       and p_status in ('handed_to_carrier','out_for_delivery','delivered') then
      return jsonb_build_object('ok', false, 'reason',
        case when v_group.vendor_ship_status = 'pending_admin' then 'awaiting_admin_approval' else 'vendor_ship_not_approved' end);
    end if;
    if p_status = 'cancelled' then
      return jsonb_build_object('ok', false, 'reason', 'forbidden');
    end if;
    if not (
      (v_group.status = 'pending' and p_status = 'preparing')
      or (v_group.status = 'preparing' and p_status = 'handed_to_carrier')
      or (v_group.status = 'handed_to_carrier' and p_status = 'out_for_delivery')
      or (v_group.status = 'out_for_delivery' and p_status = 'delivered')
    ) then
      return jsonb_build_object('ok', false, 'reason', 'invalid_transition',
        'from', v_group.status, 'to', p_status);
    end if;
  end if;
  if v_group.status in ('delivered', 'cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'group_closed');
  end if;
  if p_status <> 'cancelled' and v_order.status = 'pending_payment' then
    return jsonb_build_object('ok', false, 'reason', 'payment_pending');
  end if;
  if p_status = 'cancelled' and not public.has_permission('orders.edit') then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  if p_status = 'cancelled' and coalesce(trim(p_note), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'reason_required');
  end if;

  update public.order_vendor_groups set
    status = p_status,
    shipped_at = case when p_status = 'handed_to_carrier' then now() else shipped_at end,
    delivered_at = case when p_status = 'delivered' then now() else delivered_at end,
    cancelled_at = case when p_status = 'cancelled' then now() else cancelled_at end,
    cancel_reason = case when p_status = 'cancelled' then left(trim(coalesce(p_note, '')), 500) else cancel_reason end
    where id = p_group_id;

  insert into public.order_status_history (order_id, group_id, status, note, actor)
  values (v_order.id, p_group_id, p_status, left(coalesce(p_note, ''), 500), v_uid);

  -- pickup fee exactly once at ship time (any actor; idempotent)
  if p_status = 'handed_to_carrier' then
    v_pickup := public.fn_post_pickup_fee(p_group_id);
    if not coalesce((v_pickup->>'ok')::boolean, false) then
      return jsonb_build_object('ok', false, 'reason', 'pickup_failed', 'detail', v_pickup->>'reason');
    end if;
  end if;

  -- earnings (pending) post when the group is delivered
  if p_status = 'delivered' then
    perform public.fn_post_earnings(p_group_id);
  end if;

  if p_status = 'cancelled' then
    -- group cancellation restores its stock (US-09: other groups continue)
    for r in select variant_id, qty from public.order_items where group_id = p_group_id loop
      update public.variants set stock = stock + r.qty where id = r.variant_id;
    end loop;
  end if;

  select bool_and(g.status = 'delivered'), bool_and(g.status = 'cancelled')
    into v_all_delivered, v_all_cancelled
    from public.order_vendor_groups g where g.order_id = v_order.id;

  if v_all_delivered then
    update public.orders set status = 'completed', delivered_at = coalesce(delivered_at, now()), updated_at = now()
      where id = v_order.id and status <> 'completed';
    update public.orders set delivered_at = now() where id = v_order.id and delivered_at is null;
    -- customer notification (bilingual payload, F-17 shape)
    perform public.fn_notify(v_order.user_id, 'order_completed', jsonb_build_object(
      'ar', jsonb_build_object('title', 'تم تسليم طلبك', 'body', 'طلب ' || v_order.number || ' اكتمل — نشكرك!'),
      'en', jsonb_build_object('title', 'Order delivered', 'body', 'Order ' || v_order.number || ' is complete — thank you!'),
      'link', '/ar/account/orders/' || v_order.number));
  elsif v_all_cancelled then
    update public.orders set status = 'cancelled', cancelled_at = now(), updated_at = now()
      where id = v_order.id;
  end if;

  if p_status = 'delivered' then
    perform public.fn_notify(v_order.user_id, 'order_delivered', jsonb_build_object(
      'ar', jsonb_build_object('title', 'تم التسليم', 'body', 'تم تسليم جزء من طلب ' || v_order.number),
      'en', jsonb_build_object('title', 'Delivered', 'body', 'Part of your order ' || v_order.number || ' was delivered'),
      'link', '/ar/account/orders/' || v_order.number));
  end if;

  return jsonb_build_object('ok', true);
end $$;

-- fn_vendor_add_color: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_add_color(p_hex text, p_label_ar text, p_label_en text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_user uuid := auth.uid();
  v_attr uuid;
  v_hex text := upper(trim(coalesce(p_hex, '')));
  v_ar text := left(trim(coalesce(p_label_ar, '')), 40);
  v_en text := left(trim(coalesce(nullif(p_label_en, ''), p_label_ar, '')), 40);
  v_row public.attribute_options%rowtype;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if not (public.is_admin() or exists (select 1 from public.store_members m where m.user_id = v_user)
          or exists (select 1 from public.vendors v where v.owner_id = v_user)) then
    raise exception 'not allowed: sellers only' using errcode = '42501';
  end if;
  if v_hex !~ '^#[0-9A-F]{6}$' then raise exception 'bad_hex'; end if;
  if length(v_ar) < 2 then raise exception 'name_required'; end if;
  select id into v_attr from public.attribute_defs where code = 'color';

  select * into v_row from public.attribute_options
   where attribute_id = v_attr and deleted_at is null and upper(color_hex) = v_hex
   order by is_custom, sort limit 1;
  if v_row.id is null then
    -- a seller can't flood the catalogue: 30 custom colours per account
    if (select count(*) from public.attribute_options where created_by = v_user and is_custom) >= 30 then
      raise exception 'too_many_colors';
    end if;
    insert into public.attribute_options (attribute_id, code, label_ar, label_en, color_hex, sort, is_custom, created_by)
    values (v_attr, 'c_' || lower(substr(v_hex, 2)), v_ar, v_en, v_hex, 1000, true, v_user)
    on conflict (attribute_id, code) do update set deleted_at = null
    returning * into v_row;
  end if;
  return jsonb_build_object('id', v_row.id, 'code', v_row.code, 'label_ar', v_row.label_ar,
                            'label_en', v_row.label_en, 'color_hex', v_row.color_hex);
end $_$;

-- fn_vendor_autosave: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_autosave(p_step smallint, p_data jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user   uuid := auth.uid();
  v_vendor public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  if p_step not between 1 and 6 then
    raise exception 'invalid onboarding step';
  end if;

  select * into v_vendor from public.vendors where owner_id = v_user;
  if v_vendor.id is null then
    -- first autosave creates the draft store (still role=customer until submit)
    if coalesce(p_data ->> 'store_name_ar', '') = '' then
      p_data := p_data || jsonb_build_object('store_name_ar', 'متجر ' || coalesce(p_data ->> 'first_name', ''));
    end if;
    insert into public.vendors (owner_id, slug, store_name_ar, store_name_en, status, onboarding_step)
    values (v_user,
            public.fn_vendor_slug(p_data ->> 'slug'),
            coalesce(p_data ->> 'store_name_ar', ''),
            coalesce(p_data ->> 'store_name_en', ''),
            'draft', p_step)
    returning * into v_vendor;
  end if;

  if v_vendor.status not in ('draft', 'pending', 'rejected') then
    raise exception 'onboarding is locked for stores in status %', v_vendor.status;
  end if;

  update public.vendors set
    slug = case when p_data ? 'slug' and coalesce(p_data ->> 'slug', '') <> '' then public.fn_vendor_slug(p_data ->> 'slug') else v_vendor.slug end,
    store_name_ar = coalesce(nullif(p_data ->> 'store_name_ar', ''), v_vendor.store_name_ar),
    store_name_en = coalesce(nullif(p_data ->> 'store_name_en', ''), v_vendor.store_name_en),
    short_desc_ar = coalesce(p_data ->> 'short_desc_ar', v_vendor.short_desc_ar),
    short_desc_en = coalesce(p_data ->> 'short_desc_en', v_vendor.short_desc_en),
    welcome_msg_ar = coalesce(p_data ->> 'welcome_msg_ar', v_vendor.welcome_msg_ar),
    welcome_msg_en = coalesce(p_data ->> 'welcome_msg_en', v_vendor.welcome_msg_en),
    logo_path = coalesce(nullif(p_data ->> 'logo_path', ''), v_vendor.logo_path),
    banner_path = coalesce(nullif(p_data ->> 'banner_path', ''), v_vendor.banner_path),
    category_ids = case
      when p_data ? 'category_ids'
      then (select coalesce(array_agg(value::uuid), '{}'::uuid[]) from jsonb_array_elements_text(p_data -> 'category_ids') value)
      else v_vendor.category_ids end,
    first_name = coalesce(p_data ->> 'first_name', v_vendor.first_name),
    last_name = coalesce(p_data ->> 'last_name', v_vendor.last_name),
    phone = coalesce(nullif(p_data ->> 'phone', ''), v_vendor.phone),
    governorate_id = coalesce((p_data ->> 'governorate_id')::smallint, v_vendor.governorate_id),
    area_id = coalesce((p_data ->> 'area_id')::bigint, v_vendor.area_id),
    address1 = coalesce(p_data ->> 'address1', v_vendor.address1),
    address2 = coalesce(p_data ->> 'address2', v_vendor.address2),
    postal_code = coalesce(p_data ->> 'postal_code', v_vendor.postal_code),
    socials = case when p_data ? 'socials' then coalesce(p_data -> 'socials', '{}'::jsonb) else v_vendor.socials end,
    onboarding_step = greatest(p_step, 1)
  where id = v_vendor.id
  returning * into v_vendor;

  return jsonb_build_object('vendor_id', v_vendor.id, 'step', v_vendor.onboarding_step, 'slug', v_vendor.slug);
end $$;

-- fn_vendor_cancel_ad_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_cancel_ad_order(p_number text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  update public.ad_orders set status = 'cancelled'
   where number = p_number and vendor_id = public.own_vendor_id() and status = 'pending_payment';
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_cancellable'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- fn_vendor_cancel_packaging_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_cancel_packaging_order(p_order_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_order public.packaging_orders%rowtype;
begin
  perform public.fn_assert_active_actor();
  select * into v_order from public.packaging_orders where id = p_order_id for update;
  if not found or v_order.vendor_id is distinct from public.own_vendor_id() then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if v_order.status <> 'pending_payment' or v_order.paid_piastres > 0 then
    return jsonb_build_object('ok', false, 'reason', 'not_cancellable');
  end if;
  update public.packaging_orders set status = 'cancelled', cancelled_at = now(), cancel_reason = 'cancelled_by_seller', updated_at = now()
   where id = p_order_id;
  perform public.fn_packaging_restock(p_order_id);
  perform public.fn_packaging_event(p_order_id, null, 'cancelled', 'Cancelled by the seller before payment');
  return jsonb_build_object('ok', true);
end $$;

-- fn_vendor_cancel_service_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_cancel_service_order(p_number text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_order public.service_orders%rowtype;
begin
  perform public.fn_assert_active_actor();
  update public.service_orders set status = 'cancelled', updated_at = now()
   where number = p_number and vendor_id = public.own_vendor_id() and status in ('pending_payment', 'awaiting_quote')
  returning * into v_order;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_cancellable'); end if;
  perform public.fn_service_event(v_order.id, 'cancelled');
  return jsonb_build_object('ok', true);
end $$;

-- fn_vendor_cancel_store_change: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_cancel_store_change() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  update public.vendor_change_requests r set status = 'cancelled', reviewed_at = now()
   from public.vendors v
   where v.id = r.vendor_id and v.owner_id = auth.uid() and r.status = 'pending';
  return jsonb_build_object('ok', true);
end $$;

-- fn_vendor_event_opt: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_event_opt(p_event_id uuid, p_status text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_vendor uuid := public.own_vendor_id();
  v_event  public.events;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_vendor is null then
    return jsonb_build_object('ok', false, 'reason', 'no_vendor');
  end if;
  if p_status not in ('accepted', 'refused') then
    return jsonb_build_object('ok', false, 'reason', 'bad_status');
  end if;
  select * into v_event from public.events where id = p_event_id;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  -- No changing your mind after the event ended.
  if v_event.ends_at is not null and v_event.ends_at < now() then
    return jsonb_build_object('ok', false, 'reason', 'event_ended');
  end if;

  -- event_vendors has no responded_at column; the audit row below records when.
  insert into public.event_vendors (event_id, vendor_id, status)
  values (p_event_id, v_vendor, p_status)
  on conflict (event_id, vendor_id)
  do update set status = excluded.status;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (auth.uid(), 'vendor.event.' || p_status, 'event_vendors',
          p_event_id::text, jsonb_build_object('vendor_id', v_vendor, 'status', p_status));

  return jsonb_build_object('ok', true, 'status', p_status);
end $$;

-- fn_vendor_mark_service_card: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_mark_service_card(p_number text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  update public.service_orders set payment_method = 'card', updated_at = now()
   where number = p_number and vendor_id = public.own_vendor_id() and status = 'pending_payment';
  return jsonb_build_object('ok', found);
end $$;

-- fn_vendor_onboard: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_onboard(p_data jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user        uuid := auth.uid();
  v_vendor      public.vendors%rowtype;
  v_config      jsonb := public.fn_vendor_config();
  v_new_status  text;
  v_exists      boolean;
  v_cat         uuid;
  v_area_ok     boolean;
  v_grace       interval;
  v_admins      uuid[];
begin
  perform public.fn_assert_active_actor();
  -- vendor_fixes_20261128: only the national ID blocks initial submission.
  if not exists (
    select 1 from public.vendor_documents d join public.vendors v on v.id = d.vendor_id
    where v.owner_id = auth.uid() and d.type = 'national_id'
  ) then raise exception 'national_id_required'; end if;

  if v_user is null then
    raise exception 'not allowed: caller is not authenticated' using errcode = '42501';
  end if;
  if coalesce(v_config ->> 'registration_enabled', 'true') <> 'true' then
    raise exception 'vendor registration is disabled';
  end if;

  -- required server-side validation (V-03/V-04/V-08)
  if coalesce(p_data ->> 'store_name_ar', '') = '' or coalesce(p_data ->> 'store_name_en', '') = '' then
    raise exception 'store name (ar+en) is required';
  end if;
  if jsonb_array_length(coalesce(p_data -> 'category_ids', '[]'::jsonb)) = 0 then
    raise exception 'at least one store category is required';
  end if;
  for v_cat in select jsonb_array_elements_text(p_data -> 'category_ids')::uuid loop
    if not exists (select 1 from public.categories c where c.id = v_cat and c.is_active and c.deleted_at is null) then
      raise exception 'invalid store category %', v_cat;
    end if;
  end loop;
  if coalesce(p_data ->> 'governorate_id', '') = '' or coalesce(p_data ->> 'area_id', '') = '' then
    raise exception 'governorate and area are required';
  end if;
  select exists (
    select 1 from public.areas
    where id = (p_data ->> 'area_id')::bigint
      and governorate_id = (p_data ->> 'governorate_id')::smallint
  ) into v_area_ok;
  if not v_area_ok then
    raise exception 'area does not belong to the selected governorate';
  end if;
  if coalesce(p_data ->> 'terms_version', '') <> coalesce(v_config ->> 'terms_version', '1.0')
     or coalesce(p_data ->> 'terms_signature', '') = '' then
    raise exception 'terms acceptance with typed signature is required';
  end if;

  select * into v_vendor from public.vendors where owner_id = v_user for update;
  if v_vendor.id is null or v_vendor.status not in ('draft', 'pending', 'rejected') then
    raise exception 'onboarding_locked' using errcode = '42501';
  end if;
  v_exists := v_vendor.id is not null;
  if not v_exists or not exists (select 1 from public.vendor_documents d where d.vendor_id = v_vendor.id and d.type = 'national_id') then
    raise exception 'national_id_required';
  end if;

  -- one store per user (belt over the unique index: friendly error)
  if not v_exists then
    v_new_status := case when v_config ->> 'onboarding_mode' = 'direct' then 'active' else 'pending' end;
    insert into public.vendors (
      owner_id, slug, store_name_ar, store_name_en, short_desc_ar, short_desc_en,
      welcome_msg_ar, welcome_msg_en, logo_path, banner_path, category_ids,
      first_name, last_name, phone, governorate_id, area_id, address1, address2, postal_code, socials,
      status, submitted_at, terms_version, terms_accepted_at, terms_signature, onboarding_step, level_id
    ) values (
      v_user,
      public.fn_vendor_slug(p_data ->> 'slug'),
      p_data ->> 'store_name_ar', p_data ->> 'store_name_en',
      coalesce(p_data ->> 'short_desc_ar', ''), coalesce(p_data ->> 'short_desc_en', ''),
      coalesce(p_data ->> 'welcome_msg_ar', ''), coalesce(p_data ->> 'welcome_msg_en', ''),
      nullif(p_data ->> 'logo_path', ''), nullif(p_data ->> 'banner_path', ''),
      (select coalesce(array_agg(value::uuid), '{}'::uuid[]) from jsonb_array_elements_text(p_data -> 'category_ids') value),
      coalesce(p_data ->> 'first_name', ''), coalesce(p_data ->> 'last_name', ''),
      nullif(p_data ->> 'phone', ''),
      (p_data ->> 'governorate_id')::smallint, (p_data ->> 'area_id')::bigint,
      coalesce(p_data ->> 'address1', ''), coalesce(p_data ->> 'address2', ''),
      coalesce(p_data ->> 'postal_code', ''), coalesce(p_data -> 'socials', '{}'::jsonb),
      v_new_status, now(),
      p_data ->> 'terms_version', now(), p_data ->> 'terms_signature',
      5,
      (select id from public.vendor_levels where min_successful_orders = 0 order by sort limit 1)
    ) returning * into v_vendor;
  else
    -- resubmit / re-save: only draft & rejected may (re)enter the approval flow
    if v_vendor.status in ('draft', 'rejected') then
      v_new_status := case when v_config ->> 'onboarding_mode' = 'direct' then 'active' else 'pending' end;
    elsif v_vendor.status = 'pending' then
      v_new_status := 'pending';
    else
      v_new_status := v_vendor.status; -- active/suspended: profile edit only
    end if;
    update public.vendors set
      slug = case when p_data ? 'slug' and coalesce(p_data ->> 'slug', '') <> '' then public.fn_vendor_slug(p_data ->> 'slug') else v_vendor.slug end,
      store_name_ar = p_data ->> 'store_name_ar',
      store_name_en = p_data ->> 'store_name_en',
      short_desc_ar = coalesce(p_data ->> 'short_desc_ar', ''),
      short_desc_en = coalesce(p_data ->> 'short_desc_en', ''),
      welcome_msg_ar = coalesce(p_data ->> 'welcome_msg_ar', ''),
      welcome_msg_en = coalesce(p_data ->> 'welcome_msg_en', ''),
      logo_path = nullif(p_data ->> 'logo_path', ''),
      banner_path = nullif(p_data ->> 'banner_path', ''),
      category_ids = (select coalesce(array_agg(value::uuid), '{}'::uuid[]) from jsonb_array_elements_text(p_data -> 'category_ids') value),
      first_name = coalesce(p_data ->> 'first_name', ''),
      last_name = coalesce(p_data ->> 'last_name', ''),
      phone = nullif(p_data ->> 'phone', ''),
      governorate_id = (p_data ->> 'governorate_id')::smallint,
      area_id = (p_data ->> 'area_id')::bigint,
      address1 = coalesce(p_data ->> 'address1', ''),
      address2 = coalesce(p_data ->> 'address2', ''),
      postal_code = coalesce(p_data ->> 'postal_code', ''),
      socials = coalesce(p_data -> 'socials', '{}'::jsonb),
      status = v_new_status,
      rejection_reason = case when v_vendor.status = 'rejected' then null else v_vendor.rejection_reason end,
      submitted_at = case when v_vendor.status in ('draft', 'rejected') then now() else v_vendor.submitted_at end,
      terms_version = p_data ->> 'terms_version',
      terms_accepted_at = now(),
      terms_signature = p_data ->> 'terms_signature',
      onboarding_step = 5
    where id = v_vendor.id
    returning * into v_vendor;
  end if;

  -- owner membership (idempotent)
  insert into public.store_members (vendor_id, user_id, role)
  values (v_vendor.id, v_user, 'owner')
  on conflict (vendor_id, user_id) do update set role = 'owner';

  -- grace clock starts at first submission while unverified
  if v_vendor.verification_status = 'unverified' and v_vendor.grace_until is null then
    v_grace := make_interval(
      months => case when v_config ->> 'grace_unit' = 'months' then greatest((v_config ->> 'grace_value')::int, 1) else 0 end,
      days   => case when v_config ->> 'grace_unit' = 'days' then greatest((v_config ->> 'grace_value')::int, 1) else 0 end,
      hours  => case when v_config ->> 'grace_unit' = 'hours' then greatest((v_config ->> 'grace_value')::int, 1) else 0 end
    );
    update public.vendors set grace_until = now() + v_grace where id = v_vendor.id
      returning grace_until into v_vendor.grace_until;
  end if;

  -- promote the account to vendor
  update public.profiles set role = 'vendor' where id = v_user and role = 'customer';

  -- notify admins (new vendor / resubmission)
  select array_agg(p.id) into v_admins from public.profiles p where p.role = 'admin';
  for i in 1..coalesce(cardinality(v_admins), 0) loop
    perform public.fn_notify(v_admins[i], 'vendor.submitted', jsonb_build_object(
      'vendor_id', v_vendor.id,
      'store_name_ar', v_vendor.store_name_ar,
      'store_name_en', v_vendor.store_name_en,
      'status', v_new_status
    ));
  end loop;

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, 'vendor.onboard', 'vendors', v_vendor.id::text,
          jsonb_build_object('status', v_new_status, 'slug', v_vendor.slug));

  return jsonb_build_object(
    'vendor_id', v_vendor.id,
    'slug', v_vendor.slug,
    'status', v_new_status,
    'grace_until', v_vendor.grace_until
  );
end $$;

-- fn_vendor_pay_service_wallet: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_pay_service_wallet(p_number text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_order public.service_orders%rowtype;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_order from public.service_orders where number = p_number and vendor_id = public.own_vendor_id() for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_order.status <> 'pending_payment' then return jsonb_build_object('ok', false, 'reason', 'not_awaiting_payment'); end if;
  v_order := public.fn_service_take_wallet(v_order);
  return jsonb_build_object('ok', true, 'number', v_order.number, 'status', v_order.status);
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
end $$;

-- fn_vendor_place_ad_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_place_ad_order(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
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

  -- every slot of every item filled with what that placement needs
  for v_item in select * from jsonb_array_elements(v_pkg.items) loop
    select * into v_place from public.ad_placements where code = v_item->>'placement';
    if not found then return jsonb_build_object('ok', false, 'reason', 'bad_package'); end if;
    select count(*) into v_n from jsonb_array_elements(v_assign) a where a->>'placement' = v_place.code;
    if v_place.kind <> 'service' and v_n <> coalesce((v_item->>'count')::int, 1) then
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
end $$;

-- fn_vendor_place_packaging_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_place_packaging_order(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_vendor public.vendors%rowtype;
  v_cfg jsonb := public.fn_packaging_settings();
  v_key uuid := nullif(p_payload->>'attempt_key', '')::uuid;
  v_plan text := coalesce(p_payload->>'plan', 'full');
  v_method text := coalesce(p_payload->>'method', 'card');
  v_existing public.packaging_orders%rowtype;
  v_line record; v_item public.packaging_items%rowtype;
  v_base int; v_price int; v_sub int := 0; v_ship int; v_total int; v_deposit int := 0;
  v_order public.packaging_orders%rowtype;
  v_gov text; v_area text;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_vendor from public.vendors where id = public.own_vendor_id();
  if v_vendor.id is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_vendor.status <> 'active' then return jsonb_build_object('ok', false, 'reason', 'store_not_active'); end if;
  if v_key is null then return jsonb_build_object('ok', false, 'reason', 'attempt_key_required'); end if;
  select * into v_existing from public.packaging_orders where attempt_key = v_key;
  if found then
    if v_existing.vendor_id <> v_vendor.id then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'id', v_existing.id, 'number', v_existing.number,
      'status', v_existing.status, 'due_now_piastres', public.fn_packaging_due_now(v_existing));
  end if;
  if v_plan not in ('full', 'split') or v_method not in ('card', 'cod', 'deferred') then
    return jsonb_build_object('ok', false, 'reason', 'bad_plan');
  end if;
  if v_plan = 'split' and v_method <> 'card' then return jsonb_build_object('ok', false, 'reason', 'split_requires_card'); end if;
  if v_plan = 'split' and not (v_cfg->>'split_enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'split_disabled'); end if;
  if v_method = 'cod' and not (v_cfg->>'cod_enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'cod_disabled'); end if;
  if v_method = 'deferred' and not (v_cfg->>'deferred_enabled')::boolean then return jsonb_build_object('ok', false, 'reason', 'deferred_disabled'); end if;
  if v_method = 'deferred' and v_plan <> 'full' then return jsonb_build_object('ok', false, 'reason', 'bad_plan'); end if;
  if v_method = 'deferred' and (select count(*) from public.packaging_balances b
                                   where b.vendor_id = v_vendor.id and b.status = 'open') >= greatest((v_cfg->>'max_open_balances')::int, 1) then
    return jsonb_build_object('ok', false, 'reason', 'open_balance_exists');
  end if;
  if v_plan = 'split' and (select count(*) from public.packaging_balances b
                            where b.vendor_id = v_vendor.id and b.status = 'open')
                          + (select count(*) from public.packaging_orders o
                              where o.vendor_id = v_vendor.id and o.payment_plan = 'split' and o.status = 'pending_payment')
                          >= (v_cfg->>'max_open_balances')::int then
    return jsonb_build_object('ok', false, 'reason', 'open_balance_exists');
  end if;
  if jsonb_array_length(coalesce(p_payload->'items', '[]'::jsonb)) = 0 then
    return jsonb_build_object('ok', false, 'reason', 'no_items');
  end if;

  select g.name_ar, a.name_ar into v_gov, v_area from public.governorates g
    left join public.areas a on a.id = v_vendor.area_id where g.id = v_vendor.governorate_id;
  select coalesce(shipping_fee_piastres, 0) into v_ship from public.governorates where id = v_vendor.governorate_id;
  v_ship := coalesce(v_ship, 0);

  insert into public.packaging_orders (number, attempt_key, vendor_id, created_by, status, payment_plan, payment_method,
      payment_status, subtotal_piastres, shipping_fee_piastres, total_piastres, ship_name, ship_phone, ship_address,
      governorate_id, area_id, notes)
  values ('PKG-' || to_char(now(), 'YY') || lpad(nextval('public.packaging_order_seq')::text, 6, '0'), v_key, v_vendor.id,
      auth.uid(), 'pending_payment', v_plan, v_method, 'unpaid', 1, v_ship, 1 + v_ship,
      trim(coalesce(v_vendor.first_name, '') || ' ' || coalesce(v_vendor.last_name, '')) || ' — ' || v_vendor.store_name_ar,
      v_vendor.phone, concat_ws('، ', nullif(v_vendor.address1, ''), nullif(v_vendor.address2, ''), v_area, v_gov),
      v_vendor.governorate_id, v_vendor.area_id, left(coalesce(p_payload->>'notes', ''), 500))
  returning * into v_order;

  for v_line in
    select (e->>'item_id')::uuid as item_id, coalesce(e->>'unit', 'piece') as unit, sum((e->>'qty')::int)::int as qty
      from jsonb_array_elements(p_payload->'items') e group by 1, 2 order by 1
  loop
    select * into v_item from public.packaging_items where id = v_line.item_id for update;
    if not found or not v_item.is_active or v_item.deleted_at is not null then
      raise exception 'item_unavailable' using errcode = 'P0001';
    end if;
    if v_line.qty is null or v_line.qty <= 0 then raise exception 'bad_qty' using errcode = 'P0001'; end if;
    if v_line.unit = 'meter' then
      if v_item.meter_price_piastres is null then raise exception 'bad_unit' using errcode = 'P0001'; end if;
      v_base := v_line.qty; v_price := v_item.meter_price_piastres;
    elsif v_line.unit = 'roll' and v_item.unit = 'roll' then
      if v_line.qty < v_item.min_qty or (v_item.max_qty is not null and v_line.qty > v_item.max_qty) then
        raise exception 'qty_out_of_range' using errcode = 'P0001';
      end if;
      v_base := v_line.qty * v_item.roll_length_m; v_price := v_item.price_piastres;
    elsif v_line.unit = 'piece' and v_item.unit = 'piece' then
      if v_line.qty < v_item.min_qty or (v_item.max_qty is not null and v_line.qty > v_item.max_qty) then
        raise exception 'qty_out_of_range' using errcode = 'P0001';
      end if;
      v_base := v_line.qty; v_price := v_item.price_piastres;
    else
      raise exception 'bad_unit' using errcode = 'P0001';
    end if;
    if v_base > v_item.stock_base then raise exception 'out_of_stock' using errcode = 'P0001'; end if;
    update public.packaging_items set stock_base = stock_base - v_base, updated_at = now() where id = v_item.id;
    insert into public.packaging_order_items (order_id, item_id, sku, name_ar, name_en, unit, qty, base_qty,
        unit_price_piastres, line_total_piastres)
    values (v_order.id, v_item.id, v_item.sku, v_item.name_ar, v_item.name_en, v_line.unit, v_line.qty, v_base,
        v_price, v_price * v_line.qty);
    v_sub := v_sub + v_price * v_line.qty;
  end loop;

  v_total := v_sub + v_ship;
  if v_plan = 'split' then v_deposit := ceil(v_total * (v_cfg->>'split_percent')::numeric / 100)::int; end if;
  update public.packaging_orders set subtotal_piastres = v_sub, total_piastres = v_total, deposit_piastres = v_deposit,
         status = case when v_method in ('cod', 'deferred') then 'confirmed' else 'pending_payment' end,
         payment_status = case when v_method = 'cod' then 'cod_pending' when v_method = 'deferred' then 'deferred' else 'unpaid' end,
         confirmed_at = case when v_method in ('cod', 'deferred') then now() else null end
   where id = v_order.id
  returning * into v_order;

  if v_method = 'deferred' then
    insert into public.packaging_balances (vendor_id, order_id, amount_piastres, original_piastres, note)
    values (v_vendor.id, v_order.id, v_total, v_total, 'deferred: collected from the first delivered order')
    on conflict (order_id) do nothing;
  end if;
  perform public.fn_packaging_event(v_order.id, null, 'placed', null,
    jsonb_build_object('plan', v_plan, 'method', v_method, 'total_piastres', v_total, 'deposit_piastres', v_deposit));
  perform public.fn_audit('packaging.order_placed', 'packaging_orders', v_order.id::text, null,
    jsonb_build_object('number', v_order.number, 'total_piastres', v_total, 'plan', v_plan, 'method', v_method));
  perform public.fn_packaging_notify_admins('packaging_order_admin', 'طلب تغليف جديد ' || v_order.number,
    'New packaging order ' || v_order.number, '/admin/packaging/orders/' || v_order.number);
  return jsonb_build_object('ok', true, 'id', v_order.id, 'number', v_order.number, 'status', v_order.status,
    'total_piastres', v_total, 'deposit_piastres', v_deposit, 'due_now_piastres', public.fn_packaging_due_now(v_order));
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
end $$;

-- fn_vendor_place_service_order: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_place_service_order(p_payload jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_vendor public.vendors%rowtype;
  v_key uuid := nullif(p_payload->>'attempt_key', '')::uuid;
  v_method text := coalesce(nullif(p_payload->>'method', ''), 'card');
  v_svc public.services%rowtype;
  v_existing public.service_orders%rowtype;
  v_qty int; v_amount int; v_products uuid[]; v_files text[]; v_order public.service_orders%rowtype;
  v_date date;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_vendor from public.vendors where id = public.own_vendor_id();
  if v_vendor.id is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if v_vendor.status in ('rejected', 'suspended') then return jsonb_build_object('ok', false, 'reason', 'store_not_active'); end if;
  if v_key is null then return jsonb_build_object('ok', false, 'reason', 'attempt_key_required'); end if;
  select * into v_existing from public.service_orders where attempt_key = v_key;
  if found then
    if v_existing.vendor_id <> v_vendor.id then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
    return jsonb_build_object('ok', true, 'idempotent', true, 'number', v_existing.number, 'status', v_existing.status,
      'amount_piastres', v_existing.amount_piastres, 'method', v_existing.payment_method);
  end if;
  select * into v_svc from public.services where id = nullif(p_payload->>'service_id', '')::uuid;
  if not found or not v_svc.is_active or v_svc.deleted_at is not null then return jsonb_build_object('ok', false, 'reason', 'service_unavailable'); end if;
  if v_svc.pricing <> 'quote' and v_method not in ('card', 'wallet') then return jsonb_build_object('ok', false, 'reason', 'bad_method'); end if;

  v_qty := case when v_svc.pricing = 'fixed' then 1 else coalesce(nullif(p_payload->>'quantity', '')::int, v_svc.min_qty) end;
  if v_qty < v_svc.min_qty or v_qty > v_svc.max_qty then return jsonb_build_object('ok', false, 'reason', 'bad_quantity'); end if;

  -- only the vendor's own products; reference images only from their own folder
  select coalesce(array_agg(p.id), '{}') into v_products from public.products p
   where p.id = any (coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p_payload->'product_ids', '[]'::jsonb)) x), '{}'))
     and p.vendor_id = v_vendor.id and p.deleted_at is null;
  select coalesce(array_agg(x), '{}') into v_files from jsonb_array_elements_text(coalesce(p_payload->'attachments', '[]'::jsonb)) x
   where x ~ ('^u/' || auth.uid()::text || '/[A-Za-z0-9._-]+$');
  if v_svc.upload_mode = 'work' then
    if coalesce(array_length(v_files, 1), 0) = 0 then return jsonb_build_object('ok', false, 'reason', 'files_required'); end if;
    if v_svc.pricing = 'per_unit' then v_qty := array_length(v_files, 1); end if;
    if v_qty < v_svc.min_qty or v_qty > v_svc.max_qty then return jsonb_build_object('ok', false, 'reason', 'bad_quantity'); end if;
  end if;
  if coalesce(array_length(v_files, 1), 0) > public.fn_service_upload_limit(v_svc, v_qty) then
    return jsonb_build_object('ok', false, 'reason', 'too_many_files');
  end if;
  begin v_date := nullif(p_payload->>'preferred_date', '')::date; exception when others then v_date := null; end;
  if v_date is not null and v_date < current_date then v_date := null; end if;

  v_amount := case v_svc.pricing when 'fixed' then v_svc.price_piastres when 'per_unit' then v_svc.price_piastres * v_qty else 0 end;
  insert into public.service_orders (number, attempt_key, vendor_id, service_id, service_snapshot, quantity, amount_piastres,
      payment_method, status, brief, product_ids, attachments, preferred_date, created_by)
  values ('SV-' || to_char(now(), 'YY') || lpad(nextval('public.service_order_seq')::text, 6, '0'), v_key, v_vendor.id, v_svc.id,
      to_jsonb(v_svc) - 'deleted_at' - 'created_at' - 'updated_at', v_qty, v_amount,
      case when v_svc.pricing = 'quote' then null else v_method end,
      case when v_svc.pricing = 'quote' then 'awaiting_quote' else 'pending_payment' end,
      left(coalesce(p_payload->>'brief', ''), 3000), v_products, v_files, v_date, auth.uid())
  returning * into v_order;
  perform public.fn_service_event(v_order.id, 'placed', null, jsonb_build_object('quantity', v_qty, 'amount_piastres', v_amount));

  if v_svc.pricing = 'quote' then
    perform public.fn_service_notify_admins(v_order, 'طلب عرض سعر لخدمة', 'Service quote request');
  elsif v_method = 'wallet' or v_amount = 0 then
    v_order := public.fn_service_take_wallet(v_order);
  end if;
  perform public.fn_audit('services.order_placed', 'service_orders', v_order.id::text, null,
    jsonb_build_object('number', v_order.number, 'amount_piastres', v_amount, 'method', v_order.payment_method));
  return jsonb_build_object('ok', true, 'number', v_order.number, 'status', v_order.status, 'amount_piastres', v_order.amount_piastres,
    'method', v_order.payment_method);
exception when sqlstate 'P0001' then
  return jsonb_build_object('ok', false, 'reason', sqlerrm);
end $_$;

-- fn_vendor_propose_brand: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_propose_brand(p_name_ar text, p_name_en text, p_category uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user   uuid := auth.uid();
  v_vendor uuid;
  v_ar     text := btrim(coalesce(p_name_ar, ''));
  v_en     text := btrim(coalesce(p_name_en, ''));
  v_cat    record;
  v_target uuid;
  v_exist  public.brands%rowtype;
  v_id     uuid := gen_random_uuid();
  v_suffix text;
  v_count  integer;
  v_admin  uuid;
begin
  perform public.fn_assert_active_actor();
  select id into v_vendor from public.vendors where owner_id = v_user;
  if v_vendor is null then
    raise exception 'not allowed: no store' using errcode = '42501';
  end if;
  if char_length(v_ar) < 2 or char_length(v_ar) > 60
     or char_length(v_en) < 2 or char_length(v_en) > 60 then
    return jsonb_build_object('ok', false, 'reason', 'bad_name');
  end if;

  select id, depth, path into v_cat
    from public.categories
   where id = p_category and is_active and deleted_at is null;
  if v_cat.id is null then
    return jsonb_build_object('ok', false, 'reason', 'bad_category');
  end if;
  -- brands link to sub-categories (depth 2); shallow categories link themselves
  v_target := case when v_cat.depth <= 2 then v_cat.id else split_part(v_cat.path, '/', 2)::uuid end;

  select * into v_exist
    from public.brands
   where deleted_at is null
     and (public.ar_norm(name_ar) = public.ar_norm(v_ar)
          or lower(btrim(name_en)) = lower(v_en))
   order by (is_active and review_status = 'approved') desc, proposed_at nulls last
   limit 1;

  if v_exist.id is not null then
    if v_exist.is_active and v_exist.review_status = 'approved' then
      -- the seller evidently sells it there: link it for next time
      insert into public.brand_categories (brand_id, category_id)
      values (v_exist.id, v_target)
      on conflict do nothing;
      return jsonb_build_object('ok', true, 'existing', true, 'id', v_exist.id,
                                'name_ar', v_exist.name_ar, 'name_en', v_exist.name_en,
                                'thumb_path', v_exist.thumb_path);
    elsif v_exist.review_status = 'pending' then
      insert into public.brand_categories (brand_id, category_id)
      values (v_exist.id, v_target)
      on conflict do nothing;
      return jsonb_build_object('ok', true, 'pending', true, 'id', v_exist.id,
                                'name_ar', v_exist.name_ar, 'name_en', v_exist.name_en);
    end if;
  end if;

  select count(*) into v_count
    from public.brands
   where review_status = 'pending' and proposed_vendor_id = v_vendor and deleted_at is null;
  if v_count >= 20 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;

  v_suffix := '-' || substr(replace(v_id::text, '-', ''), 1, 6);

  insert into public.brands (id, name_ar, name_en, slug_ar, slug_en, is_active,
                             review_status, proposed_by, proposed_vendor_id, proposed_at, sort)
  values (v_id, v_ar, v_en,
          regexp_replace(v_ar, '\s+', '-', 'g') || v_suffix,
          regexp_replace(lower(v_en), '[^a-z0-9]+', '-', 'g') || v_suffix,
          false, 'pending', v_user, v_vendor, now(), 0);
  insert into public.brand_categories (brand_id, category_id) values (v_id, v_target);

  insert into public.audit_logs (actor, action, entity, entity_id, after)
  values (v_user, 'brand.proposed', 'brands', v_id::text,
          jsonb_build_object('name_ar', v_ar, 'name_en', v_en, 'category_id', v_target));

  for v_admin in select id from public.profiles where role = 'admin' loop
    perform public.fn_notify(v_admin, 'brand.proposed',
      jsonb_build_object('brand_id', v_id, 'name_ar', v_ar, 'name_en', v_en));
  end loop;

  return jsonb_build_object('ok', true, 'pending', true, 'id', v_id, 'name_ar', v_ar, 'name_en', v_en);
end $$;

-- fn_vendor_reopen_product: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_reopen_product(p_product_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user uuid := auth.uid();
  v_product public.products%rowtype;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act
  perform public.fn_assert_my_store_operational();
  if v_user is null then raise exception 'not allowed' using errcode = '42501'; end if;
  select p.* into v_product from public.products p
   where p.id = p_product_id and p.deleted_at is null
     and (exists (select 1 from public.vendors v where v.id = p.vendor_id and v.owner_id = v_user)
          or exists (select 1 from public.store_members m where m.vendor_id = p.vendor_id and m.user_id = v_user));
  if v_product.id is null then raise exception 'not allowed: not your product' using errcode = '42501'; end if;
  if v_product.status not in ('approved', 'pending') then
    return jsonb_build_object('ok', false, 'reason', 'not_reopenable', 'status', v_product.status);
  end if;

  update public.products set status = 'draft', submitted_at = null, updated_at = now() where id = p_product_id;
  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
  values (v_user, 'product.reopened', 'products', p_product_id::text,
          jsonb_build_object('status', v_product.status),
          jsonb_build_object('status', 'draft', 'was_live', v_product.status = 'approved'));
  return jsonb_build_object('ok', true, 'from', v_product.status);
end $$;

-- fn_vendor_request_packaging_return: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_request_packaging_return(p_order_id uuid, p_items jsonb, p_reason text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  return public.fn_packaging_create_return(p_order_id, p_items, p_reason, 'vendor');
end $$;

-- fn_vendor_request_store_change: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_request_store_change(p_changes jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_vendor public.vendors%rowtype;
  v_old jsonb;
  v_changes jsonb := '{}'::jsonb;
  v_prev jsonb := '{}'::jsonb;
  f text;
  v_id uuid;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v_vendor from public.vendors where owner_id = auth.uid();
  if v_vendor.id is null then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then return jsonb_build_object('ok', false, 'reason', 'bad_payload'); end if;
  v_old := to_jsonb(v_vendor);
  foreach f in array public.fn_store_review_fields() loop
    if p_changes ? f and public.fn_norm_change(p_changes -> f) is distinct from public.fn_norm_change(v_old -> f) then
      v_changes := v_changes || jsonb_build_object(f, p_changes -> f);
      v_prev := v_prev || jsonb_build_object(f, v_old -> f);
    end if;
  end loop;
  if (v_changes ? 'store_name_ar' and btrim(coalesce(v_changes ->> 'store_name_ar', '')) = '')
     or (v_changes ? 'store_name_en' and btrim(coalesce(v_changes ->> 'store_name_en', '')) = '') then
    return jsonb_build_object('ok', false, 'reason', 'name_required');
  end if;

  update public.vendor_change_requests set status = 'cancelled', reviewed_at = now()
   where vendor_id = v_vendor.id and status = 'pending';
  if v_changes = '{}'::jsonb then
    return jsonb_build_object('ok', true, 'unchanged', true);
  end if;
  insert into public.vendor_change_requests (vendor_id, changes, previous, requested_by)
  values (v_vendor.id, v_changes, v_prev, auth.uid()) returning id into v_id;

  perform public.fn_notify(a.id, 'vendor.change_request', jsonb_build_object('vendor_id', v_vendor.id, 'store_name_ar', v_vendor.store_name_ar, 'request_id', v_id))
    from public.profiles a where a.role = 'admin';
  return jsonb_build_object('ok', true, 'request_id', v_id, 'fields', (select jsonb_agg(k) from jsonb_object_keys(v_changes) k));
end $$;

-- fn_vendor_resubmit_verification: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_resubmit_verification() RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v public.vendors%rowtype;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into v from public.vendors where owner_id = auth.uid();
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
  if v.verification_status not in ('unverified', 'needs_changes', 'rejected', 'grace_expired') then
    return jsonb_build_object('ok', false, 'reason', 'not_needed');
  end if;
  if exists (select 1 from public.vendor_documents where vendor_id = v.id and status = 'rejected') then
    return jsonb_build_object('ok', false, 'reason', 'rejected_documents_left');
  end if;
  update public.vendors set verification_status = 'submitted', verification_note = null where id = v.id;
  return jsonb_build_object('ok', true);
end
$$;

-- fn_vendor_service_feedback: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_service_feedback(p_number text, p_action text, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_order public.service_orders%rowtype;
begin
  perform public.fn_assert_active_actor();
  select * into v_order from public.service_orders where number = p_number and vendor_id = public.own_vendor_id() for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_order.status <> 'delivered' then return jsonb_build_object('ok', false, 'reason', 'not_delivered'); end if;
  if p_action = 'accept' then
    update public.service_orders set status = 'completed', completed_at = now(), updated_at = now() where id = v_order.id returning * into v_order;
    perform public.fn_service_event(v_order.id, 'completed', p_note);
  elsif p_action = 'revision' then
    if coalesce(trim(p_note), '') = '' then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
    update public.service_orders set status = 'in_progress', updated_at = now() where id = v_order.id returning * into v_order;
    perform public.fn_service_event(v_order.id, 'revision', p_note);
    perform public.fn_service_notify_admins(v_order, 'طلب تعديل على خدمة', 'Revision requested');
  else
    return jsonb_build_object('ok', false, 'reason', 'bad_action');
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- fn_vendor_set_featured: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_set_featured(p_product_id uuid, p_on boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_vendor uuid := public.own_vendor_id(); v_slots integer; v_used integer;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  if v_vendor is null then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  if not exists (select 1 from public.products where id = p_product_id and vendor_id = v_vendor
                 and status = 'approved' and deleted_at is null) then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if p_on then
    v_slots := public.fn_vendor_featured_slots(v_vendor);
    select count(*) into v_used from public.products
     where vendor_id = v_vendor and featured_by_vendor and id <> p_product_id;
    if v_used >= v_slots then
      return jsonb_build_object('ok', false, 'reason', 'no_featured_slots', 'slots', v_slots);
    end if;
  end if;
  update public.products set featured_by_vendor = p_on where id = p_product_id;
  return jsonb_build_object('ok', true);
end
$$;

-- fn_vendor_set_fulfillment: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_set_fulfillment(p_group_id uuid, p_status text, p_note text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_group order_vendor_groups%rowtype;
  v_order orders%rowtype;
  v_res jsonb;
begin
  perform public.fn_assert_active_actor();
  -- a suspended store can look but not act (enforced here, not only in the UI)
  perform public.fn_assert_my_store_operational();
  perform 1 from public.orders where id=(select order_id from public.order_vendor_groups where id=p_group_id) for update;
  select * into v_group from public.order_vendor_groups where id = p_group_id for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if v_group.vendor_id is distinct from public.own_vendor_id() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
  select * into v_order from public.orders where id = v_group.order_id;

  if v_group.status in ('delivered','cancelled') then
    return jsonb_build_object('ok', false, 'reason', 'group_closed');
  end if;
  if v_order.status = 'pending_payment' then
    return jsonb_build_object('ok', false, 'reason', 'payment_pending');
  end if;
  -- vendor shipping cannot ship before admin approval (VO-04)
  if v_group.shipping_mode = 'vendor'
     and v_group.vendor_ship_status in ('pending_admin','not_required','rejected')
     and p_status = 'handed_to_carrier' then
    if v_group.vendor_ship_status = 'pending_admin' then
      return jsonb_build_object('ok', false, 'reason', 'awaiting_admin_approval');
    end if;
    return jsonb_build_object('ok', false, 'reason', 'vendor_ship_not_approved');
  end if;

  -- allowed transitions (server-side table of truth)
  if not (
    (v_group.status = 'pending' and p_status = 'preparing')
    or (v_group.status = 'preparing' and p_status = 'handed_to_carrier')
    or (v_group.status = 'handed_to_carrier' and p_status = 'out_for_delivery')
  ) then
    return jsonb_build_object('ok', false, 'reason', 'invalid_transition',
      'from', v_group.status, 'to', p_status);
  end if;

  update public.order_vendor_groups
     set status = p_status,
         shipped_at = case when p_status = 'handed_to_carrier' then now() else shipped_at end
   where id = p_group_id;

  insert into public.order_status_history (order_id, group_id, status, note, actor)
  values (v_group.order_id, p_group_id, p_status, left(coalesce(p_note, ''), 500), auth.uid());

  -- pickup fee posts exactly at ship time (idempotent on retry)
  if p_status = 'handed_to_carrier' then
    v_res := public.fn_post_pickup_fee(p_group_id);
    if not coalesce((v_res->>'ok')::boolean, false) then
      return jsonb_build_object('ok', false, 'reason', 'pickup_failed', 'detail', v_res->>'reason');
    end if;
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- fn_vendor_set_team_listing: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_vendor_set_team_listing(p_listed boolean, p_hide_products boolean) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v public.vendors;
begin
  perform public.fn_assert_active_actor();
  select * into v from public.vendors where owner_id = auth.uid();
  if not found then return jsonb_build_object('ok', false, 'reason', 'no_store'); end if;
  if not public.fn_vendor_team_owned(v.owner_id) then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  update public.vendors
     set team_listed = coalesce(p_listed, false),
         team_products_hidden = coalesce(p_hide_products, false)
   where id = v.id;
  perform public.fn_audit('vendor.team_listing', 'vendors', v.id::text,
    jsonb_build_object('team_listed', v.team_listed, 'team_products_hidden', v.team_products_hidden),
    jsonb_build_object('team_listed', coalesce(p_listed, false), 'team_products_hidden', coalesce(p_hide_products, false)));
  return jsonb_build_object('ok', true);
end $$;

-- fn_wishlist_toggle: only the active-actor assertion is added to the current snapshot/fix body.
CREATE OR REPLACE FUNCTION public.fn_wishlist_toggle(p_product_id uuid) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare v_added boolean;
begin
  perform public.fn_assert_active_actor();
  if auth.uid() is null then
    raise exception 'not_authenticated' using errcode = '42501';
  end if;
  if not public.product_is_public(p_product_id) then
    raise exception 'product_unavailable' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.wishlist_items where user_id = auth.uid() and product_id = p_product_id) then
    delete from public.wishlist_items where user_id = auth.uid() and product_id = p_product_id;
    v_added := false;
  else
    insert into public.wishlist_items (user_id, product_id) values (auth.uid(), p_product_id)
      on conflict (user_id, product_id) do nothing;
    v_added := true;
  end if;
  return jsonb_build_object('added', v_added);
end $$;

commit;
