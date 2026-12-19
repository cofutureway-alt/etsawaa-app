begin;

-- #14 (F-359dfba9d2): auth templates may only link to the exact first-party
-- {{confirmation_url}} (or have no button), so one-time tokens can't be put
-- into other links. Based on the live body dumped 2026-12-18.
create or replace function public.fn_admin_edit_email_template(p_key text, p_revision integer, p_intent text, p_content jsonb default null::jsonb, p_restore_version integer default null::integer, p_html_ar text default null::text, p_html_en text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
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
    if trim(coalesce(c->'ar'->>'buttonUrl','')) not in ('','{{confirmation_url}}')
       and trim(c->'ar'->>'buttonUrl') !~ '^\{\{\s*confirmation_url\s*\}\}$' then
      return jsonb_build_object('ok',false,'reason','invalid_content');
    end if;
    if trim(coalesce(c->'en'->>'buttonUrl','')) not in ('','{{confirmation_url}}')
       and trim(c->'en'->>'buttonUrl') !~ '^\{\{\s*confirmation_url\s*\}\}$' then
      return jsonb_build_object('ok',false,'reason','invalid_content');
    end if;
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
end $function$;

commit;
