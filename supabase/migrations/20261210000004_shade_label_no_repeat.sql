-- Owner 2026-12-10: a shade's name is now its colour's name, so a label must
-- not repeat it ("نود · 102 نود"). The shade part shows its number, plus its
-- name only when that name differs from the colour in the same key.
begin;

create or replace function public.fn_option_key_label(p_key text, p_lang text)
 returns text
 language sql
 stable
 set search_path to 'public'
as $function$
  with opts as (
    select o.*, d.code as def_code,
           case when p_lang = 'en' then coalesce(nullif(o.label_en, ''), o.label_ar) else o.label_ar end as lbl
      from (
        select case when trim(k) ~ '^[0-9a-f-]{36}$' then trim(k)::uuid end as id
          from unnest(string_to_array(nullif(p_key, ''), ',')) k
      ) kk
      join public.attribute_options o on o.id = kk.id
      join public.attribute_defs d on d.id = o.attribute_id
  )
  select string_agg(
           case when x.def_code = 'color_shade'
                then concat_ws(' ', x.shade_code,
                       case when exists (select 1 from opts c where c.def_code = 'color' and c.lbl = x.lbl) then null else x.lbl end)
                else x.lbl end,
           ' · '
           order by case x.def_code when 'color' then 0 when 'color_shade' then 1 when 'size' then 2 when 'memory' then 3 else 4 end, x.sort)
    from opts x;
$function$;

commit;
