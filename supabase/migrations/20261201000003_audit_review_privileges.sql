begin;

-- C-03: RLS remains authoritative for buyer ownership and review moderation.
REVOKE UPDATE ON public.reviews FROM authenticated;
GRANT UPDATE (rating, title, body, media, status), DELETE ON public.reviews TO authenticated;

commit;
