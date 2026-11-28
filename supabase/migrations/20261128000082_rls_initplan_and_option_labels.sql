-- Speed: permission checks inside row-level security ran once per row.
-- For staff accounts that made simple reads take seconds (6,469 attribute
-- options x has_catalog), so cart, checkout and category pages hit the 8s
-- statement timeout. Wrapping each constant-argument check in a sub-select
-- lets Postgres evaluate it once per query (an InitPlan). Same results.
--
-- The rewrite reads the LIVE policies (pg_policies) and only wraps calls that
-- are not already wrapped, so it is safe to run again.

do $$
declare
  r   record;
  re  text := '(?<![Ss][Ee][Ll][Ee][Cc][Tt] )\m((?:public\.)?(?:has_permission|has_catalog)\(''[^'']*''::text\)|(?:public\.)?is_admin\(\))';
  nq  text;
  nc  text;
begin
  for r in
    select tablename, policyname, qual, with_check
      from pg_policies
     where schemaname = 'public'
  loop
    nq := case when r.qual is null then null else regexp_replace(r.qual, re, '(SELECT \1)', 'g') end;
    nc := case when r.with_check is null then null else regexp_replace(r.with_check, re, '(SELECT \1)', 'g') end;
    if nq is distinct from r.qual then
      execute format('alter policy %I on public.%I using (%s)', r.policyname, r.tablename, nq);
    end if;
    if nc is distinct from r.with_check then
      execute format('alter policy %I on public.%I with check (%s)', r.policyname, r.tablename, nc);
    end if;
  end loop;
end $$;

-- Option labels («أسود · XL»): look options up by primary key instead of
-- comparing every option's id as text. Invalid keys are skipped as before.
create or replace function public.fn_option_key_label(p_key text, p_lang text)
returns text
language sql
stable
set search_path to 'public'
as $$
  select string_agg(case when p_lang = 'en' then o.label_en else o.label_ar end, ' · '
                    order by case d.code when 'color' then 0 when 'size' then 1 when 'memory' then 2 else 3 end, o.sort)
    from (
      select case when trim(k) ~ '^[0-9a-f-]{36}$' then trim(k)::uuid end as id
        from unnest(string_to_array(nullif(p_key, ''), ',')) k
    ) kk
    join public.attribute_options o on o.id = kk.id
    join public.attribute_defs d on d.id = o.attribute_id;
$$;

-- Category tree check: called thousands of times by the filter list. As an
-- invoker function each call re-ran the categories read rules, which took
-- 2.4s for staff (45ms after). The category tree is public data and most
-- callers are already security definer, so results do not change.
create or replace function public.fn_category_within(p_leaf uuid, p_ref uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public'
as $$
  select p_leaf = p_ref or exists (
    select 1 from public.categories c
     where c.id = p_leaf and p_ref::text = any (string_to_array(c.path, '/'))
  );
$$;

notify pgrst, 'reload schema';
