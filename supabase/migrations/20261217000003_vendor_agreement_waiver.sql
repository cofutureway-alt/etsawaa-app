begin;

-- Owner-approved exception: a merchant the owner accepted without the seller
-- agreement is not sent to the acceptance page. Default false; set by hand.
alter table public.vendors add column if not exists agreement_waived boolean not null default false;

create or replace function public.fn_legal_status()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $function$
declare
  v_uid uuid := auth.uid();
  v_terms public.legal_documents%rowtype;
  v_seller public.legal_documents%rowtype;
  v_vendor public.vendors%rowtype;
begin
  if v_uid is null then return null; end if;
  select * into v_terms from public.legal_documents where kind = 'terms' and is_current;
  select * into v_seller from public.legal_documents where kind = 'seller_agreement' and is_current;
  select * into v_vendor from public.vendors where owner_id = v_uid;
  return jsonb_build_object(
    'terms', jsonb_build_object('version', v_terms.version,
      'accepted', v_terms.id is null or exists (select 1 from public.legal_acceptances where user_id = v_uid and kind = 'terms'),
      'accepted_at', (select max(accepted_at) from public.legal_acceptances where user_id = v_uid and kind = 'terms')),
    'seller_agreement', jsonb_build_object(
      'required', v_vendor.id is not null and not v_vendor.agreement_waived and v_vendor.status in ('pending', 'active', 'suspended'),
      'version', v_seller.version,
      'accepted', v_vendor.id is null or v_vendor.agreement_waived or v_seller.id is null
                  or exists (select 1 from public.legal_acceptances where user_id = v_uid and kind = 'seller_agreement'),
      'accepted_at', (select max(accepted_at) from public.legal_acceptances where user_id = v_uid and kind = 'seller_agreement')));
end $function$;

update public.vendors set agreement_waived = true where id = 'd69fbe58-340c-4584-a9f7-2c830673190a';

commit;
