begin;

-- H-07: issuance budgets serialize by phone; verification locks and consumes one row.
CREATE OR REPLACE FUNCTION public.fn_issue_phone_code(p_id uuid,p_phone text,p_purpose text,p_user uuid,p_hash text,p_ip text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE last_at timestamptz; recent integer; daily integer;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('phone-code:'||p_phone,0));
 IF p_user IS NOT NULL AND EXISTS(SELECT 1 FROM public.profiles WHERE id=p_user AND status='blocked') THEN RETURN jsonb_build_object('ok',false,'reason','send_failed'); END IF;
 SELECT max(created_at),count(*) FILTER(WHERE created_at>now()-interval '10 minutes'),count(*) INTO last_at,recent,daily FROM public.phone_codes WHERE phone=p_phone AND created_at>now()-interval '1 day';
 IF last_at>now()-interval '60 seconds' THEN RETURN jsonb_build_object('ok',false,'reason','too_soon','resendIn',ceil(extract(epoch FROM last_at+interval '60 seconds'-now()))); END IF;
 IF recent>=3 OR daily>=10 THEN RETURN jsonb_build_object('ok',false,'reason','too_many'); END IF;
 UPDATE public.phone_codes SET consumed_at=now() WHERE phone=p_phone AND purpose=p_purpose AND consumed_at IS NULL;
 INSERT INTO public.phone_codes(id,phone,purpose,user_id,code_hash,expires_at,ip) VALUES(p_id,p_phone,p_purpose,p_user,p_hash,now()+interval '10 minutes',p_ip);
 RETURN jsonb_build_object('ok',true,'id',p_id);
END $$;
CREATE OR REPLACE FUNCTION public.fn_check_phone_code(p_phone text,p_purpose text,p_code text,p_user uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.phone_codes%rowtype;
BEGIN
 SELECT * INTO c FROM public.phone_codes WHERE phone=p_phone AND purpose=p_purpose AND consumed_at IS NULL AND code_hash<>'pending' AND (p_user IS NULL OR user_id=p_user) ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE;
 IF NOT FOUND OR c.expires_at<=now() THEN RETURN jsonb_build_object('ok',false,'reason','expired'); END IF;
 IF c.attempts>=5 THEN RETURN jsonb_build_object('ok',false,'reason','too_many_tries'); END IF;
 IF EXISTS(SELECT 1 FROM public.profiles WHERE id=c.user_id AND status='blocked') THEN RETURN jsonb_build_object('ok',false,'reason','expired'); END IF;
 IF c.code_hash IS DISTINCT FROM encode(sha256(convert_to(c.id::text||':'||btrim(p_code),'UTF8')),'hex') THEN
  UPDATE public.phone_codes SET attempts=attempts+1 WHERE id=c.id;
  RETURN jsonb_build_object('ok',false,'reason',CASE WHEN c.attempts+1>=5 THEN 'too_many_tries' ELSE 'wrong' END);
 END IF;
 UPDATE public.phone_codes SET consumed_at=now() WHERE id=c.id AND consumed_at IS NULL;
 RETURN jsonb_build_object('ok',true,'userId',c.user_id);
END $$;
REVOKE ALL ON FUNCTION public.fn_issue_phone_code(uuid,text,text,uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fn_check_phone_code(text,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fn_issue_phone_code(uuid,text,text,uuid,text,text),public.fn_check_phone_code(text,text,text,uuid) TO service_role;

commit;
