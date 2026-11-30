begin;

-- M-03: totals are aggregated in SQL, over one UTC calendar-day window.
CREATE OR REPLACE FUNCTION public.fn_admin_financial_report(p_days integer DEFAULT 30) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE since_at timestamptz := date_trunc('day',now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' - (greatest(1,least(p_days,366))-1)*interval '1 day'; until_at timestamptz := now(); result jsonb;
BEGIN
 IF NOT public.has_permission('withdrawals.manage') OR NOT public.has_permission('orders.view') OR NOT public.is_admin() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 WITH sales AS (SELECT * FROM public.orders WHERE created_at>=since_at AND created_at<until_at AND payment_mode='live' AND status IN ('processing','completed') AND payment_status NOT IN ('refunded','partially_refunded')),
 ledger AS (SELECT wt.* FROM public.wallet_transactions wt LEFT JOIN public.orders o ON o.id=wt.order_id WHERE wt.created_at>=since_at AND wt.created_at<until_at AND (wt.order_id IS NULL OR o.payment_mode='live')),
 earned AS (SELECT coalesce(-sum(l.amount_piastres),0) commission FROM ledger l JOIN public.order_vendor_groups g ON g.id=l.group_id JOIN public.orders o ON o.id=g.order_id WHERE l.type='commission' AND g.status='delivered' AND o.status IN ('processing','completed') AND o.payment_mode='live' AND o.payment_status NOT IN ('refunded','partially_refunded')),
 daily AS (SELECT d::date AS day,coalesce(sum(s.total_piastres),0) sales,count(s.id) orders FROM generate_series(since_at,date_trunc('day',until_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC',interval '1 day') d LEFT JOIN sales s ON (s.created_at AT TIME ZONE 'UTC')::date=(d AT TIME ZONE 'UTC')::date GROUP BY d)
 SELECT jsonb_build_object('from',since_at,'to',until_at,'cards',jsonb_build_object(
 'net_sales',(SELECT coalesce(sum(total_piastres),0) FROM sales),'orders_count',(SELECT count(*) FROM sales),'commission',(SELECT commission FROM earned),
 'vendors_signed',(SELECT count(*) FROM public.vendors WHERE created_at>=since_at AND created_at<until_at),
 'products_created',(SELECT count(*) FROM public.products WHERE source='vendor' AND created_at>=since_at AND created_at<until_at),
 'awaiting_withdrawals',(SELECT count(*) FROM public.withdrawal_requests WHERE status='pending' AND created_at>=since_at AND created_at<until_at)),
 'earn',jsonb_build_object('commission',(SELECT commission FROM earned),'refund_clawback',(SELECT coalesce(sum(amount_piastres),0) FROM ledger WHERE type='refund_clawback'),
 'penalties',(SELECT coalesce(sum(amount_piastres),0) FROM ledger WHERE type='penalty'),'adjustments',(SELECT coalesce(sum(amount_piastres),0) FROM ledger WHERE type='admin_adjustment')),
 'daily',(SELECT jsonb_agg(to_jsonb(daily) ORDER BY day) FROM daily)) INTO result;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.fn_admin_financial_report(integer) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.fn_admin_financial_report(integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.fn_admin_withdrawal_totals() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE result jsonb;
BEGIN
 IF NOT public.has_permission('withdrawals.manage') OR NOT public.is_admin() THEN RAISE EXCEPTION 'forbidden' USING ERRCODE='42501'; END IF;
 SELECT jsonb_build_object('pending',count(*) FILTER(WHERE status='pending'),'approved',count(*) FILTER(WHERE status='approved'),'cancelled',count(*) FILTER(WHERE status='cancelled'),
 'pendingSum',coalesce(sum(amount_piastres) FILTER(WHERE status='pending'),0),'approvedSum',coalesce(sum(amount_piastres) FILTER(WHERE status='approved'),0)) INTO result FROM public.withdrawal_requests;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.fn_admin_withdrawal_totals() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.fn_admin_withdrawal_totals() TO authenticated;

commit;
