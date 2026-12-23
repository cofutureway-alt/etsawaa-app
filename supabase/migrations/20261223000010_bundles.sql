-- Bundles (الباندلز): several products of one store sold together below the
-- total of their current prices. Nothing here is written directly by clients:
-- every table is closed by RLS and all reads / writes go through the functions
-- below, so the owner's rules hold for any caller.
begin;

create table public.bundles (
  id uuid primary key default gen_random_uuid(),
  vendor_id uuid not null references public.vendors(id) on delete cascade,
  slug text not null unique,
  name_ar text not null default '' check (char_length(name_ar) <= 140),
  name_en text not null default '' check (char_length(name_en) <= 140),
  description text not null default '' check (char_length(description) <= 2000),
  image_path text,
  price_piastres integer check (price_piastres is null or price_piastres > 0),
  status text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'changes', 'rejected')),
  paused boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  review_note text,
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  submitted_at timestamptz,
  published_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);
create index bundles_vendor_idx on public.bundles (vendor_id, created_at desc) where deleted_at is null;
create index bundles_status_idx on public.bundles (status) where deleted_at is null;
create index bundles_reviewed_by_idx on public.bundles (reviewed_by);
create trigger bundles_touch before update on public.bundles for each row execute function public.touch_updated_at();

create table public.bundle_items (
  bundle_id uuid not null references public.bundles(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  qty integer not null default 1 check (qty between 1 and 12),
  position integer not null default 0,
  primary key (bundle_id, product_id)
);
create index bundle_items_product_idx on public.bundle_items (product_id);

-- the colours / sizes the shopper may pick from, as variants
create table public.bundle_item_variants (
  bundle_id uuid not null,
  product_id uuid not null,
  variant_id uuid not null references public.variants(id) on delete cascade,
  primary key (bundle_id, variant_id),
  foreign key (bundle_id, product_id) references public.bundle_items(bundle_id, product_id) on delete cascade
);
create index bundle_item_variants_item_idx on public.bundle_item_variants (bundle_id, product_id);
create index bundle_item_variants_variant_idx on public.bundle_item_variants (variant_id);

-- one cart line = one bundle + one variant for every piece (sorted array)
create table public.cart_bundles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  bundle_id uuid not null references public.bundles(id) on delete cascade,
  variant_ids uuid[] not null check (cardinality(variant_ids) between 2 and 12),
  qty integer not null default 1 check (qty between 1 and 99),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, bundle_id, variant_ids)
);
create index cart_bundles_bundle_idx on public.cart_bundles (bundle_id);

alter table public.bundles enable row level security;
alter table public.bundle_items enable row level security;
alter table public.bundle_item_variants enable row level security;
alter table public.cart_bundles enable row level security;
revoke all on public.bundles, public.bundle_items, public.bundle_item_variants, public.cart_bundles from anon, authenticated;

-- an order keeps one row per product with its share of the bundle price
alter table public.order_items
  add column bundle_id uuid references public.bundles(id) on delete set null,
  add column bundle_line uuid,
  add column bundle_name_ar text,
  add column bundle_name_en text,
  add column bundle_qty integer,
  add column regular_unit_piastres integer;
create index items_bundle_idx on public.order_items (bundle_id) where bundle_id is not null;

-- ---------------------------------------------------------------------------
-- Building blocks (internal: not callable by clients)
-- ---------------------------------------------------------------------------

-- everything a screen needs about one bundle, at today's prices and stock
create function public.fn_bundle_json(p_bundle uuid, p_full boolean default false)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  b public.bundles%rowtype; vd record; it record;
  v_items jsonb := '[]'; v_vars jsonb; v_images jsonb := '[]'; v_single uuid[] := '{}'; v_cats jsonb := '[]';
  v_total bigint := 0; v_pieces integer := 0; v_avail integer; v_stock bigint; v_min integer; v_max integer;
  v_n integer; v_one uuid; v_public boolean := true; v_choice boolean := false; v_varies boolean := false;
  v_out jsonb := '[]'; v_state text; v_price integer; v_sold integer; v_mode boolean := false;
begin
  select * into b from public.bundles where id = p_bundle;
  if not found then return null; end if;
  select v.id, v.slug, v.store_name_ar, v.store_name_en, v.logo_path,
         public.fn_storefront_can_sell(v.id)
           and not exists (select 1 from public.v_active_event_vendors a where a.vendor_id = v.id and a.status = 'refused') as can_sell
    into vd from public.vendors v where v.id = b.vendor_id;

  for it in
    select bi.product_id, bi.qty, bi.position, p.name_ar, p.name_en, p.slug_ar, p.slug_en, p.status, p.deleted_at,
           p.shipping_mode, public.product_is_public(p.id) and not p.event_hidden as is_public,
           (select pm.path from public.product_media pm where pm.product_id = p.id and pm.kind = 'image' order by pm.position limit 1) as image,
           root.id as cat_id, root.name_ar as cat_ar, root.name_en as cat_en
      from public.bundle_items bi join public.products p on p.id = bi.product_id
      left join public.categories leaf on leaf.id = p.leaf_category_id
      left join public.categories root on root.id::text = split_part(leaf.path, '/', 1)
     where bi.bundle_id = b.id order by bi.position, bi.product_id
  loop
    select count(*), min(x.unit), max(x.unit), coalesce(sum(greatest(x.stock, 0)), 0), (array_agg(x.id order by x.id))[1]
      into v_n, v_min, v_max, v_stock, v_one
      from (select v.id, v.stock, public.fn_variant_unit_price(v.id) as unit
              from public.bundle_item_variants bv join public.variants v on v.id = bv.variant_id
             where bv.bundle_id = b.id and bv.product_id = it.product_id
               and v.is_active and v.deleted_at is null and v.price_piastres is not null) x;
    if v_n = 0 or not it.is_public or it.deleted_at is not null then v_public := false; end if;
    v_total := v_total + coalesce(v_min, 0)::bigint * it.qty;
    v_pieces := v_pieces + it.qty;
    v_varies := v_varies or v_min is distinct from v_max;
    v_avail := least(v_avail, (v_stock / it.qty)::integer);
    if v_stock < it.qty then v_out := v_out || jsonb_build_object('name_ar', it.name_ar, 'name_en', it.name_en); end if;
    if v_n > 1 then v_choice := true;
    elsif v_n = 1 then v_single := v_single || array_fill(v_one, array[it.qty]); end if;
    if it.shipping_mode = 'vendor' then v_mode := true; end if;
    v_images := v_images || to_jsonb(coalesce(it.image, ''));
    if it.cat_id is not null and not v_cats @> jsonb_build_array(jsonb_build_object('id', it.cat_id)) then
      v_cats := v_cats || jsonb_build_object('id', it.cat_id, 'name_ar', it.cat_ar, 'name_en', it.cat_en);
    end if;
    v_vars := null;
    if p_full then
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'stock', v.stock, 'unit', public.fn_variant_unit_price(v.id), 'regular', v.price_piastres,
               'label_ar', public.fn_option_key_label(v.option_key, 'ar'), 'label_en', public.fn_option_key_label(v.option_key, 'en'),
               'color_id', c.id, 'color_ar', concat_ws(' ', c.shade_code, c.label_ar), 'color_en', concat_ws(' ', c.shade_code, c.label_en), 'hex', c.color_hex,
               'size_key', nullif(concat_ws('-', v.ram_option_id, v.size_option_id), ''),
               'size_ar', nullif(concat_ws(' / ', rm.label_ar, sz.label_ar), ''), 'size_en', nullif(concat_ws(' / ', rm.label_en, sz.label_en), ''),
               'image', coalesce(nullif(v.image_path, ''), (select m.path from public.variant_group_media m where m.group_id = v.group_id order by m.position limit 1)),
               'allowed', bv.variant_id is not null
             ) order by g.sort nulls last, sz.sort nulls last, rm.sort nulls last, v.created_at, v.id)
        into v_vars
        from public.variants v
        left join public.variant_groups g on g.id = v.group_id
        left join public.attribute_options c on c.id = coalesce(g.shade_option_id, g.color_option_id)
        left join public.attribute_options sz on sz.id = v.size_option_id
        left join public.attribute_options rm on rm.id = v.ram_option_id
        left join public.bundle_item_variants bv on bv.bundle_id = b.id and bv.variant_id = v.id
       where v.product_id = it.product_id and v.is_active and v.deleted_at is null and v.price_piastres is not null;
    end if;
    v_items := v_items || jsonb_strip_nulls(jsonb_build_object(
      'product_id', it.product_id, 'qty', it.qty, 'name_ar', it.name_ar, 'name_en', it.name_en,
      'slug_ar', it.slug_ar, 'slug_en', it.slug_en, 'image', it.image, 'unit', v_min, 'stock', v_stock,
      'approved', it.status = 'approved' and it.deleted_at is null, 'variants', v_vars));
  end loop;

  v_avail := greatest(coalesce(v_avail, 0), 0);
  v_price := b.price_piastres;
  -- the one word every screen filters on
  v_state := case
    when b.status <> 'approved' then b.status
    when b.paused then 'paused'
    when b.ends_at is not null and b.ends_at <= now() then 'ended'
    when b.starts_at is not null and b.starts_at > now() then 'scheduled'
    when not v_public or not coalesce(vd.can_sell, false) then 'blocked'
    when v_price is null or v_price >= v_total then 'no_saving'
    when v_avail < 1 then 'out'
    else 'live' end;
  select coalesce(sum(s.q), 0) into v_sold from (
    select max(oi.bundle_qty) as q from public.order_items oi join public.orders o on o.id = oi.order_id
     where oi.bundle_id = b.id and o.status not in ('cancelled', 'pending_payment') group by oi.bundle_line) s;

  return jsonb_build_object(
    'id', b.id, 'slug', b.slug, 'name_ar', b.name_ar, 'name_en', b.name_en, 'description', b.description,
    'image_path', b.image_path, 'images', v_images, 'status', b.status, 'paused', b.paused, 'state', v_state,
    'price', v_price, 'total', v_total, 'save', case when v_price is not null then greatest(v_total - v_price, 0) end,
    'total_varies', v_varies, 'pieces', v_pieces, 'available', v_avail, 'out_products', v_out,
    'needs_choice', v_choice, 'single_variants', case when v_choice then null else to_jsonb(v_single) end,
    'vendor_shipping', v_mode, 'starts_at', b.starts_at, 'ends_at', b.ends_at, 'review_note', b.review_note,
    'submitted_at', b.submitted_at, 'published_at', b.published_at, 'created_at', b.created_at, 'updated_at', b.updated_at,
    'sold', v_sold, 'categories', v_cats, 'items', v_items,
    'vendor', jsonb_build_object('id', vd.id, 'slug', vd.slug, 'name_ar', vd.store_name_ar, 'name_en', vd.store_name_en, 'logo_path', vd.logo_path));
end $$;

-- one bundle + the shopper's picks -> the price of every piece. Used by the
-- cart, the checkout quote and fn_create_order, so all three always agree.
create function public.fn_bundle_allocate(p_bundle uuid, p_variants uuid[])
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare
  j jsonb := public.fn_bundle_json(p_bundle, false);
  v_state text := j->>'state';
  v_ids uuid[] := '{}'; v_units integer[] := '{}'; v_share integer[] := '{}';
  r record; v_total bigint := 0; v_price bigint; v_step integer := 100; v_sum bigint := 0; v_top integer := 1; i integer;
  v_pieces jsonb; v_avail integer;
begin
  if j is null then return jsonb_build_object('ok', false, 'reason', 'unavailable'); end if;
  if v_state not in ('live', 'out', 'no_saving') then
    return jsonb_build_object('ok', false, 'reason', 'unavailable', 'bundle', j);
  end if;
  -- exactly the bundle's pieces, each one an allowed colour / size
  if coalesce(cardinality(p_variants), 0) <> (j->>'pieces')::integer or exists (
    select 1 from (
      select bi.product_id, bi.qty, count(bv.variant_id) as picked
        from public.bundle_items bi
        left join unnest(p_variants) as c(id) on true
        left join public.bundle_item_variants bv on bv.bundle_id = bi.bundle_id and bv.product_id = bi.product_id and bv.variant_id = c.id
       where bi.bundle_id = p_bundle group by bi.product_id, bi.qty) q
    where q.picked <> q.qty) then
    return jsonb_build_object('ok', false, 'reason', 'choices', 'bundle', j);
  end if;
  for r in
    select v.id, public.fn_variant_unit_price(v.id) as unit, v.is_active and v.deleted_at is null and v.price_piastres is not null as usable
      from unnest(p_variants) with ordinality c(id, n) join public.variants v on v.id = c.id
      join public.bundle_items bi on bi.bundle_id = p_bundle and bi.product_id = v.product_id
     order by bi.position, bi.product_id, c.n
  loop
    if not r.usable or coalesce(r.unit, 0) <= 0 then return jsonb_build_object('ok', false, 'reason', 'choices', 'bundle', j); end if;
    v_ids := v_ids || r.id; v_units := v_units || r.unit; v_total := v_total + r.unit;
    if r.unit % 100 <> 0 then v_step := 1; end if;
  end loop;
  v_price := least((j->>'price')::bigint, v_total);
  if v_price % 100 <> 0 then v_step := 1; end if;
  -- proportional shares in whole pounds when possible; the remainder goes on the dearest piece
  for i in 1..cardinality(v_ids) loop
    v_share := v_share || (floor(v_price::numeric * v_units[i] / v_total / v_step)::integer * v_step);
    if v_share[i] <= 0 then v_share[i] := 1; end if;
    v_sum := v_sum + v_share[i];
    if v_units[i] > v_units[v_top] then v_top := i; end if;
  end loop;
  v_share[v_top] := v_share[v_top] + (v_price - v_sum)::integer;
  if v_share[v_top] <= 0 then return jsonb_build_object('ok', false, 'reason', 'unavailable', 'bundle', j); end if;

  select min(v.stock / x.cnt) into v_avail
    from (select id, count(*)::integer as cnt from unnest(v_ids) id group by id) x join public.variants v on v.id = x.id;
  select jsonb_agg(jsonb_build_object(
           'variant_id', x.id, 'product_id', v.product_id, 'cnt', x.cnt, 'unit', x.unit, 'regular', x.regular, 'stock', v.stock,
           'name_ar', p.name_ar, 'name_en', p.name_en, 'slug_ar', p.slug_ar, 'slug_en', p.slug_en,
           'label_ar', public.fn_option_key_label(v.option_key, 'ar'), 'label_en', public.fn_option_key_label(v.option_key, 'en'),
           'image', coalesce(nullif(v.image_path, ''),
              (select m.path from public.variant_group_media m where m.group_id = v.group_id order by m.position limit 1),
              (select pm.path from public.product_media pm where pm.product_id = p.id and pm.kind = 'image' order by pm.position limit 1)),
           'leaf_category_id', p.leaf_category_id, 'brand_id', p.brand_id, 'shipping_mode', p.shipping_mode, 'is_fragile', p.is_fragile
         ) order by x.ord) into v_pieces
    from (select id, unit, regular, count(*)::integer as cnt, min(n) as ord
            from unnest(v_ids, v_share, v_units) with ordinality u(id, unit, regular, n) group by id, unit, regular) x
    join public.variants v on v.id = x.id join public.products p on p.id = v.product_id;
  return jsonb_build_object('ok', true, 'price', v_price, 'total', v_total, 'available', greatest(coalesce(v_avail, 0), 0),
    'pieces', v_pieces, 'bundle', j);
end $$;

-- cart rows / guest rows -> display + pricing lines
create function public.fn_bundle_lines(p_rows jsonb)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(
    jsonb_build_object('line_id', r->>'line_id', 'bundle_id', r->>'bundle_id', 'variant_ids', r->'variant_ids', 'qty', (r->>'qty')::integer,
      'ok', a->'ok', 'reason', a->'reason', 'price', a->'price', 'total', a->'total', 'available', a->'available', 'pieces', a->'pieces',
      'slug', a#>'{bundle,slug}', 'name_ar', a#>'{bundle,name_ar}', 'name_en', a#>'{bundle,name_en}', 'count', a#>'{bundle,pieces}', 'vendor', a#>'{bundle,vendor}')
    order by ord), '[]'::jsonb)
  from (select r, ord, public.fn_bundle_allocate((r->>'bundle_id')::uuid,
                 array(select x::uuid from jsonb_array_elements_text(r->'variant_ids') x)) as a
          from jsonb_array_elements(p_rows) with ordinality t(r, ord)) s
$$;

-- ---------------------------------------------------------------------------
-- Shoppers
-- ---------------------------------------------------------------------------

-- cards: all live bundles, or those of one store / one product. Sold-out ones come last.
-- ponytail: builds at most 200 cards per call; page in SQL when there are more bundles than that.
create function public.fn_bundles_public(p_vendor uuid default null, p_product uuid default null, p_limit integer default 200)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(j order by (j->>'state' = 'live') desc, n), '[]'::jsonb)
  from (
    select j, n from (
      select public.fn_bundle_json(b.id, false) - 'review_note' - 'status' - 'paused' - 'submitted_at' as j,
             row_number() over (order by b.published_at desc nulls last, b.id) as n
        from public.bundles b
       where b.status = 'approved' and not b.paused and b.deleted_at is null
         and (b.starts_at is null or b.starts_at <= now()) and (b.ends_at is null or b.ends_at > now())
         and (p_vendor is null or b.vendor_id = p_vendor)
         and (p_product is null or exists (select 1 from public.bundle_items bi where bi.bundle_id = b.id and bi.product_id = p_product))
       order by b.published_at desc nulls last, b.id limit 200) s
     where j->>'state' in ('live', 'out')
     order by (j->>'state' = 'live') desc, n limit least(greatest(coalesce(p_limit, 200), 1), 200)) t
$$;

create function public.fn_bundle_public(p_slug text)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
declare v_id uuid; j jsonb;
begin
  select id into v_id from public.bundles where slug = p_slug and deleted_at is null and status = 'approved';
  if v_id is null then return null; end if;
  j := public.fn_bundle_json(v_id, true);
  if j->>'state' not in ('live', 'out') then return null; end if;
  -- shoppers only see the colours / sizes the merchant allowed
  return (j - 'review_note' - 'status' - 'paused' - 'submitted_at') || jsonb_build_object('items', (
    select jsonb_agg(case when it ? 'variants' then it || jsonb_build_object('variants',
             (select coalesce(jsonb_agg(v order by o), '[]') from jsonb_array_elements(it->'variants') with ordinality q(v, o) where (v->>'allowed')::boolean))
           else it end order by n)
      from jsonb_array_elements(j->'items') with ordinality t(it, n)));
end $$;

-- live details for a guest's saved bundle lines (nothing is stored)
create function public.fn_bundle_peek(p_lines jsonb)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) > 20 then raise exception 'bad_request' using errcode = '22023'; end if;
  if exists (select 1 from jsonb_array_elements(p_lines) l where jsonb_typeof(l->'variant_ids') is distinct from 'array' or jsonb_array_length(l->'variant_ids') > 12) then
    raise exception 'bad_request' using errcode = '22023'; end if;
  return public.fn_bundle_lines(p_lines);
end $$;

create function public.fn_cart_bundles_get()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select public.fn_bundle_lines(coalesce((select jsonb_agg(jsonb_build_object('line_id', c.id, 'bundle_id', c.bundle_id, 'variant_ids', c.variant_ids, 'qty', c.qty)
    order by c.created_at desc) from public.cart_bundles c where c.user_id = auth.uid()), '[]'::jsonb))
$$;

-- p_replace: "change choices" from the cart swaps that line for the new picks
create function public.fn_cart_bundle_add(p_bundle uuid, p_variants uuid[], p_qty integer, p_replace uuid default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); a jsonb; v_ids uuid[]; v_prev integer := 0; v_final integer;
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_qty is null or p_qty < 1 or p_qty > 99 then raise exception 'bad_quantity' using errcode = '22023'; end if;
  a := public.fn_bundle_allocate(p_bundle, p_variants);
  if not (a->>'ok')::boolean then return jsonb_build_object('ok', false, 'reason', a->>'reason'); end if;
  if (a->>'available')::integer < 1 then return jsonb_build_object('ok', false, 'reason', 'out_of_stock'); end if;
  v_ids := array(select x from unnest(p_variants) x order by x);
  perform pg_advisory_xact_lock(hashtextextended('cart_bundles:' || v_uid::text, 0));
  if p_replace is not null then delete from public.cart_bundles where id = p_replace and user_id = v_uid; end if;
  select qty into v_prev from public.cart_bundles where user_id = v_uid and bundle_id = p_bundle and variant_ids = v_ids;
  v_prev := coalesce(v_prev, 0);
  if v_prev = 0 and (select count(*) from public.cart_bundles where user_id = v_uid) >= 20 then
    return jsonb_build_object('ok', false, 'reason', 'limit'); end if;
  v_final := least(v_prev + p_qty, (a->>'available')::integer, 99);
  insert into public.cart_bundles (user_id, bundle_id, variant_ids, qty) values (v_uid, p_bundle, v_ids, v_final)
    on conflict (user_id, bundle_id, variant_ids) do update set qty = excluded.qty, updated_at = now();
  return jsonb_build_object('ok', true, 'qty', v_final, 'capped', v_final < v_prev + p_qty);
end $$;

create function public.fn_cart_bundle_set(p_line uuid, p_qty integer)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_uid uuid := auth.uid(); c public.cart_bundles%rowtype; a jsonb; v_max integer;
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  select * into c from public.cart_bundles where id = p_line and user_id = v_uid for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if coalesce(p_qty, 0) < 1 then delete from public.cart_bundles where id = c.id; return jsonb_build_object('ok', true, 'removed', true); end if;
  a := public.fn_bundle_allocate(c.bundle_id, c.variant_ids);
  v_max := case when (a->>'ok')::boolean then greatest((a->>'available')::integer, 1) else c.qty end;
  update public.cart_bundles set qty = least(p_qty, v_max, 99), updated_at = now() where id = c.id;
  return jsonb_build_object('ok', true, 'capped', p_qty > v_max);
end $$;

-- rows for fn_create_order: one per product piece group, already priced
create function public.fn_bundle_order_rows(p_user uuid)
returns table (variant_id uuid, qty integer, product_id uuid, unit integer, regular integer,
               bundle_id uuid, bundle_line uuid, bundle_qty integer, bundle_ar text, bundle_en text)
language sql stable security definer set search_path to 'public' as $$
  select (pc->>'variant_id')::uuid, (pc->>'cnt')::integer * c.qty, (pc->>'product_id')::uuid, (pc->>'unit')::integer, (pc->>'regular')::integer,
         c.bundle_id, c.id, c.qty, c.a#>>'{bundle,name_ar}', c.a#>>'{bundle,name_en}'
    from (select cb.*, public.fn_bundle_allocate(cb.bundle_id, cb.variant_ids) as a from public.cart_bundles cb where cb.user_id = p_user) c
    cross join lateral jsonb_array_elements(c.a->'pieces') pc
   where (c.a->>'ok')::boolean
$$;

-- names of the cart's bundles that can no longer be bought
create function public.fn_bundle_order_blocked(p_user uuid)
returns text language sql stable security definer set search_path to 'public' as $$
  select coalesce(string_agg(coalesce(nullif(b.name_ar, ''), b.name_en), '، '), '')
    from public.cart_bundles cb join public.bundles b on b.id = cb.bundle_id
   where cb.user_id = p_user and not (public.fn_bundle_allocate(cb.bundle_id, cb.variant_ids)->>'ok')::boolean
$$;

-- ---------------------------------------------------------------------------
-- Merchants
-- ---------------------------------------------------------------------------

create function public.fn_vendor_bundles()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(public.fn_bundle_json(b.id, false) order by b.created_at desc), '[]'::jsonb)
    from public.bundles b where b.vendor_id = public.own_vendor_id() and b.deleted_at is null
$$;

create function public.fn_vendor_bundle(p_id uuid)
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select public.fn_bundle_json(b.id, true) from public.bundles b
   where b.id = p_id and b.vendor_id = public.own_vendor_id() and b.deleted_at is null
$$;

-- the merchant's own approved products with every colour / size, for the picker
create function public.fn_vendor_bundle_products()
returns jsonb language sql stable security definer set search_path to 'public' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'product_id', p.id, 'name_ar', p.name_ar, 'name_en', p.name_en, 'slug_ar', p.slug_ar, 'slug_en', p.slug_en,
      'category_id', c.id, 'category_ar', c.name_ar, 'category_en', c.name_en,
      'image', (select pm.path from public.product_media pm where pm.product_id = p.id and pm.kind = 'image' order by pm.position limit 1),
      'bundles', (select count(*) from public.bundle_items bi join public.bundles b on b.id = bi.bundle_id and b.deleted_at is null where bi.product_id = p.id),
      'variants', vs.list) order by p.created_at desc), '[]'::jsonb)
    from public.products p
    left join public.categories c on c.id = p.leaf_category_id
    cross join lateral (
      select jsonb_agg(jsonb_build_object(
               'id', v.id, 'stock', v.stock, 'unit', public.fn_variant_unit_price(v.id), 'regular', v.price_piastres,
               'label_ar', public.fn_option_key_label(v.option_key, 'ar'), 'label_en', public.fn_option_key_label(v.option_key, 'en'),
               'color_id', co.id, 'color_ar', concat_ws(' ', co.shade_code, co.label_ar), 'color_en', concat_ws(' ', co.shade_code, co.label_en), 'hex', co.color_hex,
               'size_key', nullif(concat_ws('-', v.ram_option_id, v.size_option_id), ''),
               'size_ar', nullif(concat_ws(' / ', rm.label_ar, sz.label_ar), ''), 'size_en', nullif(concat_ws(' / ', rm.label_en, sz.label_en), ''))
               order by g.sort nulls last, sz.sort nulls last, rm.sort nulls last, v.created_at, v.id) as list
        from public.variants v
        left join public.variant_groups g on g.id = v.group_id
        left join public.attribute_options co on co.id = coalesce(g.shade_option_id, g.color_option_id)
        left join public.attribute_options sz on sz.id = v.size_option_id
        left join public.attribute_options rm on rm.id = v.ram_option_id
       where v.product_id = p.id and v.is_active and v.deleted_at is null and v.price_piastres is not null) vs
   where p.vendor_id = public.own_vendor_id() and p.status = 'approved' and p.deleted_at is null and vs.list is not null
$$;

create function public.fn_vendor_save_bundle(p jsonb, p_submit boolean default false)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare
  v_vendor uuid := public.own_vendor_id(); v_id uuid := nullif(p->>'id', '')::uuid; b public.bundles%rowtype;
  it jsonb; n integer := 0; v_pieces integer := 0; v_product uuid; v_qty integer; v_ids uuid[]; j jsonb;
  v_price integer := nullif(p->>'price_piastres', '')::integer; v_image text := nullif(p->>'image_path', '');
  v_name_ar text := btrim(coalesce(p->>'name_ar', '')); v_name_en text := btrim(coalesce(p->>'name_en', ''));
  v_start timestamptz := nullif(p->>'starts_at', '')::timestamptz; v_end timestamptz := nullif(p->>'ends_at', '')::timestamptz;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  if v_vendor is null then raise exception 'not allowed' using errcode = '42501'; end if;
  if v_id is not null then
    select * into b from public.bundles where id = v_id and vendor_id = v_vendor and deleted_at is null for update;
    if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
    if b.status = 'rejected' then return jsonb_build_object('ok', false, 'reason', 'rejected_final'); end if;
  elsif (select count(*) from public.bundles where vendor_id = v_vendor and deleted_at is null) >= 200 then
    return jsonb_build_object('ok', false, 'reason', 'too_many');
  end if;
  if char_length(v_name_ar) > 140 or char_length(v_name_en) > 140 or char_length(coalesce(p->>'description', '')) > 2000 then
    return jsonb_build_object('ok', false, 'reason', 'too_long'); end if;
  if v_price is not null and v_price <= 0 then return jsonb_build_object('ok', false, 'reason', 'price'); end if;
  if v_start is not null and v_end is not null and v_end <= v_start then return jsonb_build_object('ok', false, 'reason', 'dates'); end if;
  if v_image is not null and v_image is distinct from b.image_path and not exists (
       select 1 from public.media_files m where m.path = v_image and m.owner_id = auth.uid() and m.deleted_at is null) then
    return jsonb_build_object('ok', false, 'reason', 'image'); end if;
  if jsonb_typeof(p->'items') is distinct from 'array' or jsonb_array_length(p->'items') > 12 then
    return jsonb_build_object('ok', false, 'reason', 'items'); end if;

  if v_id is null then
    v_id := gen_random_uuid();
    insert into public.bundles (id, vendor_id, slug) values (v_id, v_vendor,
      left(coalesce(nullif(btrim(regexp_replace(lower(v_name_en), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'bundle'), 60) || '-' || left(replace(v_id::text, '-', ''), 8));
  end if;
  delete from public.bundle_items where bundle_id = v_id;
  for it in select * from jsonb_array_elements(p->'items') loop
    v_product := (it->>'product_id')::uuid; v_qty := coalesce((it->>'qty')::integer, 1);
    if v_qty not between 1 and 12 or not exists (
         select 1 from public.products where id = v_product and vendor_id = v_vendor and status = 'approved' and deleted_at is null) then
      raise exception 'bundle:items'; end if;
    v_ids := array(select v.id from public.variants v where v.product_id = v_product and v.is_active and v.deleted_at is null and v.price_piastres is not null
                    and v.id in (select x::uuid from jsonb_array_elements_text(coalesce(it->'variant_ids', '[]')) x));
    if cardinality(v_ids) = 0 then raise exception 'bundle:variants'; end if;
    insert into public.bundle_items (bundle_id, product_id, qty, position) values (v_id, v_product, v_qty, n);
    insert into public.bundle_item_variants (bundle_id, product_id, variant_id) select v_id, v_product, unnest(v_ids);
    n := n + 1; v_pieces := v_pieces + v_qty;
  end loop;
  if v_pieces > 12 then raise exception 'bundle:pieces'; end if;

  -- any edit needs a fresh review; a saved draft leaves the site until it is sent
  update public.bundles set name_ar = v_name_ar, name_en = v_name_en, description = btrim(coalesce(p->>'description', '')),
    image_path = v_image, price_piastres = v_price, starts_at = v_start, ends_at = v_end,
    status = case when status = 'changes' then 'changes' else 'draft' end where id = v_id;
  j := public.fn_bundle_json(v_id, false);
  if p_submit then
    if v_name_ar = '' or v_name_en = '' then raise exception 'bundle:name'; end if;
    if v_pieces < 2 then raise exception 'bundle:pieces'; end if;
    if v_price is null or v_price >= (j->>'total')::bigint then raise exception 'bundle:price'; end if;
    if v_end is not null and v_end <= now() then raise exception 'bundle:dates'; end if;
    if not public.vendor_can_sell(v_vendor) then raise exception 'bundle:store'; end if;
    update public.bundles set status = 'pending', submitted_at = now(), review_note = null, paused = false where id = v_id;
    perform public.fn_notify(a.id, 'bundle.pending', jsonb_build_object('bundle_id', v_id, 'name_ar', v_name_ar, 'name_en', v_name_en,
        'vendor', (select store_name_ar from public.vendors where id = v_vendor)))
      from public.profiles a where a.role = 'admin';
  end if;
  insert into public.audit_logs (actor, action, entity, entity_id, after)
    values (auth.uid(), case when p_submit then 'bundle.submit' else 'bundle.save' end, 'bundles', v_id::text, jsonb_build_object('price', v_price, 'pieces', v_pieces));
  return jsonb_build_object('ok', true, 'id', v_id);
exception when raise_exception then
  if sqlerrm like 'bundle:%' then return jsonb_build_object('ok', false, 'reason', substr(sqlerrm, 8)); end if;
  raise;
end $$;

create function public.fn_vendor_bundle_action(p_id uuid, p_action text)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_vendor uuid := public.own_vendor_id(); b public.bundles%rowtype; v_new uuid;
begin
  perform public.fn_assert_active_actor();
  perform public.fn_assert_my_store_operational();
  select * into b from public.bundles where id = p_id and vendor_id = v_vendor and deleted_at is null for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  if p_action in ('pause', 'resume') then
    if b.status <> 'approved' then return jsonb_build_object('ok', false, 'reason', 'not_published'); end if;
    update public.bundles set paused = (p_action = 'pause') where id = b.id;
  elsif p_action = 'archive' then
    update public.bundles set deleted_at = now() where id = b.id;
    delete from public.cart_bundles where bundle_id = b.id;
  elsif p_action = 'duplicate' then
    if (select count(*) from public.bundles where vendor_id = v_vendor and deleted_at is null) >= 200 then
      return jsonb_build_object('ok', false, 'reason', 'too_many'); end if;
    v_new := gen_random_uuid();
    insert into public.bundles (id, vendor_id, slug, name_ar, name_en, description, image_path, price_piastres)
      values (v_new, v_vendor, left(regexp_replace(b.slug, '-[0-9a-f]{8}$', ''), 60) || '-' || left(replace(v_new::text, '-', ''), 8),
              left(b.name_ar, 132) || case when b.name_ar <> '' then ' (نسخة)' else '' end, left(b.name_en, 132) || case when b.name_en <> '' then ' (copy)' else '' end,
              b.description, b.image_path, b.price_piastres);
    insert into public.bundle_items (bundle_id, product_id, qty, position) select v_new, product_id, qty, position from public.bundle_items where bundle_id = b.id;
    insert into public.bundle_item_variants (bundle_id, product_id, variant_id) select v_new, product_id, variant_id from public.bundle_item_variants where bundle_id = b.id;
  else
    return jsonb_build_object('ok', false, 'reason', 'bad_action');
  end if;
  insert into public.audit_logs (actor, action, entity, entity_id, after)
    values (auth.uid(), 'bundle.' || p_action, 'bundles', b.id::text, jsonb_build_object('new_id', v_new));
  return jsonb_build_object('ok', true, 'id', coalesce(v_new, b.id));
end $$;

-- ---------------------------------------------------------------------------
-- Admin (same permissions as product review)
-- ---------------------------------------------------------------------------

create function public.fn_admin_bundles()
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (public.has_permission('products.view') or public.has_permission('products.review')) then raise exception 'not allowed' using errcode = '42501'; end if;
  -- ponytail: newest 500, filtered in the page; move filters to SQL past that
  return (select coalesce(jsonb_agg(j order by (j->>'status' = 'pending') desc, coalesce(j->>'submitted_at', j->>'created_at') desc), '[]'::jsonb)
    from (select public.fn_bundle_json(b.id, false) as j from public.bundles b
           where b.deleted_at is null and b.status <> 'draft' order by b.created_at desc limit 500) s);
end $$;

create function public.fn_admin_bundle(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path to 'public' as $$
begin
  if not (public.has_permission('products.view') or public.has_permission('products.review')) then raise exception 'not allowed' using errcode = '42501'; end if;
  return (select public.fn_bundle_json(b.id, true) from public.bundles b where b.id = p_id and b.deleted_at is null);
end $$;

create function public.fn_admin_review_bundle(p_id uuid, p_decision text, p_note text default null)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare b public.bundles%rowtype; v_note text := nullif(btrim(coalesce(p_note, '')), ''); j jsonb; v_status text;
begin
  perform public.fn_assert_active_actor();
  if not public.has_permission('products.review') then raise exception 'not allowed' using errcode = '42501'; end if;
  v_status := case p_decision when 'approve' then 'approved' when 'changes' then 'changes' when 'reject' then 'rejected' end;
  if v_status is null then return jsonb_build_object('ok', false, 'reason', 'bad_action'); end if;
  select * into b from public.bundles where id = p_id and deleted_at is null for update;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  -- a published bundle can still be sent back or stopped
  if b.status <> 'pending' and not (b.status = 'approved' and p_decision <> 'approve') then return jsonb_build_object('ok', false, 'reason', 'not_pending'); end if;
  if p_decision <> 'approve' and v_note is null then return jsonb_build_object('ok', false, 'reason', 'note_required'); end if;
  if p_decision = 'approve' then
    j := public.fn_bundle_json(b.id, false);
    if b.price_piastres is null or b.price_piastres >= (j->>'total')::bigint then return jsonb_build_object('ok', false, 'reason', 'price'); end if;
  end if;
  update public.bundles set status = v_status, review_note = case when p_decision = 'approve' then null else left(v_note, 1000) end,
    reviewed_by = auth.uid(), reviewed_at = now(), published_at = case when p_decision = 'approve' then now() else published_at end where id = b.id;
  perform public.fn_notify((select owner_id from public.vendors where id = b.vendor_id), 'bundle.' || v_status,
    jsonb_build_object('bundle_id', b.id, 'name_ar', b.name_ar, 'name_en', b.name_en, 'reason', case when p_decision = 'approve' then null else v_note end));
  insert into public.audit_logs (actor, action, entity, entity_id, before, after)
    values (auth.uid(), 'bundle.review', 'bundles', b.id::text, jsonb_build_object('status', b.status), jsonb_build_object('status', v_status, 'note', v_note));
  return jsonb_build_object('ok', true, 'status', v_status);
end $$;

-- pending count for the admin sidebar badge
create function public.fn_admin_bundles_pending()
returns integer language sql stable security definer set search_path to 'public' as $$
  select case when public.has_permission('products.view') or public.has_permission('products.review')
    then (select count(*)::integer from public.bundles where status = 'pending' and deleted_at is null) else 0 end
$$;

-- ---------------------------------------------------------------------------
-- Who may call what
-- ---------------------------------------------------------------------------
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname in (
              'fn_bundle_json','fn_bundle_allocate','fn_bundle_lines','fn_bundle_order_rows','fn_bundle_order_blocked',
              'fn_bundles_public','fn_bundle_public','fn_bundle_peek','fn_cart_bundles_get','fn_cart_bundle_add','fn_cart_bundle_set',
              'fn_vendor_bundles','fn_vendor_bundle','fn_vendor_bundle_products','fn_vendor_save_bundle','fn_vendor_bundle_action',
              'fn_admin_bundles','fn_admin_bundle','fn_admin_review_bundle','fn_admin_bundles_pending')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
    if f.proname in ('fn_bundles_public','fn_bundle_public','fn_bundle_peek') then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    elsif f.proname not in ('fn_bundle_json','fn_bundle_allocate','fn_bundle_lines','fn_bundle_order_rows','fn_bundle_order_blocked') then
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;

-- == patched live functions ==
-- order creation: bundles become priced order rows (rest unchanged)
CREATE OR REPLACE FUNCTION public.fn_create_order(p_payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_addr jsonb := p_payload->'address';
  v_phone_alternate text := nullif(btrim(v_addr->>'phone_alternate'), '');
  v_method text := p_payload->>'payment_method';
  v_coupon_code text := nullif(trim(coalesce(p_payload->>'coupon_code', '')), '');
  v_attempt uuid := nullif(p_payload->>'attempt_key', '')::uuid;
  -- set only by fn_refund_make_exchange inside its own transaction
  v_exchange uuid := nullif(current_setting('etsawaa.exchange_request', true), '')::uuid;
  v_existing orders%rowtype;
  v_profile record;
  v_area record;
  r record;
  x record;
  v_it record;

  v_cod_cap integer := 500000;
  v_shipping integer;
  v_lines jsonb := '[]'::jsonb;          -- coupon validation lines
  v_rows jsonb := '[]'::jsonb;           -- priced rows for insertion
  v_row jsonb;
  v_subtotal integer := 0;

  v_vendor_ids uuid[] := '{}'::uuid[];
  v_vendor_mode boolean := false;        -- any vendor-shipped item

  v_coupon_row public.coupons%rowtype;
  v_product_coupon public.coupons%rowtype;
  v_coupon jsonb;
  v_discount integer := 0;               -- product-funded
  v_cd_discount integer := 0;            -- commission-funded (VO-22)
  v_free_shipping boolean := false;
  v_eligible_subtotal integer := 0;
  v_line_discount integer;
  v_running integer := 0;
  v_last_eligible integer := -1;

  v_total integer;
  v_cod_fee integer := 0;
  v_wallet_request bigint := 0;
  v_wallet_available bigint;
  v_wallet_paid integer := 0;
  v_wallet_full boolean := false;
  v_wallet_res jsonb;
  v_order_id uuid;
  v_number text;
  v_yy smallint;
  v_seq integer;
  v_group_id uuid;
  v_group_subtotal integer;
  v_group_discount integer;
  v_group_commission integer;
  v_commission_bps integer;
  v_rate numeric;
  v_event record;
  v_event_percent integer := 0;
  v_event_cap integer;
  v_unit integer;
  v_unavailable text := '';
  v_order_status text;
  v_vid uuid;
  v_i integer;
  v_count integer;
begin
  perform public.fn_assert_active_actor();
  if v_uid is null then
    return jsonb_build_object('ok', false, 'reason', 'auth_required');
  end if;
  -- L4 F-701ad3135b / L83 X-c51df77e30: the buyer must have accepted the current
  -- Terms (same predicate as fn_legal_status; enforced for direct RPC callers too)
  if exists (select 1 from public.legal_documents d where d.kind = 'terms' and d.is_current)
     and not exists (
       select 1 from public.legal_acceptances la
       join public.legal_documents d on d.id = la.document_id
       where la.user_id = v_uid and la.kind = 'terms' and d.kind = 'terms' and d.is_current
     ) then
    return jsonb_build_object('ok', false, 'reason', 'terms_required');
  end if;
  -- L84 X-24a4e5b15b: abandoned unpaid card orders stop holding coupon uses
  -- (a later payment retry records them again in fn_confirm_payment)
  delete from public.coupon_redemptions cr
   using public.orders o
   where cr.order_id = o.id
     and (
       (o.status = 'pending_payment' and o.created_at < now() - interval '24 hours')
       -- abandoned COD orders stay 'processing' from creation; release them after 7 days
       or (o.payment_method = 'cod' and o.payment_status = 'cod_pending'
           and o.status = 'processing' and o.created_at < now() - interval '7 days')
     );

  -- idempotency: the same attempt key resolves to the same order (no dupes)
  if v_attempt is not null then
    select * into v_existing from public.orders where attempt_key = v_attempt;
    if found and v_existing.user_id is distinct from v_uid then
      return jsonb_build_object('ok', false, 'reason', 'attempt_conflict');
    end if;
    if found then
      return jsonb_build_object('ok', true, 'order_id', v_existing.id,
        'number', v_existing.number, 'payment_method', v_existing.payment_method,
        'wallet_paid_piastres', v_existing.wallet_paid_piastres,
        'duplicate', true);
    end if;
  end if;

  -- exchange mode: the lines come from the approved request's replacements
  if v_exchange is not null and not exists (
       select 1 from public.refund_requests rq
        where rq.id = v_exchange and rq.user_id = v_uid and rq.status = 'approved'
          and rq.exchange_order_id is null) then
    return jsonb_build_object('ok', false, 'reason', 'bad_exchange');
  end if;
  if v_exchange is null then
    -- L55 F-52c2c9f1bb: bound the number of locked cart lines (same cap as fn_cart_add)
    select count(*) into v_count from public.cart_items where user_id = v_uid;
    if v_count > 60 then
      return jsonb_build_object('ok', false, 'reason', 'cart_too_large');
    end if;
    perform 1 from public.cart_items where user_id = v_uid order by variant_id for update;
    perform 1 from public.cart_bundles where user_id = v_uid order by id for update;
    v_unavailable := public.fn_bundle_order_blocked(v_uid);
  end if;

  if v_method not in ('kashier', 'cod', 'wallet') then
    return jsonb_build_object('ok', false, 'reason', 'bad_payment_method');
  end if;

  -- account email is the order email — taken from the profile, never the payload
  select email, coalesce(phone, '') into v_profile from public.profiles where id = v_uid;
  if v_profile.email is null or v_profile.email = '' then
    return jsonb_build_object('ok', false, 'reason', 'email_missing');
  end if;

  -- An alternate is optional; supplied numbers use the same format as the primary.
  if coalesce(trim(v_addr->>'full_name'), '') = ''
     or coalesce(trim(v_addr->>'address1'), '') = ''
     or coalesce(trim(v_addr->>'phone_primary'), '') = '' then
    return jsonb_build_object('ok', false, 'reason', 'address_incomplete');
  end if;
  if (v_addr->>'phone_primary') = v_phone_alternate then
    return jsonb_build_object('ok', false, 'reason', 'phones_equal');
  end if;
  if (v_addr->>'phone_primary') !~ '^\+201(0|1|2|5)[0-9]{8}$'
     or (v_phone_alternate is not null and v_phone_alternate !~ '^\+201(0|1|2|5)[0-9]{8}$') then
    return jsonb_build_object('ok', false, 'reason', 'phone_invalid');
  end if;

  select a.id, a.governorate_id, a.is_active, a.name_ar, a.name_en,
         g.is_active as gov_active, g.shipping_fee_piastres, g.name_ar as gov_ar, g.name_en as gov_en
    into v_area
    from public.areas a join public.governorates g on g.id = a.governorate_id
    where a.id = (v_addr->>'area_id')::bigint
      and a.governorate_id = (v_addr->>'governorate_id')::smallint;
  if not found or not v_area.is_active or not v_area.gov_active then
    return jsonb_build_object('ok', false, 'reason', 'area_unavailable');
  end if;
  v_shipping := v_area.shipping_fee_piastres;
  -- an exchange whose reason is not the customer's ships free (set only by
  -- fn_refund_make_exchange inside its own transaction)
  if coalesce(current_setting('etsawaa.exchange_free_shipping', true), '') = 'on' then
    v_shipping := 0;
  end if;

  -- COD cap from settings (default 5,000 EGP)
  select coalesce((s.value->>'cod_max_total_piastres')::integer, 500000) into v_cod_cap
    from public.settings s where s.key in ('payments', 'checkout') and s.value ? 'cod_max_total_piastres'
     order by (s.key = 'payments') desc limit 1;

  -- lock the cart + the variants (deterministic order avoids deadlocks)
  for r in
    select ci.variant_id, ci.qty, ci.product_id,
           v.stock, v.is_active, v.deleted_at as v_deleted, v.price_piastres,
           v.sale_price_piastres, v.option_key, v.sku, v.image_path,
           p.name_ar, p.name_en, p.status as p_status, p.deleted_at as p_deleted,
           p.shipping_mode, p.is_fragile, p.leaf_category_id, p.brand_id,
           p.vendor_id, coalesce(v.sale_starts_at, p.sale_starts_at) as sale_starts_at, coalesce(v.sale_ends_at, p.sale_ends_at) as sale_ends_at, p.event_hidden,
           ci.b_unit, ci.b_regular, ci.b_id, ci.b_line, ci.b_qty, ci.b_ar, ci.b_en
      from (select cti.variant_id, cti.qty, cti.product_id, null::integer as b_unit, null::integer as b_regular,
                   null::uuid as b_id, null::uuid as b_line, null::integer as b_qty, null::text as b_ar, null::text as b_en
              from public.cart_items cti
             where cti.user_id = v_uid and v_exchange is null
            union all
            -- bundles: one row per product with its share of the bundle price
            select br.variant_id, br.qty, br.product_id, br.unit, br.regular, br.bundle_id, br.bundle_line, br.bundle_qty, br.bundle_ar, br.bundle_en
              from public.fn_bundle_order_rows(v_uid) br where v_exchange is null
            union all
            select rpl.variant_id, rpl.qty, rpl.product_id, null, null, null, null, null, null, null from public.refund_replacements rpl
             where rpl.refund_request_id = v_exchange) ci
      join public.variants v on v.id = ci.variant_id
      join public.products p on p.id = ci.product_id
      order by ci.variant_id
        for update of v
  loop
    if r.p_deleted is not null or r.p_status <> 'approved'
       or r.v_deleted is not null or not r.is_active or r.price_piastres is null
       or not public.vendor_can_sell(r.vendor_id)
        or public.fn_packaging_order_cap_reached(r.vendor_id)
       or r.event_hidden
       or exists (select 1 from public.v_active_event_vendors aev
                  where aev.vendor_id = r.vendor_id and aev.status = 'refused') then
      v_unavailable := v_unavailable || case when v_unavailable = '' then '' else '، ' end || coalesce(nullif(r.name_ar, ''), r.name_en);
      continue;
    end if;
    if r.stock < r.qty then
      return jsonb_build_object('ok', false, 'reason', 'insufficient_stock',
        'variant_id', r.variant_id, 'stock', r.stock, 'name', r.name_ar);
    end if;

    -- unit price: variant sale (product-level window) then event discount —
    -- identical rules to v_storefront_products
    v_unit := r.price_piastres;
    if r.sale_price_piastres is not null
       and r.sale_starts_at is not null and r.sale_starts_at <= now()
       and (r.sale_ends_at is null or r.sale_ends_at > now()) then
      v_unit := least(r.price_piastres, r.sale_price_piastres);
    end if;
    select d.percent, d.max_discount_piastres into v_event_percent, v_event_cap
      from public.v_active_event_vendors aev
      join public.event_discounts d on d.event_id = aev.event_id
      where aev.vendor_id = r.vendor_id and aev.status = 'accepted'
        and ((d.scope = 'product' and d.ref_id = r.product_id)
          or (d.scope = 'category' and public.fn_category_within(r.leaf_category_id, d.ref_id)))
      order by (d.scope = 'product') desc, d.percent desc
      limit 1;
    if found and v_event_percent > 0 then
      -- max_discount_piastres caps the DISCOUNT, not the resulting price.
      -- (Previously this raised v_unit up to the cap, overcharging the customer
      -- whenever the discount exceeded it; least() also bounds the subtraction
      -- so int4 cannot overflow on ~21.5M+ EGP lines.)
      v_unit := v_unit - least(
        trunc(v_unit * v_event_percent / 100),
        coalesce(v_event_cap, v_unit)
      );
    end if;
    v_event_percent := 0; v_event_cap := null;
    -- a bundle piece already carries its final price (no event discount on top)
    if r.b_unit is not null then v_unit := r.b_unit; end if;

    v_rows := v_rows || jsonb_build_object(
      'variant_id', r.variant_id, 'product_id', r.product_id,
      'vendor_id', r.vendor_id, 'leaf_category_id', r.leaf_category_id,
      'brand_id', r.brand_id, 'name_ar', r.name_ar, 'name_en', r.name_en,
      'option_key', r.option_key, 'sku', r.sku,
      'image_path', coalesce(nullif(r.image_path, ''),
        (select pm.path from public.product_media pm
          where pm.product_id = r.product_id and pm.kind = 'image'
          order by pm.position limit 1)),
      'unit', v_unit, 'qty', r.qty, 'on_sale', v_unit < r.price_piastres or r.b_id is not null,
      'shipping_mode', r.shipping_mode, 'is_fragile', r.is_fragile,
      'bundle_id', r.b_id, 'bundle_line', r.b_line, 'bundle_qty', r.b_qty, 'bundle_ar', r.b_ar, 'bundle_en', r.b_en, 'regular', r.b_regular);
    v_subtotal := v_subtotal + v_unit * r.qty;
  end loop;

  if jsonb_array_length(v_rows) = 0 and v_unavailable = '' then
    return jsonb_build_object('ok', false, 'reason', 'empty_cart');
  end if;
  if v_unavailable <> '' then
    return jsonb_build_object('ok', false, 'reason', 'items_unavailable', 'names', v_unavailable);
  end if;
  -- the same option can be in the cart alone and inside bundles: check the sum
  for r in select (e->>'variant_id')::uuid as vid, sum((e->>'qty')::integer) as need, min(e->>'name_ar') as name
             from jsonb_array_elements(v_rows) e group by 1 having count(*) > 1
  loop
    select v.stock into v_count from public.variants v where v.id = r.vid;
    if v_count < r.need then
      return jsonb_build_object('ok', false, 'reason', 'insufficient_stock', 'variant_id', r.vid, 'stock', v_count, 'name', r.name);
    end if;
  end loop;

  -- vendor groups + vendor-shipped detection
  for x in select distinct (e->>'vendor_id')::uuid as vid,
                  bool_or((e->>'shipping_mode') = 'vendor') as is_vendor_mode
           from jsonb_array_elements(v_rows) e group by 1
  loop
    v_vendor_ids := v_vendor_ids || x.vid;
    if x.is_vendor_mode then v_vendor_mode := true; end if;
  end loop;

  -- coupon (same engine as the cart — server-side recalculation; lines carry
  -- the vendor's live commission rate for commission_percent quoting)
  if v_coupon_code is not null then
    for r in select je as ln from jsonb_array_elements(v_rows) je loop
      select coalesce(
          public.fn_vendor_line_commission((r.ln->>'vendor_id')::uuid, (r.ln->>'leaf_category_id')::uuid) * 100,
          (vl.rewards->>'commission_percent')::numeric * 100,
          500
        ) into v_commission_bps
        from public.vendors v left join public.vendor_levels vl on vl.id = v.level_id
       where v.id = (r.ln->>'vendor_id')::uuid;
      v_lines := v_lines || jsonb_build_object(
        'product_id', r.ln->>'product_id', 'vendor_id', r.ln->>'vendor_id',
        'leaf_category_id', r.ln->>'leaf_category_id', 'brand_id', r.ln->>'brand_id',
        'unit_price_piastres', (r.ln->>'unit')::integer, 'qty', (r.ln->>'qty')::integer,
        'on_sale', (r.ln->>'on_sale')::boolean,
        'commission_bps', v_commission_bps);
    end loop;
    -- serialize concurrent redemptions: lock the coupon and its paired coupon
    -- (id order, so two checkouts cannot deadlock) before the usage counts run
    perform 1 from public.coupons c
     where upper(c.code) = upper(v_coupon_code)
        or upper(c.code) = upper((select pc.pairs_with from public.coupons pc
                                   where upper(pc.code) = upper(v_coupon_code)
                                     and coalesce(pc.pairs_with, '') <> ''))
     order by c.id for update;
    v_coupon := public.fn_apply_coupon(v_coupon_code, v_lines);
    if not coalesce((v_coupon->>'ok')::boolean, false) then
      return jsonb_build_object('ok', false, 'reason', 'coupon_' || coalesce(v_coupon->>'reason', 'invalid'));
    end if;
    select * into v_coupon_row from public.coupons c where upper(c.code) = upper(v_coupon_code);
    v_discount := (v_coupon->>'product_discount_piastres')::integer;
    v_cd_discount := (v_coupon->>'commission_discount_piastres')::integer;
    v_free_shipping := coalesce((v_coupon->>'free_shipping')::boolean,false);
    SELECT * INTO v_product_coupon FROM public.coupons WHERE id = (v_coupon->>'product_coupon_id')::uuid;

    -- per-line eligibility for proportional allocation (same rules as the engine)
    v_i := 0;
    for r in select je as ln from jsonb_array_elements(v_lines) je loop
      if public.c_scope_ok(v_product_coupon.id, r.ln)
         and not (coalesce(v_product_coupon.exclude_sale_items,false) and (r.ln->>'on_sale')::boolean) then
        v_eligible_subtotal := v_eligible_subtotal + (r.ln->>'unit_price_piastres')::integer * (r.ln->>'qty')::integer;
        v_last_eligible := v_i;
      end if;
      v_i := v_i + 1;
    end loop;
    if v_free_shipping then v_shipping := 0; end if;
  end if;

  -- allocate the PRODUCT coupon across eligible lines proportionally; the
  -- remainder lands on the last eligible line so the sum matches exactly
  v_running := 0;
  v_i := 0;
  if v_discount > 0 and v_eligible_subtotal > 0 then
    for v_it in select je as ln from jsonb_array_elements(v_rows) je loop
      v_row := v_it.ln;
      v_line_discount := 0;
      declare
        v_line_total integer := (v_row->>'unit')::integer * (v_row->>'qty')::integer;
        v_is_eligible boolean;
      begin
        select public.c_scope_ok(v_product_coupon.id, jsonb_build_object(
                 'vendor_id', v_row->>'vendor_id', 'leaf_category_id', v_row->>'leaf_category_id',
                 'brand_id', v_row->>'brand_id', 'product_id', v_row->>'product_id'))
             and not (coalesce(v_product_coupon.exclude_sale_items,false) and (v_row->>'on_sale')::boolean)
          into v_is_eligible;
        if v_is_eligible and v_eligible_subtotal > 0 then
          if v_i = v_last_eligible then
            v_line_discount := v_discount - v_running; -- remainder on the last eligible line
          else
            v_line_discount := trunc(v_discount::numeric * v_line_total / v_eligible_subtotal)::integer;
          end if;
        end if;
      end;
      v_rows := jsonb_set(v_rows, array[v_i::text, 'coupon_discount'], to_jsonb(v_line_discount));
      v_running := v_running + v_line_discount;
      v_i := v_i + 1;
    end loop;
  else
    for v_it in select je as ln from jsonb_array_elements(v_rows) je loop
      v_rows := jsonb_set(v_rows, array[v_i::text, 'coupon_discount'], to_jsonb(0));
      v_i := v_i + 1;
    end loop;
  end if;

  -- The shared preview engine applies commission scope, exclusions, companion and cap.
  if v_coupon_row.type = 'commission_percent' and v_cd_discount > 0 then
    FOR v_i IN 0..jsonb_array_length(v_rows)-1 LOOP
      v_rows := jsonb_set(v_rows,array[v_i::text,'cd_discount'],
        coalesce(v_coupon->'commission_discounts'->v_i,'0'::jsonb));
    END LOOP;
  else
    declare
      v_j integer := 0;
    begin
      for v_it in select je as ln from jsonb_array_elements(v_rows) je loop
        v_rows := jsonb_set(v_rows, array[v_j::text, 'cd_discount'], to_jsonb(0));
        v_j := v_j + 1;
      end loop;
    end;
  end if;

  v_total := v_subtotal - v_discount - v_cd_discount + v_shipping;

  -- customer wallet: the amount asked for is capped to the balance and the
  -- total; 'wallet' as the method means the wallet must cover everything
  if p_payload ? 'wallet_piastres' then
    v_wallet_request := greatest(coalesce(nullif(p_payload->>'wallet_piastres', '')::bigint, 0), 0);
  end if;
  if v_method = 'wallet' then
    v_wallet_request := greatest(v_total, 0);
  end if;
  if v_wallet_request > 0 and v_total > 0 then
    perform public.fn_wallet_expire_gifts_for(v_uid);
    select coalesce(refund_piastres, 0) + coalesce(gift_piastres, 0)
      into v_wallet_available
      from public.customer_wallets where user_id = v_uid;
    v_wallet_request := least(v_wallet_request, coalesce(v_wallet_available, 0), v_total::bigint);
  else
    v_wallet_request := 0;
  end if;
  v_wallet_paid := v_wallet_request::integer;
  v_wallet_full := v_wallet_paid > 0 and v_wallet_paid = v_total;
  if v_method = 'wallet' and not v_wallet_full then
    return jsonb_build_object('ok', false, 'reason', 'insufficient_balance',
      'available_piastres', coalesce(v_wallet_available, 0));
  end if;
  if v_wallet_full then
    v_method := 'wallet';
  end if;

  -- COD rules (US-05/US-06): cap + vendor-shipped — decided here, server-side
  if v_method = 'cod' then
    if v_vendor_mode then
      return jsonb_build_object('ok', false, 'reason', 'cod_vendor_ship');
    end if;
    if coalesce((select (s.value->>'cod_enabled')::boolean from public.settings s where s.key = 'payments'), true) = false then
      return jsonb_build_object('ok', false, 'reason', 'cod_disabled');
    end if;
    if v_total - v_wallet_paid > v_cod_cap then
      return jsonb_build_object('ok', false, 'reason', 'cod_cap', 'cap_piastres', v_cod_cap);
    end if;
    -- cash on delivery fee (admin Payments settings, 10 EGP by default), added on top
    select greatest(coalesce((s.value->>'cod_fee_piastres')::numeric, 1000), 0)::integer
      into v_cod_fee from public.settings s where s.key = 'payments';
    v_cod_fee := coalesce(v_cod_fee, 1000);
    v_total := v_total + v_cod_fee;
  end if;

  -- shipment number ETS-YY-### — one per order, assigned exactly once
  v_yy := (extract(year from now())::integer % 100)::smallint;
  insert into public.order_sequences (year, last_seq) values (v_yy, 0)
    on conflict (year) do nothing;
  update public.order_sequences set last_seq = last_seq + 1
    where year = v_yy returning last_seq into v_seq;
  v_number := 'ETS-' || lpad(v_yy::text, 2, '0') || '-' || lpad(v_seq::text, 3, '0');

  -- an unpaid card order waits in pending_payment even when it has vendor-shipped
  -- groups; fn_confirm_payment puts it on hold / notifies the vendor once paid
  v_order_status := case when v_method = 'cod' then 'processing'::text
                         when v_wallet_full and v_vendor_mode then 'on_hold'
                         when v_wallet_full then 'processing'
                         else 'pending_payment' end;

  insert into public.orders (number, attempt_key, user_id, email,
      phone_primary, phone_alternate, ship_name, governorate_id, area_id,
      address1, address2, postal_code, status, payment_method, payment_status,
      subtotal_piastres, discount_piastres, shipping_fee_piastres, cod_fee_piastres, total_piastres,
      wallet_paid_piastres,
      coupon_id, coupon_code,
      -- L-20 delivery pin (optional; Egypt-bounds CHECKs guard values;
      -- coordinates are ADMIN/CARRIER-only — vendor snapshots never select them)
      shipping_lat, shipping_lng, shipping_geo_accuracy_m)
  values (v_number, v_attempt, v_uid, v_profile.email,
      v_addr->>'phone_primary', v_phone_alternate, v_addr->>'full_name',
      (v_addr->>'governorate_id')::smallint, (v_addr->>'area_id')::bigint,
      v_addr->>'address1', nullif(trim(coalesce(v_addr->>'address2', '')), ''),
      nullif(trim(coalesce(v_addr->>'postal_code', '')), ''),
      -- pin (only when both coordinates are numeric and inside Egypt)
      v_order_status, v_method,
      case when v_wallet_full then 'paid' when v_method = 'cod' then 'cod_pending' else 'unpaid' end,
      v_subtotal, v_discount + v_cd_discount, v_shipping, v_cod_fee, v_total,
      v_wallet_paid,
      case when v_coupon_row.id is not null then v_coupon_row.id end,
      trim(coalesce(v_coupon_code, '')
        || case when v_coupon_row.type = 'commission_percent'
                and coalesce(v_coupon_row.pairs_with, '') <> '' then '+' || v_coupon_row.pairs_with else '' end),
      -- L-20 delivery pin (optional; Egypt-bounds CHECKs guard the values;
      -- coordinates are ADMIN/CARRIER-only — vendor snapshots never select them)
      case when jsonb_typeof(v_addr->'lat') = 'number'
           and jsonb_typeof(v_addr->'lng') = 'number'
           and (v_addr->>'lat')::double precision between 21.0 and 31.8
           and (v_addr->>'lng')::double precision between 24.0 and 37.0
          then (v_addr->>'lat')::double precision end,
      case when jsonb_typeof(v_addr->'lat') = 'number'
           and jsonb_typeof(v_addr->'lng') = 'number'
           and (v_addr->>'lat')::double precision between 21.0 and 31.8
           and (v_addr->>'lng')::double precision between 24.0 and 37.0
          then (v_addr->>'lng')::double precision end,
      case when jsonb_typeof(v_addr->'geo_accuracy') = 'number'
           and (v_addr->>'geo_accuracy')::int between 1 and 5000
          then (v_addr->>'geo_accuracy')::int end)
  returning id into v_order_id;

  -- one group per vendor; commission from the vendor's level rewards (bps)
  foreach v_vid in array v_vendor_ids loop
    v_group_subtotal := 0; v_group_discount := 0; v_group_commission := 0;
    select coalesce((vl.rewards->>'commission_percent')::numeric, 5) into v_rate
      from public.vendors v left join public.vendor_levels vl on vl.id = v.level_id
      where v.id = v_vid;
    v_commission_bps := round(coalesce(v_rate, 5) * 100)::integer;

    insert into public.order_vendor_groups (order_id, vendor_id, status,
        shipping_mode, vendor_ship_status)
    values (v_order_id, v_vid,
        case when v_method = 'cod' then 'preparing' else 'pending' end,
        case when exists (
          select 1 from jsonb_array_elements(v_rows) e
          where (e->>'vendor_id')::uuid = v_vid and (e->>'shipping_mode') = 'vendor'
        ) then 'vendor' else 'platform' end,
        case when exists (
          select 1 from jsonb_array_elements(v_rows) e
          where (e->>'vendor_id')::uuid = v_vid and (e->>'shipping_mode') = 'vendor'
        ) then 'pending_admin' else 'not_required' end)
    returning id into v_group_id;

    for v_it in select je as ln from jsonb_array_elements(v_rows) je where (je->>'vendor_id')::uuid = v_vid loop
      v_row := v_it.ln;
      declare
        v_line_total integer := (v_row->>'unit')::integer * (v_row->>'qty')::integer;
        v_line_discount integer := coalesce((v_row->>'coupon_discount')::integer, 0);
        v_line_cd integer := coalesce((v_row->>'cd_discount')::integer, 0);
        -- commission on the price after the PRODUCT discount; the
        -- commission-funded coupon eats FROM that commission (vendor keeps
        -- the full net line — VO-22)
        -- H-08: the LEAF's effective percent (its own row, else the nearest
        -- ancestor override) beats the vendor level default for THIS line
        v_line_bps integer := coalesce(
          (select round(public.fn_vendor_line_commission((v_row->>'vendor_id')::uuid, (v_row->>'leaf_category_id')::uuid) * 100)::integer),
          v_commission_bps,
          500
        );
        v_commission integer := greatest(
          trunc((v_line_total - v_line_discount)::bigint * v_line_bps / 10000)::integer
            - v_line_cd, 0);
      begin
        insert into public.order_items (order_id, group_id, vendor_id, variant_id,
            product_id, leaf_category_id, product_name_ar, product_name_en,
            option_key, sku, image_path, unit_price_piastres, qty,
            line_total_piastres, coupon_discount_piastres, commission_piastres,
            commission_rate_bps, is_fragile,
            bundle_id, bundle_line, bundle_qty, bundle_name_ar, bundle_name_en, regular_unit_piastres)
        values (v_order_id, v_group_id, v_vid, (v_row->>'variant_id')::uuid,
            (v_row->>'product_id')::uuid, (v_row->>'leaf_category_id')::uuid,
            coalesce(v_row->>'name_ar', ''), coalesce(v_row->>'name_en', ''),
            coalesce(v_row->>'option_key', ''), v_row->>'sku', v_row->>'image_path',
            (v_row->>'unit')::integer, (v_row->>'qty')::integer,
            v_line_total, v_line_discount + v_line_cd, v_commission, v_line_bps,
            coalesce((v_row->>'is_fragile')::boolean, false),
            (v_row->>'bundle_id')::uuid, (v_row->>'bundle_line')::uuid, (v_row->>'bundle_qty')::integer,
            v_row->>'bundle_ar', v_row->>'bundle_en', (v_row->>'regular')::integer);

        v_group_subtotal := v_group_subtotal + v_line_total;
        v_group_discount := v_group_discount + v_line_discount + v_line_cd;
        v_group_commission := v_group_commission + v_commission;

        -- stock decrement (variant rows are locked above)
        update public.variants set stock = stock - (v_row->>'qty')::integer
          where id = (v_row->>'variant_id')::uuid;
      end;
    end loop;

    update public.order_vendor_groups
      set items_subtotal_piastres = v_group_subtotal,
          discount_piastres = v_group_discount,
          commission_piastres = v_group_commission
      where id = v_group_id;
  end loop;

  -- coupon redemption (counts toward max_uses inside the transaction)
  if v_coupon_row.id is not null then
    insert into public.coupon_redemptions (coupon_id, user_id, order_id)
    values (v_coupon_row.id, v_uid, v_order_id);
  end if;
  -- the paired product coupon is consumed too (its caps were checked above)
  if v_product_coupon.id is not null and v_product_coupon.id is distinct from v_coupon_row.id then
    insert into public.coupon_redemptions (coupon_id, user_id, order_id)
    values (v_product_coupon.id, v_uid, v_order_id);
  end if;

  -- purchased lines leave the cart (an exchange never used it)
  if v_exchange is null then
    delete from public.cart_items where user_id = v_uid;
    delete from public.cart_bundles where user_id = v_uid;
  end if;

  -- the wallet part is taken inside this transaction (gift lots first)
  if v_wallet_paid > 0 then
    v_wallet_res := public.fn_wallet_spend(v_uid, v_wallet_paid, v_order_id,
      'order:' || v_order_id::text);
    if not coalesce((v_wallet_res->>'ok')::boolean, false) then
      raise exception 'wallet_spend_failed:%', coalesce(v_wallet_res->>'reason', 'unknown');
    end if;
  end if;

  insert into public.order_status_history (order_id, status, note, actor)
  values (v_order_id, v_order_status,
          case when v_wallet_full then 'payment_confirmed_wallet' else 'order_created' end, v_uid);

  return jsonb_build_object('ok', true, 'order_id', v_order_id, 'number', v_number,
    'payment_method', v_method, 'status', v_order_status, 'wallet_paid_piastres', v_wallet_paid,
    'cod_fee_piastres', v_cod_fee);
exception
  when others then
    -- transaction rolls back automatically; surface the real cause
    return jsonb_build_object('ok', false, 'reason', 'server_error',
      'detail', sqlerrm);
end $function$;

-- merchant account switch: allow the bundle screens
CREATE OR REPLACE FUNCTION public.fn_request_guard()
  RETURNS void
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
 AS $function$
 declare
   c jsonb := public.fn_switch_claims();
   v_method text;
   v_path text;
   v_rpc text;
   v_write boolean := false;
   -- read-only RPCs the vendor panel calls
   c_read constant text[] := array['fn_vendor_bundles','fn_vendor_bundle','fn_vendor_bundle_products',
     'fn_viewer_context','fn_my_permissions','has_permission','own_vendor_id','fn_legal_status',
     'fn_category_uses_shades','fn_media_usage','fn_my_achievements','fn_packaging_settings',
     'fn_related_products','fn_search_did_you_mean','fn_size_options_for','fn_store_private_preview',
     'fn_storefront_facet_defs','fn_vendor_analytics','fn_vendor_category_rates','fn_vendor_config',
     'fn_vendor_dashboard_cards','fn_vendor_deferred_status','fn_vendor_event_overview',
     'fn_vendor_my_featured_slots','fn_vendor_order_counts',
     'fn_vendor_orders_page','fn_vendor_shipping_blocked','fn_vendor_wallet_view'];
   -- changes a support member may make for the merchant: no money, no signatures, no identity
   c_write constant text[] := array['fn_vendor_save_bundle','fn_vendor_bundle_action',
     'fn_archive_product','fn_clone_product','fn_save_children','fn_save_product','fn_submit_product',
     'fn_vendor_add_color','fn_vendor_propose_brand','fn_vendor_reopen_product',
     'fn_vendor_request_store_change','fn_vendor_cancel_store_change','fn_vendor_set_featured',
     'fn_vendor_set_fulfillment','fn_vendor_set_team_listing','fn_vendor_event_opt',
     'fn_request_vendor_shipping'];
 begin
   if c is null then return; end if;
   if not public.fn_switch_valid((c ->> 'switch_id')::uuid, (c ->> 'switch_staff')::uuid, (c ->> 'sub')::uuid) then
     raise sqlstate 'PT403' using message = 'switch_invalid';
   end if;
   v_method := upper(coalesce(current_setting('request.method', true), ''));
   v_path := coalesce(current_setting('request.path', true), '');
   v_rpc := substring(v_path from '/rpc/([A-Za-z0-9_]+)$');
   if v_rpc is not null then
     if v_rpc = any (c_write) then v_write := true;
     elsif not (v_rpc = any (c_read)) then
       raise sqlstate 'PT403' using message = 'switch_blocked';
     end if;
   elsif v_method not in ('GET', 'HEAD') then
     if (v_path ~ '/vendors$' and v_method = 'PATCH') or v_path ~ '/(media_files|media_folders)$' then
       v_write := true;
     else
       raise sqlstate 'PT403' using message = 'switch_blocked';
     end if;
   end if;
   if v_write then
     insert into public.audit_logs (actor, action, entity, entity_id, after)
       values (auth.uid(), 'switch.write', coalesce(v_rpc, ltrim(v_path, '/')), null,
               jsonb_build_object('method', v_method, 'path', v_path));
   end if;
 end $function$;

commit;
