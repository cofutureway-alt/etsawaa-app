begin;

-- The nightly cleanup deleted the five home banners on 2026-12-22: they are resized
-- copies named "<uuid>-fit.webp", and the reference scan only recognised "<uuid>.ext".
-- 1) recognise a suffix after the uuid ("-fit", "-thumb", "_2x"...).
CREATE OR REPLACE FUNCTION public.fn_media_referenced_paths()
 RETURNS TABLE(path text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  r record;
  parts text[] := '{}';
  pat constant text := '(u/[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}[A-Za-z0-9_-]*\.[A-Za-z0-9]{2,5}|inbox/[0-9]{4}-[0-9]{2}/[0-9a-fA-F-]{36}[A-Za-z0-9_-]*\.[A-Za-z0-9]{2,5})';
begin
  for r in
    select c.table_name, c.column_name
      from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
     where c.table_schema = 'public'
       and t.table_type = 'BASE TABLE'
       and c.data_type in ('text', 'character varying', 'jsonb', 'json', 'ARRAY')
       and c.table_name not in ('media_files', 'media_cleanup_runs')
  loop
    parts := parts || format(
      'select (regexp_matches(regexp_replace(%1$I::text, %2$L, %3$L, %4$L), %5$L, %4$L))[1] from public.%6$I where %1$I::text ~* %7$L',
      r.column_name, '%2F', '/', 'gi', pat, r.table_name, '(u/|u%2F|inbox/|inbox%2F)');
  end loop;
  if array_length(parts, 1) is null then return; end if;
  return query execute 'select distinct p from (' || array_to_string(parts, ' union all ') || ') s(p)';
end;
$function$;

-- 2) fail safe: a file whose name the scan above cannot recognise is never a candidate.
--    (abandoned contact uploads under quarantine/ keep their own 2-day rule)
CREATE OR REPLACE FUNCTION public.fn_media_cleanup_candidates(p_days integer DEFAULT 30, p_limit integer DEFAULT 500)
 RETURNS TABLE(bucket_id text, name text, size_bytes bigint, media_file_id uuid, created_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'storage'
AS $function$
begin
  return query
  with ref as (select distinct r.path from public.fn_media_referenced_paths() r)
  select o.bucket_id::text, o.name::text, coalesce((o.metadata->>'size')::bigint, 0), mf.id, o.created_at
    from storage.objects o
    left join public.media_files mf on mf.bucket = o.bucket_id and mf.path = o.name
   where o.bucket_id in ('media', 'documents', 'contact')
     and (
       (o.name ~ '^(u/[0-9a-fA-F-]{36}/[0-9a-fA-F-]{36}[A-Za-z0-9_-]*\.[A-Za-z0-9]{2,5}|inbox/[0-9]{4}-[0-9]{2}/[0-9a-fA-F-]{36}[A-Za-z0-9_-]*\.[A-Za-z0-9]{2,5})$'
         and o.created_at < now() - make_interval(days => greatest(p_days, 0)))
       or (o.bucket_id = 'contact' and o.name ~ '^quarantine/' and o.created_at < now() - interval '2 days')
     )
     and not exists (select 1 from ref where ref.path = o.name)
   order by o.created_at
   limit greatest(least(p_limit, 1000), 1);
end;
$function$;

commit;
