-- Owner 2026-12-06: staff must never delete merchants or products. Only administrators may.
-- 1) Archiving (soft-deleting) a product from the admin panel: administrators only (was products.edit).
-- 2) Deleting a user who owns a store (which removes the store): administrators only.
-- Bulk product delete (fn_admin_delete_products) is already administrator-only.
begin;

CREATE OR REPLACE FUNCTION public.fn_admin_archive_product(p_product_id uuid, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare v_before jsonb;
begin
  perform public.fn_assert_active_actor();
  if not public.is_admin() then return jsonb_build_object('ok', false, 'reason', 'forbidden'); end if;
  select to_jsonb(p) into v_before from public.products p where id = p_product_id;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  update public.products set deleted_at = now(), updated_at = now() where id = p_product_id;
  perform public.fn_audit('product.archived', 'products', p_product_id::text,
    jsonb_build_object('deleted_at', v_before->>'deleted_at'),
    jsonb_build_object('reason', p_reason, 'archived', true));
  return jsonb_build_object('ok', true);
end $function$;

CREATE OR REPLACE FUNCTION public.fn_admin_delete_user(p_user uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
  -- Staff never delete a merchant: deleting the owner's account removes the store.
  if v_vendor is not null and not public.is_admin() then
    return jsonb_build_object('ok', false, 'reason', 'forbidden');
  end if;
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
end $function$;

commit;
