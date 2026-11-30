begin;

-- M-04: success time is separate from a renewable delivery claim.
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS email_attempts integer NOT NULL DEFAULT 0;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS email_next_attempt_at timestamptz;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS email_claim uuid;
ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS email_claimed_at timestamptz;
-- Recover legacy interrupted/failed claims once (attempts=0 identifies the old worker).
UPDATE public.notifications SET emailed_at=NULL,email_status='retry',email_next_attempt_at=now() WHERE email_attempts=0 AND email_status IN ('sending','failed','not_configured') AND emailed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS audit_notifications_retry_idx ON public.notifications(email_next_attempt_at,created_at) WHERE emailed_at IS NULL;
CREATE OR REPLACE FUNCTION public.fn_claim_notification_emails(p_limit integer DEFAULT 40) RETURNS SETOF public.notifications
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 UPDATE public.notifications SET email_status='failed',email_claim=NULL,email_claimed_at=NULL,email_next_attempt_at=NULL
 WHERE email_status='sending' AND email_claimed_at<now()-interval '5 minutes' AND email_attempts>=5;
 RETURN QUERY WITH candidates AS (
 SELECT id FROM public.notifications WHERE emailed_at IS NULL AND email_attempts<5 AND
  ((coalesce(email_status,'retry') IN ('retry','failed','not_configured') AND coalesce(email_next_attempt_at,created_at)<=now())
   OR (email_status='sending' AND email_claimed_at<now()-interval '5 minutes'))
 ORDER BY created_at,id LIMIT greatest(1,least(p_limit,100)) FOR UPDATE SKIP LOCKED)
 UPDATE public.notifications n SET email_status='sending',email_claim=gen_random_uuid(),email_claimed_at=now(),email_attempts=email_attempts+1,email_next_attempt_at=NULL
 FROM candidates c WHERE n.id=c.id RETURNING n.*;
END $$;
CREATE OR REPLACE FUNCTION public.fn_finish_notification_email(p_id uuid,p_claim uuid,p_status text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 UPDATE public.notifications SET email_status=CASE WHEN p_status IN ('failed','not_configured') AND email_attempts<5 THEN 'retry' ELSE p_status END,
 emailed_at=CASE WHEN p_status='sent' THEN now() ELSE NULL END,
 email_next_attempt_at=CASE WHEN p_status IN ('failed','not_configured') AND email_attempts<5 THEN now()+least(900,45*power(2,email_attempts-1)) * interval '1 second' ELSE NULL END,
 email_claim=NULL,email_claimed_at=NULL WHERE id=p_id AND email_claim=p_claim AND email_status='sending';
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.fn_claim_notification_emails(integer),public.fn_finish_notification_email(uuid,uuid,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.fn_claim_notification_emails(integer),public.fn_finish_notification_email(uuid,uuid,text) TO service_role;

commit;
