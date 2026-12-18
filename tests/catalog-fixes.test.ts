/**
 * SQL regression tests for supabase/migrations/20261218000070_catalog_fixes.sql.
 * Each PGlite fixture loads the exact CREATE OR REPLACE statements extracted
 * from the migration, over minimal stubs of the objects they touch.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationSql = readFileSync(
  new URL("../supabase/migrations/20261218000070_catalog_fixes.sql", import.meta.url),
  "utf8",
);
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

function fnSql(name: string): string {
  const match = migrationSql.match(
    new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$function\\$\\s*;`),
  );
  if (!match) throw new Error(`missing function ${name} in migration`);
  return match[0];
}

function viewSql(): string {
  const start = migrationSql.indexOf("CREATE OR REPLACE VIEW public.v_storefront_products AS");
  const end = migrationSql.indexOf("\n\n-- #90 #115", start);
  if (start < 0 || end < 0) throw new Error("missing v_storefront_products view in migration");
  return migrationSql.slice(start, end).trim();
}

test("catalog migration text: wrapped in a transaction, LF only, all guards present", () => {
  assert.match(migrationSql, /^begin;\s/);
  assert.match(migrationSql, /\ncommit;\s*$/);
  assert.ok(!migrationSql.includes("\r"));
  assert.match(migrationSql, /axis % is repeated/);
  assert.match(migrationSql, /axis % repeats an option/);
  assert.match(migrationSql, /too many variant combinations \(max %\)/);
  assert.match(migrationSql, /new\.rejected_final\s+:= old\.rejected_final/);
  assert.match(migrationSql, /new\.review_note\s+:= old\.review_note/);
  assert.match(migrationSql, /new\.rejected_final\s+:= false/);
  assert.match(migrationSql, /product_rejected_final: this product was rejected permanently/);
  assert.match(migrationSql, /too many attribute filters \(max 10\)/);
  assert.match(migrationSql, /too many option filters \(max 50\)/);
  assert.match(migrationSql, /v_status not in \('draft', 'rejected'\)/);
  assert.match(migrationSql, /for update of p/);
  assert.match(migrationSql, /AND \(NOT p\.event_hidden\)/);
  assert.match(migrationSql, /aev\.status = 'refused'::text/);
  assert.doesNotMatch(fnSql("fn_vendor_reopen_product"), /store_members/);
});

test("migration view excludes event-hidden and refused-event products", async () => {
  const db = new PGlite();
  const owner = uuid(1);
  try {
    await db.exec(`
      create table products(
        id uuid primary key, slug_ar text, slug_en text, name_ar text, name_en text, short_ar text, short_en text,
        leaf_category_id uuid, brand_id uuid, vendor_id uuid,
        featured_permanent boolean not null default false, featured_until timestamptz, featured_by_vendor boolean not null default false,
        event_hidden boolean not null default false, published_at timestamptz, created_at timestamptz not null default now(),
        status text, deleted_at timestamptz, sale_starts_at timestamptz, sale_ends_at timestamptz
      );
      create table vendors(
        id uuid primary key, slug text, store_name_ar text, store_name_en text, logo_path text, level_id uuid,
        status text, verification_status text, hidden_from_listings boolean not null default false,
        team_products_hidden boolean not null default false, owner_id uuid
      );
      create table categories(id uuid primary key, name_ar text, name_en text, slug_ar text, slug_en text, path text);
      create table brands(id uuid primary key, name_ar text, name_en text);
      create table vendor_levels(id uuid primary key, name_ar text, name_en text, icon text);
      create table product_media(product_id uuid, kind text, path text, position integer);
      create table variants(
        id uuid primary key default gen_random_uuid(), product_id uuid, group_id uuid, deleted_at timestamptz,
        is_active boolean not null default true, price_piastres integer, sale_price_piastres integer,
        sale_starts_at timestamptz, sale_ends_at timestamptz, stock integer not null default 0
      );
      create table reviews(product_id uuid, rating numeric, status text);
      create table variant_groups(
        id uuid primary key default gen_random_uuid(), product_id uuid, deleted_at timestamptz,
        shade_option_id uuid, color_option_id uuid, sort integer not null default 0
      );
      create table attribute_options(id uuid primary key, color_hex text, shade_code text, label_ar text, label_en text);
      create table variant_group_media(group_id uuid, path text, position integer);
      create table order_items(product_id uuid, qty integer, order_id uuid);
      create table orders(id uuid primary key, status text);
      create table product_home_picks(product_id uuid, section text, starts_at timestamptz, ends_at timestamptz);
      create table ad_campaigns(product_id uuid, status text, ends_at timestamptz, placement text, package_id uuid);
      create table ad_packages(id uuid primary key, placement text);
      create table profiles(id uuid primary key, role text);
      create table event_discounts(event_id uuid, scope text, ref_id uuid, percent integer, max_discount_piastres integer);
      create table v_active_event_vendors(vendor_id uuid, event_id uuid, status text);
      create function public.fn_vendor_featured_slots(uuid) returns integer language sql stable as $$ select 0 $$;
      create function public.fn_category_within(uuid, uuid) returns boolean language sql stable as $$ select $1 = $2 $$;
      insert into vendors(id, slug, store_name_ar, store_name_en, status, verification_status, owner_id) values
        ('${uuid(10)}', 's1', 'متجر', 'Store', 'active', 'verified', '${owner}'),
        ('${uuid(11)}', 's2', 'متجر', 'Store', 'active', 'verified', '${owner}');
      insert into categories values ('${uuid(20)}', 'عطور', 'Perfumes', 'p', 'p', '/${uuid(20)}');
      insert into products(id, vendor_id, name_ar, name_en, leaf_category_id, status, event_hidden) values
        ('${uuid(30)}', '${uuid(10)}', 'ظاهر', 'Visible', '${uuid(20)}', 'approved', false),
        ('${uuid(31)}', '${uuid(10)}', 'مخفي', 'Hidden', '${uuid(20)}', 'approved', true),
        ('${uuid(32)}', '${uuid(11)}', 'مرفوض', 'Refused', '${uuid(20)}', 'approved', false),
        ('${uuid(33)}', '${uuid(10)}', 'عادي', 'Normal', '${uuid(20)}', 'approved', false);
      insert into v_active_event_vendors values
        ('${uuid(10)}', '${uuid(40)}', 'accepted'),
        ('${uuid(11)}', '${uuid(40)}', 'refused');
      insert into event_discounts values ('${uuid(40)}', 'category', '${uuid(20)}', 10, 5000);
      insert into variants(product_id, price_piastres, stock) values
        ('${uuid(30)}', 10000, 3), ('${uuid(31)}', 10000, 3), ('${uuid(32)}', 10000, 3), ('${uuid(33)}', 10000, 3);
    `);
    await db.exec(viewSql());
    const rows = (await db.query<{ id: string; is_listable: boolean; event_percent: number; event_max_piastres: number }>(
      "select id, is_listable, event_percent, event_max_piastres from public.v_storefront_products order by id",
    )).rows;
    assert.deepEqual(rows.map((r) => r.id), [uuid(30), uuid(33)]);
    assert.equal(rows[0]!.is_listable, true);
    assert.equal(rows[0]!.event_percent, 10);
    assert.equal(rows[0]!.event_max_piastres, 5000);
  } finally {
    await db.close();
  }
});

test("fn_products_guard_privileged preserves moderation fields, resets inserts and locks rejected_final", async () => {
  const db = new PGlite();
  const admin = uuid(1);
  const vendor = uuid(10);
  const otherVendor = uuid(11);
  const lockedId = uuid(20);
  const draftId = uuid(21);
  const insertedId = uuid(22);
  try {
    await db.exec(`
      create role authenticated;
      create function public.has_permission(p text) returns boolean language sql stable as $$
        select current_setting('test.permission', true) is not distinct from p $$;
      create table products(
        id uuid primary key, vendor_id uuid, status text, name_ar text,
        featured_permanent boolean not null default false, featured_until timestamptz, featured_by_vendor boolean not null default false,
        event_hidden boolean not null default false, published_at timestamptz, submitted_at timestamptz,
        rejection_reason text, admin_note text, source text, deleted_at timestamptz, created_at timestamptz not null default now(),
        rejected_final boolean not null default false, review_note text, reviewed_at timestamptz, reviewed_by uuid
      );
      grant select, insert, update on products to authenticated;
      ${fnSql("fn_products_guard_privileged")}
      create trigger trg_products_guard_privileged before insert or update on products
        for each row execute function public.fn_products_guard_privileged();
      insert into products(id, vendor_id, status, name_ar, rejected_final, review_note, reviewed_at, reviewed_by, created_at) values
        ('${lockedId}', '${vendor}', 'rejected', 'locked', true, 'final', now(), '${admin}', '2020-01-01T00:00:00Z'),
        ('${draftId}', '${vendor}', 'draft', 'draft', false, 'original note', now(), '${admin}', '2020-01-01T00:00:00Z');
      update products set
        featured_permanent = true, featured_until = now() + interval '1 day', featured_by_vendor = true,
        event_hidden = true, published_at = now(), submitted_at = now(), rejection_reason = 'orig', admin_note = 'orig',
        source = 'platform'
      where id = '${draftId}';
    `);
    await db.exec("set role authenticated; set test.permission = ''");

    await assert.rejects(
      () => db.query(`update products set rejected_final = false, review_note = null, reviewed_at = null, reviewed_by = null, deleted_at = now() where id = '${lockedId}'`),
      /product_rejected_final/,
    );
    const locked = (await db.query<{ rejected_final: boolean; review_note: string; reviewed_at: unknown; reviewed_by: string; deleted_at: string | null }>(
      `select rejected_final, review_note, reviewed_at, reviewed_by, deleted_at from products where id = '${lockedId}'`,
    )).rows[0]!;
    assert.equal(locked.rejected_final, true);
    assert.equal(locked.review_note, "final");
    assert.ok(locked.reviewed_at);
    assert.equal(locked.reviewed_by, admin);
    assert.equal(locked.deleted_at, null);

    await db.query(`
      update products set
        name_ar = 'changed', status = 'rejected',
        rejected_final = true, review_note = 'forged', reviewed_at = null, reviewed_by = null,
        event_hidden = false, featured_permanent = false, featured_until = null, featured_by_vendor = false,
        published_at = null, submitted_at = null, rejection_reason = null, admin_note = null,
        source = 'spoof', created_at = '2030-01-01T00:00:00Z', vendor_id = '${otherVendor}', deleted_at = now()
      where id = '${draftId}'
    `);
    const protectedRow = (await db.query<{ ok: boolean }>(`
      select (
        name_ar = 'changed' and status = 'rejected' and rejected_final = false
        and review_note = 'original note' and reviewed_at is not null and reviewed_by = '${admin}'
        and event_hidden = true and featured_permanent = true and featured_until is not null and featured_by_vendor = true
        and published_at is not null and submitted_at is not null and rejection_reason = 'orig' and admin_note = 'orig'
        and source = 'platform' and created_at = '2020-01-01T00:00:00Z'::timestamptz
        and vendor_id = '${vendor}' and deleted_at is null
      ) as ok
      from products where id = '${draftId}'
    `)).rows[0]!;
    assert.equal(protectedRow.ok, true);

    await db.query(`
      insert into products(
        id, vendor_id, status, name_ar, rejected_final, review_note, reviewed_at, reviewed_by,
        event_hidden, featured_permanent, featured_until, featured_by_vendor, published_at, submitted_at,
        rejection_reason, admin_note, source, deleted_at, created_at
      ) values (
        '${insertedId}', '${vendor}', 'draft', 'inserted', true, 'forged', now(), '${admin}',
        true, true, now(), true, now(), now(), 'bad', 'bad', 'admin', now(), '2000-01-01T00:00:00Z'
      )
    `);
    const inserted = (await db.query<{ ok: boolean }>(`
      select (
        rejected_final = false and review_note is null and reviewed_at is null and reviewed_by is null
        and event_hidden = false and featured_permanent = false and featured_until is null and featured_by_vendor = false
        and published_at is null and submitted_at is null and rejection_reason is null and admin_note is null
        and source = 'vendor' and deleted_at is null and created_at > '2001-01-01'::timestamptz
      ) as ok
      from products where id = '${insertedId}'
    `)).rows[0]!;
    assert.equal(inserted.ok, true);

    await db.exec("set test.permission = 'products.edit'");
    await db.query(`update products set rejected_final = true, review_note = 'admin note' where id = '${insertedId}'`);
    const edited = (await db.query<{ rejected_final: boolean; review_note: string }>(
      `select rejected_final, review_note from products where id = '${insertedId}'`,
    )).rows[0]!;
    assert.equal(edited.rejected_final, true);
    assert.equal(edited.review_note, "admin note");
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});

test("fn_restore_variants requires draft/rejected and fn_vendor_reopen_product requires the owner", async () => {
  const db = new PGlite();
  const owner = uuid(1);
  const staff = uuid(2);
  const suspended = uuid(3);
  const vendor = uuid(10);
  const suspendedVendor = uuid(11);
  const draftProduct = uuid(20);
  const approvedProduct = uuid(21);
  const rejectedProduct = uuid(22);
  const reopenProduct = uuid(23);
  const staffProduct = uuid(24);
  const suspendedProduct = uuid(25);
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.fn_assert_active_actor() returns void language plpgsql as $$ begin end $$;
      create function public.fn_assert_my_store_operational() returns void language plpgsql stable as $$
      begin
        if exists (select 1 from public.vendors where owner_id = auth.uid() and status = 'suspended') then
          raise exception 'store_suspended' using errcode = 'P0001';
        end if;
        if exists (select 1 from public.vendors where owner_id = auth.uid() and status in ('rejected', 'declined')) then
          raise exception 'onboarding_locked' using errcode = 'P0001';
        end if;
      end $$;
      create table vendors(id uuid primary key, owner_id uuid, status text);
      create table store_members(vendor_id uuid, user_id uuid);
      create table products(
        id uuid primary key, vendor_id uuid, status text, deleted_at timestamptz, submitted_at timestamptz, updated_at timestamptz
      );
      create table variants(id uuid primary key default gen_random_uuid(), product_id uuid, option_key text, deleted_at timestamptz);
      create table audit_logs(actor uuid, action text, entity text, entity_id text, before jsonb, after jsonb);
      insert into vendors values ('${vendor}', '${owner}', 'active'), ('${suspendedVendor}', '${suspended}', 'suspended');
      insert into store_members values ('${vendor}', '${staff}');
      insert into products values
        ('${draftProduct}', '${vendor}', 'draft', null, null, now()),
        ('${approvedProduct}', '${vendor}', 'approved', null, now(), now()),
        ('${rejectedProduct}', '${vendor}', 'rejected', null, null, now()),
        ('${reopenProduct}', '${vendor}', 'approved', null, now(), now()),
        ('${staffProduct}', '${vendor}', 'approved', null, now(), now()),
        ('${suspendedProduct}', '${suspendedVendor}', 'approved', null, now(), now());
      insert into variants(product_id, option_key, deleted_at) values
        ('${draftProduct}', 'k1', now()),
        ('${approvedProduct}', 'k2', now()),
        ('${rejectedProduct}', 'k3', now());
      ${fnSql("fn_restore_variants")}
      ${fnSql("fn_vendor_reopen_product")}
    `);

    await db.exec(`set test.uid = '${owner}'`);
    assert.equal((await db.query<{ n: number }>(`select fn_restore_variants('${draftProduct}', array['k1']) as n`)).rows[0]!.n, 1);
    assert.equal((await db.query<{ deleted_at: string | null }>(`select deleted_at from variants where option_key = 'k1'`)).rows[0]!.deleted_at, null);
    await assert.rejects(
      () => db.query(`select fn_restore_variants('${approvedProduct}', array['k2'])`),
      /variants are locked for products in status approved/,
    );
    assert.notEqual((await db.query<{ deleted_at: string | null }>(`select deleted_at from variants where option_key = 'k2'`)).rows[0]!.deleted_at, null);
    assert.equal((await db.query<{ n: number }>(`select fn_restore_variants('${rejectedProduct}', array['k3']) as n`)).rows[0]!.n, 1);

    await db.exec(`set test.uid = '${staff}'`);
    await assert.rejects(
      () => db.query(`select fn_restore_variants('${draftProduct}', array['k1'])`),
      /not your product/,
    );

    await db.exec(`set test.uid = '${owner}'`);
    const reopened = (await db.query<{ r: { ok: boolean; from: string } }>(`select fn_vendor_reopen_product('${reopenProduct}') as r`)).rows[0]!.r;
    assert.deepEqual(reopened, { ok: true, from: "approved" });
    const after = (await db.query<{ status: string; submitted_at: string | null }>(`select status, submitted_at from products where id = '${reopenProduct}'`)).rows[0]!;
    assert.equal(after.status, "draft");
    assert.equal(after.submitted_at, null);
    assert.equal((await db.query<{ action: string }>(`select action from audit_logs order by action`)).rows[0]!.action, "product.reopened");
    const draftReopen = (await db.query<{ r: { ok: boolean; reason: string; status: string } }>(`select fn_vendor_reopen_product('${draftProduct}') as r`)).rows[0]!.r;
    assert.deepEqual(draftReopen, { ok: false, reason: "not_reopenable", status: "draft" });

    await db.exec(`set test.uid = '${staff}'`);
    await assert.rejects(() => db.query(`select fn_vendor_reopen_product('${staffProduct}')`), /not your product/);
    assert.equal((await db.query<{ status: string }>(`select status from products where id = '${staffProduct}'`)).rows[0]!.status, "approved");

    await db.exec(`set test.uid = '${suspended}'`);
    await assert.rejects(() => db.query(`select fn_vendor_reopen_product('${suspendedProduct}')`), /store_suspended/);
  } finally {
    await db.close();
  }
});

test("fn_generate_variants rejects duplicate axes/options and caps combinations", async () => {
  const db = new PGlite();
  const owner = uuid(1);
  const vendor = uuid(10);
  const product = uuid(20);
  const a1 = uuid(30);
  const a2 = uuid(31);
  const a3 = uuid(32);
  const a4 = uuid(33);
  const o1 = uuid(40);
  const o2 = uuid(41);
  const o3 = uuid(42);
  const o4 = uuid(43);
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.fn_assert_active_actor() returns void language plpgsql as $$ begin end $$;
      create function public.fn_attr_in_template(uuid, uuid) returns boolean language sql stable as $$ select true $$;
      create table vendors(id uuid primary key, owner_id uuid);
      create table products(id uuid primary key, vendor_id uuid, status text, leaf_category_id uuid);
      create table attribute_defs(id uuid primary key, code text, is_variant_axis boolean not null default true, deleted_at timestamptz);
      create table attribute_options(id uuid primary key, attribute_id uuid, deleted_at timestamptz);
      create table variants(
        id uuid primary key default gen_random_uuid(), product_id uuid, option_key text, option_ids uuid[],
        price_piastres integer, sale_price_piastres integer, deleted_at timestamptz
      );
      create table audit_logs(actor uuid, action text, entity text, entity_id text, after jsonb);
      insert into vendors values ('${vendor}', '${owner}');
      insert into products values ('${product}', '${vendor}', 'draft', '${uuid(50)}');
      insert into attribute_defs(id, code) values
        ('${a1}', 'color'), ('${a2}', 'size'), ('${a3}', 'x'), ('${a4}', 'y');
      insert into attribute_options values
        ('${o1}', '${a1}', null), ('${o2}', '${a1}', null),
        ('${o3}', '${a2}', null), ('${o4}', '${a2}', null);
      insert into attribute_options(attribute_id, id)
        select '${a3}', gen_random_uuid() from generate_series(1, 15);
      insert into attribute_options(attribute_id, id)
        select '${a4}', gen_random_uuid() from generate_series(1, 15);
      set test.uid = '${owner}';
      ${fnSql("fn_generate_variants")}
    `);
    const gen = async (axes: unknown) => (await db.query<{ r: Record<string, unknown> }>(
      "select fn_generate_variants($1::uuid, $2::jsonb) as r",
      [product, JSON.stringify(axes)],
    )).rows[0]!.r;

    await assert.rejects(
      () => gen([
        { attribute_id: a1, option_ids: [o1] },
        { attribute_id: a1, option_ids: [o2] },
      ]),
      /axis color is repeated/,
    );
    await assert.rejects(
      () => gen([{ attribute_id: a1, option_ids: [o1, o1] }]),
      /axis color repeats an option/,
    );
    const big = (await db.query<{ axes: unknown }>(`
      select jsonb_build_array(
        jsonb_build_object('attribute_id', '${a3}', 'option_ids', (select jsonb_agg(id::text) from attribute_options where attribute_id = '${a3}')),
        jsonb_build_object('attribute_id', '${a4}', 'option_ids', (select jsonb_agg(id::text) from attribute_options where attribute_id = '${a4}'))
      ) as axes
    `)).rows[0]!.axes;
    await assert.rejects(() => gen(big), /too many variant combinations \(max 200\)/);
    assert.equal(Number((await db.query<{ n: number }>("select count(*)::int as n from variants")).rows[0]!.n), 0);

    const valid = await gen([
      { attribute_id: a1, option_ids: [o1, o2] },
      { attribute_id: a2, option_ids: [o3, o4] },
    ]);
    assert.equal(valid.inserted, 4);
    assert.equal(Number((await db.query<{ n: number }>("select count(*)::int as n from variants where deleted_at is null")).rows[0]!.n), 4);

    const shrunk = await gen([
      { attribute_id: a1, option_ids: [o1] },
      { attribute_id: a2, option_ids: [o3] },
    ]);
    assert.equal(shrunk.inserted, 0);
    assert.equal(shrunk.removed, 3);
    assert.equal(Number((await db.query<{ n: number }>("select count(*)::int as n from variants where deleted_at is null")).rows[0]!.n), 1);
  } finally {
    await db.close();
  }
});

test("fn_search_products caps p_attrs and prices events as base minus capped discount", async () => {
  const db = new PGlite();
  const attr = uuid(90);
  const opt = uuid(91);
  try {
    await db.exec(`
      create table v_storefront_products(
        id uuid primary key, name_ar text, name_en text, brand_name_ar text, brand_name_en text,
        category_name_ar text, category_name_en text, store_name_ar text, store_name_en text,
        leaf_category_id uuid, brand_id uuid, min_price_piastres integer, min_sale_price_piastres integer,
        has_sale boolean not null default false, event_percent integer not null default 0,
        event_max_piastres integer, stock_total integer not null default 0, rating_avg numeric, rating_count integer not null default 0,
        is_listable boolean not null default true, is_featured boolean not null default false,
        published_at timestamptz, max_discount_percent integer not null default 0, sold_count integer not null default 0
      );
      create table categories(id uuid primary key, path text, is_active boolean, deleted_at timestamptz, parent_id uuid);
      create table brands(id uuid primary key, thumb_path text);
      create table product_facets(product_id uuid, attribute_id uuid, option_id uuid);
      create table v_storefront_categories(
        id uuid primary key, parent_id uuid, depth integer, path text, slug_ar text, slug_en text,
        name_ar text, name_en text, sort integer
      );
      create table v_storefront_facet_defs(
        attribute_id uuid, code text, type text, unit text, sort integer, label_ar text, label_en text, leaf_category_id uuid
      );
      create table v_storefront_facet_options(
        option_id uuid primary key, attribute_id uuid, label_ar text, label_en text, color_hex text, sort integer
      );
      create function public.fn_search_match(p_hay text, p_q text) returns boolean language sql immutable as $$ select false $$;
      create function public.fn_tsv_match(p_id uuid, p_q text) returns boolean language sql stable as $$ select false $$;
      create function public.fn_search_shade_hit(p_product uuid, p_hay text, p_q text) returns jsonb language sql stable as $$ select null::jsonb $$;
      insert into v_storefront_products(id, name_ar, name_en, store_name_ar, store_name_en, min_price_piastres, event_percent, event_max_piastres, stock_total, is_listable, published_at) values
        ('${uuid(1)}', 'أ', 'A', 'متجر', 'Store', 200000, 10, 5000, 5, true, now()),
        ('${uuid(2)}', 'ب', 'B', 'متجر', 'Store', 200000, 10, 50000, 5, true, now()),
        ('${uuid(3)}', 'ج', 'C', 'متجر', 'Store', 150000, 0, null, 5, true, now()),
        ('${uuid(4)}', 'د', 'D', 'متجر', 'Store', 999, 33, null, 5, true, now());
      insert into product_facets values ('${uuid(1)}', '${attr}', '${opt}');
      ${fnSql("fn_search_products")}
    `);

    const tooManyAttrs = Array.from({ length: 11 }, () => ({ attribute_id: uuid(100), option_ids: [] }));
    await assert.rejects(
      () => db.query("select fn_search_products(p_attrs => $1::jsonb)", [JSON.stringify(tooManyAttrs)]),
      /too many attribute filters/,
    );
    const tooManyOptions = [{ attribute_id: attr, option_ids: Array.from({ length: 51 }, () => String(opt)) }];
    await assert.rejects(
      () => db.query("select fn_search_products(p_attrs => $1::jsonb)", [JSON.stringify(tooManyOptions)]),
      /too many option filters/,
    );

    const result = (await db.query<{ r: { total: number; items: Array<Record<string, unknown>> } }>(
      "select fn_search_products(p_sort => 'price_asc') as r",
    )).rows[0]!.r;
    assert.equal(Number(result.total), 4);
    const prices = Object.fromEntries(result.items.map((item) => [String(item.id), Number(item.event_price_piastres)]));
    assert.deepEqual(prices, {
      [uuid(1)]: 195000, // 200000 - min(20000, 5000)
      [uuid(2)]: 180000, // cap above the discount does not bind
      [uuid(4)]: 670, // 999 - trunc(999*33/100)
      [uuid(3)]: 150000,
    });
    assert.deepEqual(result.items.map((item) => String(item.id)), [uuid(4), uuid(3), uuid(2), uuid(1)]);

    const filtered = (await db.query<{ r: { total: number; items: Array<Record<string, unknown>> } }>(
      "select fn_search_products(p_attrs => $1::jsonb) as r",
      [JSON.stringify([{ attribute_id: attr, option_ids: [opt] }])],
    )).rows[0]!.r;
    assert.deepEqual(filtered.items.map((item) => String(item.id)), [uuid(1)]);
  } finally {
    await db.close();
  }
});
