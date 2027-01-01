/**
 * Regression tests for supabase/migrations/20261219000050_low_product_save_limits.sql
 * (L8 F-c261964364, L91 F-f351a70b15, L99 X-7c6eaaa548, L107 F-430b8d3df6).
 * Each PGlite case loads the exact functions from the migration over minimal stubs.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationSql = readFileSync(
  new URL("../supabase/migrations/20261219000050_low_product_save_limits.sql", import.meta.url),
  "utf8",
);
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

// the newest fn_save_children (only its stock conflict rule changed)
const childrenSql = readFileSync(
  new URL("../supabase/migrations/20270101000010_readd_removed_size.sql", import.meta.url),
  "utf8",
);

function fnSql(name: string): string {
  const match = (name === "fn_save_children" ? childrenSql : migrationSql).match(
    new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$function\\$\\s*;`),
  );
  if (!match) throw new Error(`missing function ${name} in migration`);
  return match[0];
}

const STUBS = `
  create schema auth;
  create function auth.uid() returns uuid language sql stable
    as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
  create function public.fn_assert_active_actor() returns void language plpgsql as $$ begin end $$;
  create function public.fn_assert_my_store_operational() returns void language plpgsql as $$ begin end $$;
  create function public.has_permission(p text) returns boolean language sql stable
    as $$ select current_setting('test.permission', true) is not distinct from p $$;
  create function public.fn_vendor_shipping_blocked(uuid) returns boolean language sql stable
    as $$ select false $$;
  create function public.fn_product_slug(text) returns text language sql stable
    as $$ select 'slug' $$;
  create function public.fn_attr_in_template(uuid, uuid) returns boolean language sql stable
    as $$ select true $$;
  create function public.fn_category_uses_shades(uuid) returns boolean language sql stable
    as $$ select false $$;

  create table public.vendors(id uuid primary key, owner_id uuid, status text);
  create table public.products(
    id uuid primary key default gen_random_uuid(), vendor_id uuid, status text default 'draft',
    deleted_at timestamptz, name_ar text, name_en text, desc_ar text, desc_en text,
    short_ar text, short_en text, leaf_category_id uuid, brand_id uuid, is_fragile boolean,
    shipping_mode text, shipping_class text, weight_g integer, dims jsonb, size_chart jsonb,
    sale_starts_at timestamptz, sale_ends_at timestamptz, slug_ar text, slug_en text,
    specs jsonb, submitted_at timestamptz, published_at timestamptz,
    rejected_final boolean not null default false, updated_at timestamptz not null default now()
  );
  create table public.categories(id uuid primary key, parent_id uuid, is_active boolean, deleted_at timestamptz, path text);
  create table public.brands(id uuid primary key, is_active boolean, review_status text, deleted_at timestamptz);
  create table public.brand_categories(brand_id uuid, category_id uuid);
  create table public.attribute_defs(
    id uuid primary key, code text, type text, unit text, is_multi boolean, is_filterable boolean,
    deleted_at timestamptz, category_id uuid
  );
  create table public.attribute_options(
    id uuid primary key default gen_random_uuid(), attribute_id uuid, product_id uuid, code text,
    shade_code text, label_ar text, label_en text, color_hex text, sort integer,
    is_custom boolean, created_by uuid, created_at timestamptz not null default now(), deleted_at timestamptz
  );
  create table public.category_attributes(category_id uuid, attribute_id uuid, allowed_option_ids uuid[]);
  create table public.product_attribute_values(
    product_id uuid, attribute_id uuid, option_id uuid, option_ids uuid[], value_text text,
    value_text_en text, value_number numeric, value_bool boolean
  );
  create table public.product_facets(product_id uuid, attribute_id uuid, option_id uuid);
  create table public.product_media(
    product_id uuid, kind text, path text, position integer,
    unique(product_id, path)
  );
  create table public.tags(id uuid primary key, deleted_at timestamptz);
  create table public.product_tags(product_id uuid, tag_id uuid);
  create table public.variant_groups(
    id uuid primary key default gen_random_uuid(), product_id uuid, color_option_id uuid,
    price_piastres integer, sale_price_piastres integer, sale_starts_at timestamptz,
    sale_ends_at timestamptz, sort integer, deleted_at timestamptz, shade_option_id uuid
  );
  create table public.variant_group_media(
    group_id uuid, path text, position integer,
    unique(group_id, path)
  );
  create table public.variants(
    id uuid primary key default gen_random_uuid(), product_id uuid, group_id uuid,
    option_key text, option_ids uuid[], size_option_id uuid, ram_option_id uuid,
    sku text, sku_custom boolean, price_piastres integer, sale_price_piastres integer,
    sale_starts_at timestamptz, sale_ends_at timestamptz, stock integer not null default 0,
    image_path text, is_active boolean not null default true, deleted_at timestamptz,
    updated_at timestamptz not null default now(), created_at timestamptz not null default now()
  );
  create table public.audit_logs(actor uuid, action text, entity text, entity_id text, after jsonb);
`;

async function setActor(db: PGlite, uid: string, permission = "") {
  await db.query("select set_config('test.uid', $1, false)", [uid]);
  await db.query("select set_config('test.permission', $1, false)", [permission]);
}

test("low product save migration: transaction wrapper, LF only, guards present", () => {
  assert.match(migrationSql, /^begin;\s/);
  assert.match(migrationSql, /\ncommit;\s*$/);
  assert.ok(!migrationSql.includes("\r"));
  assert.match(migrationSql, /fn_save_product\(p_product jsonb, p_id uuid DEFAULT NULL::uuid\)/);
  assert.match(migrationSql, /fn_save_children\(p_product_id uuid, p_children jsonb\)/);
  assert.doesNotMatch(migrationSql, /fn_save_variants\s*\(/);
  assert.match(migrationSql, /where x\.ord <= 30/);
  assert.match(migrationSql, /bad_media_path: image path is not owned by this account/);
  assert.match(migrationSql, /v_path !~ '\^u\/\[0-9a-fA-F-\]\{36\}\/\[A-Za-z0-9\._-\]\+\$'/);
  assert.match(migrationSql, /img !~ '\^u\/\[0-9a-fA-F-\]\{36\}\/\[A-Za-z0-9\._-\]\+\$'/);
  assert.match(migrationSql, /v_path like '%\.\.%'/);
  assert.match(migrationSql, /img like '%\.\.%'/);
  assert.match(migrationSql, /too many child variants \(max %\)/);
  assert.match(migrationSql, /too many variants \(max %\)/);
  assert.match(migrationSql, /v_max_groups constant integer := 50/);
  assert.match(migrationSql, /v_max_variants constant integer := 200/);
  assert.match(migrationSql, /v_is_admin/);
  for (const name of ["fn_save_product", "fn_save_children"]) {
    const fn = fnSql(name);
    assert.match(fn, /SECURITY DEFINER/);
    assert.match(fn, /SET search_path TO 'public'/);
    assert.match(fn, /perform public\.fn_assert_active_actor\(\);/);
  }
});

test("fn_save_product caps size_chart rows at 30", async () => {
  const db = new PGlite();
  const owner = uuid(1);
  const vendor = uuid(10);
  const product = uuid(20);
  try {
    await db.exec(STUBS);
    await db.exec(fnSql("fn_save_product"));
    await db.exec(`
      insert into vendors(id, owner_id, status) values ('${vendor}', '${owner}', 'active');
      insert into products(id, vendor_id, status, name_ar) values ('${product}', '${vendor}', 'draft', 'p');
    `);
    await setActor(db, owner);
    const rows = Array.from({ length: 100 }, (_, i) => ({ size: String(i + 1), values: { chest: "1" } }));
    const payload = { size_chart: { garment: "top", rows, note_ar: "ملاحظة" } };
    await db.query("select public.fn_save_product($1::jsonb, $2::uuid)", [JSON.stringify(payload), product]);
    const saved = (await db.query<{ size_chart: { rows: Array<{ size: string }> }; note_ar: string }>(
      `select size_chart from products where id = '${product}'`,
    )).rows[0]!;
    assert.equal(saved.size_chart.rows.length, 30);
    assert.equal(saved.size_chart.rows[0]!.size, "1");
    assert.equal(saved.size_chart.rows[29]!.size, "30");

    // a normal small chart is stored untouched, and null clears it
    await db.query("select public.fn_save_product($1::jsonb, $2::uuid)", [
      JSON.stringify({ size_chart: { garment: "top", rows: rows.slice(0, 2) } }), product,
    ]);
    const small = (await db.query<{ size_chart: { rows: unknown[] } }>(
      `select size_chart from products where id = '${product}'`,
    )).rows[0]!;
    assert.equal(small.size_chart.rows.length, 2);
    await db.query("select public.fn_save_product($1::jsonb, $2::uuid)", [
      JSON.stringify({ size_chart: null }), product,
    ]);
    const cleared = (await db.query<{ size_chart: unknown }>(
      `select size_chart from products where id = '${product}'`,
    )).rows[0]!;
    assert.equal(cleared.size_chart, null);
  } finally {
    await db.close();
  }
});

test("fn_save_product validates media path ownership and keeps admin/existing paths working", async () => {
  const db = new PGlite();
  const owner = uuid(1);
  const admin = uuid(2);
  const other = uuid(3);
  const vendor = uuid(10);
  const product = uuid(20);
  const ownPath = `u/${owner}/own.webp`;
  const adminPath = `u/${admin}/admin.webp`;
  const otherPath = `u/${other}/other.webp`;
  try {
    await db.exec(STUBS);
    await db.exec(fnSql("fn_save_product"));
    await db.exec(`
      insert into vendors(id, owner_id, status) values ('${vendor}', '${owner}', 'active');
      insert into products(id, vendor_id, status, name_ar) values ('${product}', '${vendor}', 'draft', 'p');
    `);
    await setActor(db, owner);
    const save = async (media: Array<{ kind?: string; path: string }>) =>
      db.query("select public.fn_save_product($1::jsonb, $2::uuid)", [
        JSON.stringify({ media }), product,
      ]);

    // vendor's own upload prefix: allowed (including reusing their own library image)
    await save([{ kind: "image", path: ownPath }]);
    const ownRows = (await db.query<{ path: string; kind: string }>(
      `select path, kind from product_media where product_id = '${product}'`,
    )).rows;
    assert.deepEqual(ownRows, [{ path: ownPath, kind: "image" }]);

    // another owner's path, traversal, nested path, and non-u/ paths are rejected
    for (const bad of [
      otherPath,
      `u/${other}/../x.webp`,
      `u/${owner}/../x.webp`,
      `u/${owner}/sub/x.webp`,
      `../u/${owner}/x.webp`,
      `brands/x.webp`,
      "",
    ]) {
      await assert.rejects(
        () => save([{ kind: "image", path: bad }]),
        /bad_media_path/,
        `path should be rejected: ${bad}`,
      );
    }
    // the failed saves rolled back: the own path is still attached
    assert.equal((await db.query<{ n: number }>(
      `select count(*)::int as n from product_media where product_id = '${product}'`,
    )).rows[0]!.n, 1);

    // staff with products.edit may edit the product's media (keeps vendor path, adds own)
    await setActor(db, admin, "products.edit");
    await save([{ kind: "image", path: ownPath }, { kind: "image", path: adminPath }]);
    const adminRows = (await db.query<{ path: string }>(
      `select path from product_media where product_id = '${product}' order by position`,
    )).rows.map((r) => r.path);
    assert.deepEqual(adminRows, [ownPath, adminPath]);

    // the vendor can keep the admin-added media already on the product, but not add new others'
    await setActor(db, owner);
    await save([{ kind: "image", path: ownPath }, { kind: "image", path: adminPath }]);
    await assert.rejects(() => save([{ kind: "image", path: otherPath }]), /bad_media_path/);
  } finally {
    await db.close();
  }
});

test("fn_save_children caps groups/variants and validates variant image paths", async () => {
  const db = new PGlite();
  const owner = uuid(1);
  const admin = uuid(2);
  const other = uuid(3);
  const vendor = uuid(10);
  const product = uuid(20);
  const ownPath = `u/${owner}/own.webp`;
  const adminPath = `u/${admin}/admin.webp`;
  const otherPath = `u/${other}/other.webp`;
  try {
    await db.exec(STUBS);
    await db.exec(fnSql("fn_save_children"));
    await db.exec(`
      insert into vendors(id, owner_id, status) values ('${vendor}', '${owner}', 'active');
      insert into products(id, vendor_id, status, name_ar) values ('${product}', '${vendor}', 'draft', 'p');
    `);
    await setActor(db, owner);
    const saveChildren = async (children: unknown) =>
      db.query("select public.fn_save_children($1::uuid, $2::jsonb)", [
        product, JSON.stringify(children),
      ]);
    const child = (
      images: string[],
      sizes: Array<{ size_option_id: string; stock: number; original_stock?: number }> = [{ size_option_id: uuid(30), stock: 1 }],
    ) => ({
      price_piastres: 1000, images, sizes,
    });

    // own path accepted
    await saveChildren([child([ownPath])]);
    const ownRows = (await db.query<{ path: string }>(
      `select m.path from variant_group_media m join variant_groups g on g.id = m.group_id where g.product_id = '${product}' and g.deleted_at is null`,
    )).rows;
    assert.deepEqual(ownRows, [{ path: ownPath }]);

    // forged owner / traversal / malformed paths rejected
    for (const bad of [otherPath, `u/${owner}/../x.webp`, `../u/${owner}/x.webp`, `u/${owner}/a/b.webp`, `brands/x.webp`]) {
      await assert.rejects(
        () => saveChildren([child([bad])]),
        /bad_media_path/,
        `path should be rejected: ${bad}`,
      );
    }

    // admin save with own path, then vendor resave keeping that existing path works
    await setActor(db, admin, "products.edit");
    await saveChildren([child([ownPath, adminPath], [{ size_option_id: uuid(31), stock: 2 }])]);
    await setActor(db, owner);
    await saveChildren([child([adminPath], [{ size_option_id: uuid(31), stock: 2, original_stock: 2 }])]);
    assert.deepEqual((await db.query<{ path: string }>(
      `select m.path from variant_group_media m join variant_groups g on g.id = m.group_id where g.product_id = '${product}' and g.deleted_at is null`,
    )).rows, [{ path: adminPath }]);

    // caps: 51 child groups and 201 variant rows are rejected
    const tooManyGroups = Array.from({ length: 51 }, (_, i) =>
      child([], [{ size_option_id: uuid(100 + i), stock: 1 }]));
    await assert.rejects(() => saveChildren(tooManyGroups), /too many child variants \(max 50\)/);
    const tooManySizes = child([], Array.from({ length: 201 }, (_, i) => ({
      size_option_id: uuid(300 + i), stock: 1,
    })));
    await assert.rejects(() => saveChildren([tooManySizes]), /too many variants \(max 200\)/);
  } finally {
    await db.close();
  }
});

test("fn_save_children: a removed size can come back, a stock the page has not seen is never overwritten", async () => {
  const db = new PGlite();
  const owner = uuid(1);
  const product = uuid(20);
  const [s41, s45] = [uuid(41), uuid(45)];
  try {
    await db.exec(STUBS);
    await db.exec(fnSql("fn_save_children"));
    await db.exec(`
      insert into vendors(id, owner_id, status) values ('${uuid(10)}', '${owner}', 'active');
      insert into products(id, vendor_id, status, name_ar) values ('${product}', '${uuid(10)}', 'draft', 'p');
    `);
    await setActor(db, owner);
    type Size = { size_option_id: string; stock: number; original_stock?: number };
    const save = async (...sizes: Size[]) => {
      const res = await db.query<{ r: { children: Array<{ id: string }> } }>(
        "select public.fn_save_children($1::uuid, $2::jsonb) as r",
        [product, JSON.stringify([{ price_piastres: 1000, images: [], sizes }])],
      );
      return res.rows[0]!.r.children;
    };
    const live = async () => (await db.query<{ size: string; stock: number }>(
      `select size_option_id as size, stock from variants where product_id = '${product}' and deleted_at is null order by size_option_id`,
    )).rows.map((r) => [r.size, r.stock]);

    // autosave caught size 45 alone, then the seller's real choice: 45 is removed
    await save({ size_option_id: s45, stock: 0 });
    await save({ size_option_id: s41, stock: 2 });
    // adding 45 back with a stock is accepted
    await save({ size_option_id: s41, stock: 2, original_stock: 2 }, { size_option_id: s45, stock: 2 });
    assert.deepEqual(await live(), [[s41, 2], [s45, 2]]);

    // the same save sent twice (its answer was lost) is not a conflict
    await save({ size_option_id: s41, stock: 2 }, { size_option_id: s45, stock: 2 });
    assert.deepEqual(await live(), [[s41, 2], [s45, 2]]);

    // a sale changed the stock: an older page must not put it back
    await db.exec(`update variants set stock = 1 where size_option_id = '${s41}' and deleted_at is null`);
    await assert.rejects(() => save({ size_option_id: s41, stock: 5, original_stock: 2 }, { size_option_id: s45, stock: 2, original_stock: 2 }), /stock_conflict/);
    await assert.rejects(() => save({ size_option_id: s41, stock: 5 }, { size_option_id: s45, stock: 2, original_stock: 2 }), /stock_conflict/);
    assert.deepEqual(await live(), [[s41, 1], [s45, 2]]);

    // removed elsewhere while this page still shows it with another stock: refused too
    await save({ size_option_id: s41, stock: 1, original_stock: 1 });
    await assert.rejects(() => save({ size_option_id: s41, stock: 1, original_stock: 1 }, { size_option_id: s45, stock: 7, original_stock: 9 }), /stock_conflict/);
  } finally {
    await db.close();
  }
});
