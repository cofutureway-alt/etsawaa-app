begin;

-- M-02: repair historical duplicates before enforcing one default per user.
WITH ranked AS (SELECT id,row_number() OVER(PARTITION BY user_id ORDER BY updated_at DESC,id) n FROM public.user_addresses WHERE is_default)
UPDATE public.user_addresses SET is_default=false WHERE id IN (SELECT id FROM ranked WHERE n>1);
CREATE UNIQUE INDEX IF NOT EXISTS audit_one_default_address ON public.user_addresses(user_id) WHERE is_default;
CREATE OR REPLACE FUNCTION public.fn_save_address(p_id uuid,p_data jsonb,p_default boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE uid uuid := auth.uid(); a public.user_addresses%rowtype; target uuid := p_id;
BEGIN
 PERFORM public.fn_assert_active_actor();
 IF uid IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','forbidden'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('address:'||uid::text,0));
 IF target IS NOT NULL THEN
  PERFORM 1 FROM public.user_addresses WHERE id=target AND user_id=uid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok',false,'reason','not_found'); END IF;
 ELSIF p_data IS NULL THEN RETURN jsonb_build_object('ok',false,'reason','not_found');
 END IF;
 IF p_data IS NOT NULL THEN
  a := jsonb_populate_record(NULL::public.user_addresses,p_data);
  IF coalesce(btrim(a.full_name),'')='' OR coalesce(btrim(a.address1),'')='' THEN RAISE EXCEPTION 'address_incomplete'; END IF;
 END IF;
 IF p_default THEN UPDATE public.user_addresses SET is_default=false WHERE user_id=uid AND is_default; END IF;
 IF p_data IS NULL THEN
  UPDATE public.user_addresses SET is_default=p_default WHERE id=target AND user_id=uid;
 ELSIF target IS NULL THEN
  INSERT INTO public.user_addresses(user_id,label,full_name,phone,phone_alternate,governorate_id,area_id,address1,address2,postal_code,lat,lng,geo_accuracy,is_default)
  VALUES(uid,a.label,a.full_name,a.phone,a.phone_alternate,a.governorate_id,a.area_id,a.address1,a.address2,a.postal_code,a.lat,a.lng,a.geo_accuracy,p_default) RETURNING id INTO target;
 ELSE
  UPDATE public.user_addresses SET label=a.label,full_name=a.full_name,phone=a.phone,phone_alternate=a.phone_alternate,governorate_id=a.governorate_id,area_id=a.area_id,
   address1=a.address1,address2=a.address2,postal_code=a.postal_code,lat=a.lat,lng=a.lng,geo_accuracy=a.geo_accuracy,is_default=p_default WHERE id=target AND user_id=uid;
 END IF;
 RETURN jsonb_build_object('ok',true,'id',target);
END $$;
REVOKE ALL ON FUNCTION public.fn_save_address(uuid,jsonb,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.fn_save_address(uuid,jsonb,boolean) TO authenticated;

commit;
