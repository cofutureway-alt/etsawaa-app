/**
 * Regression tests for supabase/migrations/20261219000030_low_roles_vendor_catalog.sql
 * (L51, L52, L53, L56, L57, L58, L66, L67, L71, L72, L73, L74, L75, L79, L80, L81).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const sql = readFileSync(
  new URL("../supabase/migrations/20261219000030_low_roles_vendor_catalog.sql", import.meta.url),
  "utf8",
);
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

function fnSql(name: string): string {
  const match = sql.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$function\\$;`));
  assert.ok(match, `missing function ${name}`);
  return match[0];
}

function assertCommentAbove(name: string, ...tokens: string[]) {
  const at = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.ok(at >= 0, `${name} is replaced`);
  const before = sql.slice(Math.max(0, at - 700), at);
  assert.match(before, /-- L\d+/, `${name} has a finding comment`);
  for (const token of tokens) assert.ok(before.includes(token), `${name} comment names ${token}`);
}

test("text: transaction, LF endings, finding ids and focused guards", () => {
  assert.match(sql, /^begin;\n/);
  assert.match(sql, /\ncommit;\n$/);
  assert.ok(!sql.includes("\r"));
  for (const token of [
    "L51", "F-d7ecd0be7c", "L53", "F-bb66dba4e8", "L52", "F-b49a05decc", "L56", "F-7ddeaab3c4",
    "L57", "F-b1adb4137d", "L58", "X-c528e85509", "L66", "F-06ca5eeddb", "L67", "F-cd386265d6",
    "L73", "X-4311e14c03", "L71", "X-dce9584392", "L72", "F-ccc4b60d58", "L74", "X-594e9c1a48",
    "L75", "X-b5566a4f0a", "L79", "F-68ef8f9c22", "L80", "X-e421d594ce", "L81", "F-896be7f7a2",
    "L77", "X-b01af564e7",
  ]) {
    assert.ok(sql.includes(token), `migration mentions ${token}`);
  }
  assertCommentAbove("fn_goal_progress", "L51", "F-d7ecd0be7c", "L53", "F-bb66dba4e8");
  assertCommentAbove("fn_vendor_set_featured", "L52", "F-b49a05decc", "L56", "F-7ddeaab3c4", "L57", "F-b1adb4137d");
  assertCommentAbove("fn_guard_store_settings", "L58", "X-c528e85509");
  assertCommentAbove("fn_vendor_propose_brand", "L66", "F-06ca5eeddb", "L67", "F-cd386265d6", "L73", "X-4311e14c03");
  assertCommentAbove("fn_store_private_preview", "L71", "X-dce9584392");
  assertCommentAbove("fn_admin_set_verification", "L72", "F-ccc4b60d58");
  assertCommentAbove("fn_vendor_add_color", "L74", "X-594e9c1a48");
  assertCommentAbove("fn_vendor_service_feedback", "L75", "X-b5566a4f0a");
  assertCommentAbove("fn_vendor_mark_service_card", "L75", "X-b5566a4f0a");
  assertCommentAbove("fn_vendor_cancel_service_order", "L75", "X-b5566a4f0a");
  assertCommentAbove("fn_vendor_id_verified", "L79", "F-68ef8f9c22");
  assertCommentAbove("fn_admin_review_vendor", "L79", "F-68ef8f9c22");
  assertCommentAbove("fn_clone_product", "L80", "X-e421d594ce");

  const goal = fnSql("fn_goal_progress");
  assert.match(goal, /auth\.uid\(\) is not null/);
  assert.match(goal, /public\.is_admin\(\) or p_vendor = public\.own_vendor_id\(\)/);
  assert.match(sql, /revoke execute on function public\.fn_goal_progress\(uuid, text, numeric\) from public, anon, authenticated;/);
  assert.match(sql, /revoke execute on function public\.fn_goals_met\(uuid, uuid, uuid\) from public, anon, authenticated;/);
  assert.ok(!sql.includes("CREATE OR REPLACE FUNCTION public.fn_goals_met("));

  const featured = fnSql("fn_vendor_set_featured");
  const lockAt = featured.indexOf("perform 1 from public.vendors where id = v_vendor for update;");
  assert.ok(lockAt > 0);
  assert.ok(lockAt < featured.indexOf("public.fn_vendor_featured_slots(v_vendor)"));

  const policyStart = sql.indexOf("create policy vendors_update_own on public.vendors");
  const policyBlock = sql.slice(policyStart, sql.indexOf("-- L58", policyStart));
  assert.ok((policyBlock.match(/status not in \('suspended', 'declined'\)/g) ?? []).length >= 2);
  assert.match(policyBlock, /role in \('vendor', 'admin', 'staff'\)/);
  assert.match(sql, /drop policy if exists vendors_update_own on public\.vendors;/);
  const guard = fnSql("fn_guard_store_settings");
  assert.match(guard, /old\.status = 'declined'/);
  assert.match(guard, /raise exception 'onboarding_locked'/);
  assert.match(guard, /public\.has_permission\('vendors\.edit'\)/);
  assert.match(guard, /old\.status <> 'active'/);
  assert.match(guard, /public\.fn_store_review_fields\(\)/);

  const brand = fnSql("fn_vendor_propose_brand");
  assert.ok(brand.indexOf("perform public.fn_assert_active_actor();") < brand.indexOf("perform public.fn_assert_my_store_operational();"));
  const approved = brand.slice(
    brand.indexOf("if v_exist.is_active and v_exist.review_status = 'approved' then"),
    brand.indexOf("elsif v_exist.review_status = 'pending' then"),
  );
  assert.ok(approved.includes("'existing', true"));
  assert.ok(!approved.includes("insert into public.brand_categories"));
  const pending = brand.slice(
    brand.indexOf("elsif v_exist.review_status = 'pending' then"),
    brand.indexOf("select count(*) into v_count"),
  );
  assert.ok(pending.includes("'pending', true"));
  assert.ok(!pending.includes("insert into public.brand_categories"));
  assert.match(brand, /insert into public\.brand_categories \(brand_id, category_id\) values \(v_id, v_target\);/);

  const preview = fnSql("fn_store_private_preview");
  assert.match(preview, /and not public\.has_permission\('vendors\.view'\)/);
  assert.ok(!preview.includes("role in ('admin', 'staff')"));
  assert.match(preview, /store_members/);

  const verification = fnSql("fn_admin_set_verification");
  assert.match(verification, /perform public\.fn_resume_vendor_grace_variants\(v\.id\);/);
  assert.ok(!verification.includes("update public.variants"));

  const addColor = fnSql("fn_vendor_add_color");
  assert.ok(addColor.indexOf("perform public.fn_assert_active_actor();") < addColor.indexOf("perform public.fn_assert_my_store_operational();"));
  assert.match(addColor, /join public\.vendors v on v\.id = m\.vendor_id\s+where m\.user_id = v_user and v\.status = 'active'/);
  assert.match(addColor, /insert into public\.attribute_options/);

  for (const name of ["fn_vendor_service_feedback", "fn_vendor_mark_service_card", "fn_vendor_cancel_service_order"]) {
    const body = fnSql(name);
    const active = body.indexOf("perform public.fn_assert_active_actor();");
    const operational = body.indexOf("perform public.fn_assert_my_store_operational();");
    assert.ok(active >= 0 && operational > active, `${name} adds the operational guard`);
  }

  const idVerified = fnSql("fn_vendor_id_verified");
  assert.match(idVerified, /count\(\*\) >= 2/);
  assert.match(idVerified, /bool_and\(status = 'verified'\)/);
  const review = fnSql("fn_admin_review_vendor");
  assert.match(review, /coalesce\(array_length\(v_ids, 1\), 0\) < 2/);
  assert.match(review, /raise exception 'national_id_required'/);

  const clone = fnSql("fn_clone_product");
  assert.match(clone, /public\.has_permission\('products\.edit'\) and public\.has_permission\('products\.create'\)/);
  assert.match(clone, /select 1 from public\.vendors where id = v_src\.vendor_id and owner_id = v_user/);

  const policySql = sql.slice(sql.indexOf("alter policy attribute_options_read on"), sql.lastIndexOf("commit;"));
  assert.equal((policySql.match(/alter policy attribute_options_read/g) ?? []).length, 2);
  assert.ok((policySql.match(/public\.product_is_public\(product_id\)/g) ?? []).length >= 2);
  assert.ok((policySql.match(/public\.product_owned_or_admin\(product_id\)/g) ?? []).length >= 2);
  assert.ok((policySql.match(/product_id is null/g) ?? []).length >= 2);
  assert.ok((policySql.match(/public\.has_catalog\('attributes'\)/g) ?? []).length >= 2);
});

test("fn_goal_progress rejects another store for a signed-in user and allows internal calls", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.is_admin() returns boolean language sql stable
        as $$ select current_setting('test.admin', true) = '1' $$;
      create function public.own_vendor_id() returns uuid language sql stable
        as $$ select nullif(current_setting('test.vendor', true), '')::uuid $$;
      create table public.order_vendor_groups(vendor_id uuid, status text);
      create table public.reviews(vendor_id uuid, status text, rating numeric);
      create table public.withdrawal_requests(vendor_id uuid, status text);
      create table public.products(vendor_id uuid, status text, deleted_at timestamptz);
      create table public.vendors(id uuid primary key, reviewed_at timestamptz, created_at timestamptz default now());
      insert into public.vendors(id) values ('${uuid(1)}'), ('${uuid(2)}');
      insert into public.products values
        ('${uuid(1)}', 'approved', null),
        ('${uuid(2)}', 'approved', null),
        ('${uuid(2)}', 'approved', null);
    `);
    await db.exec(fnSql("fn_goal_progress"));
    const progress = async (vendor: number) =>
      (await db.query<{ value: number }>(
        `select public.fn_goal_progress('${uuid(vendor)}', 'products', null) as value`,
      )).rows[0]!.value;
    await db.exec(`set test.uid='${uuid(9)}'; set test.vendor='${uuid(1)}'; set test.admin='0'`);
    assert.equal(Number(await progress(1)), 1);
    await assert.rejects(() => progress(2), /not allowed/);
    await db.exec("set test.admin='1'");
    assert.equal(Number(await progress(2)), 2);
    await db.exec("set test.admin='0'; set test.uid=''; set test.vendor=''");
    assert.equal(Number(await progress(2)), 2);
  } finally {
    await db.close();
  }
});

test("fn_vendor_set_featured locks the vendor and enforces the slot allowance", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create function public.own_vendor_id() returns uuid language sql stable
        as $$ select nullif(current_setting('test.vendor', true), '')::uuid $$;
      create function public.fn_assert_active_actor() returns void language plpgsql as $$ begin end $$;
      create function public.fn_assert_my_store_operational() returns void language plpgsql as $$ begin end $$;
      create function public.fn_vendor_featured_slots(p_vendor uuid) returns integer language sql stable
        as $$ select current_setting('test.slots', true)::integer $$;
      create table public.vendors(id uuid primary key);
      create table public.products(
        id uuid primary key, vendor_id uuid, status text, deleted_at timestamptz, featured_by_vendor boolean default false
      );
      insert into public.vendors values ('${uuid(1)}');
      insert into public.products values
        ('${uuid(10)}', '${uuid(1)}', 'approved', null, false),
        ('${uuid(11)}', '${uuid(1)}', 'approved', null, true);
    `);
    await db.exec(fnSql("fn_vendor_set_featured"));
    const setFeatured = async (product: number, on: boolean) =>
      (await db.query<{ value: { ok: boolean; reason?: string; slots?: number } }>(
        `select public.fn_vendor_set_featured('${uuid(product)}', ${on}) as value`,
      )).rows[0]!.value;
    await db.exec(`set test.vendor='${uuid(1)}'; set test.slots='0'`);
    assert.deepEqual(await setFeatured(10, true), { ok: false, reason: "no_featured_slots", slots: 0 });
    await db.exec("set test.slots='1'");
    assert.deepEqual(await setFeatured(10, true), { ok: false, reason: "no_featured_slots", slots: 1 });
    assert.deepEqual(await setFeatured(11, false), { ok: true });
    assert.deepEqual(await setFeatured(10, true), { ok: true });
    const rows = (await db.query<{ id: string; featured_by_vendor: boolean }>(
      "select id, featured_by_vendor from public.products order by id",
    )).rows;
    assert.deepEqual(rows.map((row) => row.featured_by_vendor), [true, false]);
  } finally {
    await db.close();
  }
});

test("fn_vendor_propose_brand requires an operational store and never widens existing brand mappings", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.fn_assert_active_actor() returns void language plpgsql as $$ begin end $$;
      create function public.fn_assert_my_store_operational() returns void language plpgsql as $$
      begin
        if current_setting('test.locked', true) = '1' then
          raise exception 'onboarding_locked' using errcode = 'P0001';
        end if;
      end $$;
      create function public.ar_norm(t text) returns text language sql immutable
        as $$ select lower(btrim(coalesce(t, ''))) $$;
      create function public.fn_notify(u uuid, t text, p jsonb) returns void language plpgsql as $$ begin end $$;
      create table public.vendors(id uuid primary key, owner_id uuid, status text);
      create table public.categories(id uuid primary key, depth int, path text, is_active boolean default true, deleted_at timestamptz);
      create table public.brands(
        id uuid primary key, name_ar text, name_en text, slug_ar text, slug_en text, is_active boolean,
        review_status text, proposed_by uuid, proposed_vendor_id uuid, proposed_at timestamptz, sort int,
        deleted_at timestamptz, thumb_path text
      );
      create table public.brand_categories(brand_id uuid, category_id uuid, primary key(brand_id, category_id));
      create table public.audit_logs(actor uuid, action text, entity text, entity_id text, after jsonb);
      create table public.profiles(id uuid primary key, role text);
      insert into public.vendors values ('${uuid(1)}', '${uuid(2)}', 'active'), ('${uuid(5)}', '${uuid(6)}', 'active');
      insert into public.categories values
        ('${uuid(20)}', 2, '/x/${uuid(20)}', true, null),
        ('${uuid(21)}', 2, '/x/${uuid(21)}', true, null);
      insert into public.brands values
        ('${uuid(30)}', 'Nike', 'Nike', 'nike', 'nike', true, 'approved', null, null, null, 0, null, 't.png'),
        ('${uuid(31)}', 'Puma', 'Puma', 'puma', 'puma', false, 'pending', '${uuid(6)}', '${uuid(5)}', now(), 0, null, null);
      insert into public.brand_categories values ('${uuid(30)}', '${uuid(20)}'), ('${uuid(31)}', '${uuid(20)}');
      insert into public.profiles values ('${uuid(9)}', 'admin');
    `);
    await db.exec(fnSql("fn_vendor_propose_brand"));
    const propose = async (ar: string, en: string, category: number) =>
      (await db.query<{ value: { ok: boolean; existing?: boolean; pending?: boolean; id?: string; reason?: string } }>(
        `select public.fn_vendor_propose_brand('${ar}', '${en}', '${uuid(category)}') as value`,
      )).rows[0]!.value;
    await db.exec(`set test.uid='${uuid(2)}'; set test.locked='0'`);
    const existing = await propose("Nike", "Nike", 21);
    assert.equal(existing.existing, true);
    assert.equal(existing.id, uuid(30));
    assert.equal(Number((await db.query<{ n: number }>(
      `select count(*)::int as n from public.brand_categories where brand_id = '${uuid(30)}'`,
    )).rows[0]!.n), 1);
    const pending = await propose("Puma", "Puma", 21);
    assert.equal(pending.pending, true);
    assert.equal(Number((await db.query<{ n: number }>(
      `select count(*)::int as n from public.brand_categories where brand_id = '${uuid(31)}'`,
    )).rows[0]!.n), 1);
    const created = await propose("Adidas", "Adidas", 21);
    assert.equal(created.pending, true);
    assert.ok(created.id);
    assert.equal((await db.query<{ proposed_vendor_id: string; review_status: string }>(
      `select proposed_vendor_id, review_status from public.brands where id = '${created.id}'`,
    )).rows[0]!.proposed_vendor_id, uuid(1));
    assert.equal(Number((await db.query<{ n: number }>(
      `select count(*)::int as n from public.brand_categories where brand_id = '${created.id}' and category_id = '${uuid(21)}'`,
    )).rows[0]!.n), 1);
    await db.exec("set test.locked='1'");
    await assert.rejects(() => propose("New", "New", 20), /onboarding_locked/);
  } finally {
    await db.close();
  }
});

test("fn_store_private_preview requires vendors.view for staff, keeps owners and store members", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.has_permission(p text) returns boolean language sql stable
        as $$ select current_setting('test.can_view', true) = '1' $$;
      create table public.profiles(id uuid primary key, role text, status text);
      create table public.vendor_levels(id uuid primary key, name_ar text, name_en text, icon text, color text);
      create table public.vendors(
        id uuid primary key, owner_id uuid, slug text, store_name_ar text, store_name_en text,
        short_desc_ar text, short_desc_en text, logo_path text, banner_path text, status text,
        category_ids uuid[], level_id uuid
      );
      create table public.store_members(vendor_id uuid, user_id uuid);
      insert into public.profiles values
        ('${uuid(2)}', 'vendor', 'active'), ('${uuid(3)}', 'staff', 'active'),
        ('${uuid(4)}', 'customer', 'active'), ('${uuid(7)}', 'staff', 'active');
      insert into public.vendors values
        ('${uuid(10)}', '${uuid(2)}', 'draft-store', 'متجر', 'Store', '', '', null, null, 'draft', '{}', null);
      insert into public.store_members values ('${uuid(10)}', '${uuid(7)}');
    `);
    await db.exec(fnSql("fn_store_private_preview"));
    const preview = async () =>
      (await db.query<{ value: Record<string, unknown> | null }>("select public.fn_store_private_preview('draft-store') as value")).rows[0]!.value;
    await db.exec(`set test.uid='${uuid(3)}'; set test.can_view='0'`);
    assert.equal(await preview(), null);
    await db.exec("set test.can_view='1'");
    assert.equal((await preview())?.status, "draft");
    await db.exec(`set test.uid='${uuid(4)}'; set test.can_view='0'`);
    assert.equal(await preview(), null);
    await db.exec(`set test.uid='${uuid(2)}'`);
    assert.equal((await preview())?.status, "draft");
    await db.exec(`set test.uid='${uuid(7)}'`);
    assert.equal((await preview())?.status, "draft");
    await db.exec("set test.uid=''");
    assert.equal(await preview(), null);
  } finally {
    await db.close();
  }
});

test("L79: both national ID sides must be present and verified before approval", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.fn_assert_active_actor() returns void language plpgsql as $$ begin end $$;
      create function public.has_permission(p text) returns boolean language sql stable
        as $$ select current_setting('test.review', true) = '1' $$;
      create function public.fn_grace_interval(c jsonb) returns interval language sql as $$ select interval '90 days' $$;
      create function public.fn_vendor_config() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
      create function public.fn_resume_vendor_grace_variants(p uuid) returns void language plpgsql as $$ begin end $$;
      create function public.fn_notify(u uuid, t text, p jsonb) returns void language plpgsql as $$ begin end $$;
      create function public.fn_audit(a text, e text, id text, b jsonb, aft jsonb) returns void language plpgsql as $$ begin end $$;
      create table public.vendor_documents(
        id uuid primary key default gen_random_uuid(), vendor_id uuid, type text, position smallint default 0,
        status text default 'pending', reject_reason text, review_note text, reviewed_by uuid,
        reviewed_at timestamptz, created_at timestamptz default now()
      );
      create table public.vendors(
        id uuid primary key, owner_id uuid, store_name_ar text, status text, rejection_reason text,
        onboarding_step int default 1, reviewed_by uuid, reviewed_at timestamptz,
        verification_status text default 'unverified', grace_started_at timestamptz, grace_until timestamptz
      );
      create table public.legal_acceptances(vendor_id uuid, kind text);
      create function public.fn_vendor_current_id(p_vendor uuid) returns setof public.vendor_documents
        language sql stable set search_path = public as $$
        with sides as (
          select distinct on (position) * from public.vendor_documents
          where vendor_id = p_vendor and type = 'national_id' and position in (1, 2)
          order by position, created_at desc, id desc
        )
        select * from sides
        union all
        (select * from public.vendor_documents
         where vendor_id = p_vendor and type = 'national_id' and position not in (1, 2)
         order by created_at desc, id desc limit (2 - (select count(*) from sides)));
      $$;
      insert into public.vendors(id, owner_id, store_name_ar, status) values
        ('${uuid(10)}', '${uuid(2)}', 'متجر', 'pending'),
        ('${uuid(11)}', '${uuid(3)}', 'قديم', 'pending');
      insert into public.legal_acceptances values ('${uuid(10)}', 'seller_agreement'), ('${uuid(11)}', 'seller_agreement');
      insert into public.vendor_documents(id, vendor_id, type, position, status, created_at) values
        ('${uuid(20)}', '${uuid(10)}', 'national_id', 1, 'verified', now()),
        ('${uuid(21)}', '${uuid(10)}', 'national_id', 2, 'pending', now()),
        ('${uuid(30)}', '${uuid(11)}', 'national_id', 0, 'verified', now()),
        ('${uuid(31)}', '${uuid(11)}', 'national_id', 0, 'pending', now());
    `);
    // fn_vendor_current_id is unchanged by this migration; the fixture implements the live query above.
    await db.exec(fnSql("fn_vendor_id_verified"));
    await db.exec(fnSql("fn_admin_review_vendor"));
    const verified = async (vendor: number) =>
      (await db.query<{ value: boolean }>(`select public.fn_vendor_id_verified('${uuid(vendor)}') as value`)).rows[0]!.value;
    assert.equal(await verified(10), false);
    assert.equal(await verified(11), false);
    await db.exec(`update public.vendor_documents set status = 'verified' where id = '${uuid(30)}'`);
    assert.equal(await verified(11), false);
    await db.exec(`update public.vendor_documents set status = 'verified' where id = '${uuid(31)}'`);
    assert.equal(await verified(11), true);

    await db.exec(`set test.uid='${uuid(1)}'; set test.review='1'`);
    await db.exec(`delete from public.vendor_documents where id = '${uuid(21)}'`);
    await db.exec(`update public.vendor_documents set status = 'pending' where id = '${uuid(20)}'`);
    await assert.rejects(
      () => db.query(`select public.fn_admin_review_vendor('${uuid(10)}', 'approve', null)`),
      /national_id_required/,
    );
    await db.exec(`insert into public.vendor_documents(id, vendor_id, type, position, status, created_at)
      values ('${uuid(21)}', '${uuid(10)}', 'national_id', 2, 'pending', now())`);
    const approved = (await db.query<{ value: { status: string } }>(
      `select public.fn_admin_review_vendor('${uuid(10)}', 'approve', null) as value`,
    )).rows[0]!.value;
    assert.equal(approved.status, "active");
    const docs = (await db.query<{ status: string }>(
      `select status from public.vendor_documents where vendor_id = '${uuid(10)}' order by position`,
    )).rows;
    assert.deepEqual(docs.map((doc) => doc.status), ["verified", "verified"]);
    assert.equal(await verified(10), true);
  } finally {
    await db.close();
  }
});

test("L72: verification resumes only grace-paused variants", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.fn_assert_active_actor() returns void language plpgsql as $$ begin end $$;
      create function public.has_permission(p text) returns boolean language sql stable
        as $$ select current_setting('test.verify', true) = '1' $$;
      create function public.fn_notify(u uuid, t text, p jsonb) returns void language plpgsql as $$ begin end $$;
      create table public.vendors(
        id uuid primary key, owner_id uuid, verification_status text default 'unverified',
        verification_note text, reviewed_by uuid, reviewed_at timestamptz
      );
      create table public.products(id uuid primary key, vendor_id uuid);
      create table public.variants(id uuid primary key, product_id uuid, is_active boolean, deleted_at timestamptz);
      create table public.vendor_grace_paused_variants(variant_id uuid primary key, vendor_id uuid);
      create function public.fn_resume_vendor_grace_variants(p_vendor uuid) returns void language sql as $$
        with paused as (
          delete from public.vendor_grace_paused_variants where vendor_id = p_vendor returning variant_id
        )
        update public.variants set is_active = true
        where id in (select variant_id from paused) and deleted_at is null;
      $$;
      insert into public.vendors(id, owner_id) values ('${uuid(10)}', '${uuid(2)}');
      insert into public.products values ('${uuid(20)}', '${uuid(10)}');
      insert into public.variants values ('${uuid(30)}', '${uuid(20)}', false, null), ('${uuid(31)}', '${uuid(20)}', false, null);
      insert into public.vendor_grace_paused_variants values ('${uuid(30)}', '${uuid(10)}');
    `);
    await db.exec(fnSql("fn_admin_set_verification"));
    await db.exec(`set test.uid='${uuid(1)}'; set test.verify='1'`);
    const result = (await db.query<{ value: { ok: boolean } }>(
      `select public.fn_admin_set_verification('${uuid(10)}', 'verified', null) as value`,
    )).rows[0]!.value;
    assert.equal(result.ok, true);
    const active = (await db.query<{ id: string; is_active: boolean }>(
      "select id, is_active from public.variants order by id",
    )).rows;
    assert.deepEqual(active.map((row) => row.is_active), [true, false]);
  } finally {
    await db.close();
  }
});

test("L58 trigger blocks direct declined-store updates and preserves legitimate statuses", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create function public.has_permission(p text) returns boolean language sql stable
        as $$ select current_setting('test.edit', true) = '1' $$;
      create function public.fn_store_review_fields() returns text[] language sql stable
        as $$ select array['store_name_ar']::text[] $$;
      create function public.fn_norm_change(j jsonb) returns jsonb language sql immutable as $$ select j $$;
      create table public.vendors(id int primary key, status text, store_name_ar text);
      insert into public.vendors values
        (1, 'declined', 'a'), (2, 'active', 'b'), (3, 'draft', 'c'), (4, 'pending', 'd'), (5, 'rejected', 'e');
    `);
    await db.exec(fnSql("fn_guard_store_settings"));
    await db.exec(`
      create trigger trg_guard_store_settings before update on public.vendors
      for each row execute function public.fn_guard_store_settings();
      grant select, update on public.vendors to authenticated;
      set test.edit='0';
      set role authenticated;
    `);
    await assert.rejects(() => db.query("update public.vendors set store_name_ar='x' where id=1"), /onboarding_locked/);
    await assert.rejects(() => db.query("update public.vendors set store_name_ar='x' where id=2"), /store_change_requires_review/);
    for (const id of [3, 4, 5]) {
      await db.query("update public.vendors set store_name_ar='x' where id=$1", [id]);
    }
    assert.deepEqual((await db.query<{ id: number; store_name_ar: string }>(
      "select id, store_name_ar from public.vendors where id in (3,4,5) order by id",
    )).rows, [{ id: 3, store_name_ar: "x" }, { id: 4, store_name_ar: "x" }, { id: 5, store_name_ar: "x" }]);
    await db.exec("set test.edit='1'");
    await db.query("update public.vendors set store_name_ar='staff' where id=1");
    await db.exec("reset role");
    assert.equal((await db.query<{ store_name_ar: string }>("select store_name_ar from public.vendors where id=1")).rows[0]!.store_name_ar, "staff");
  } finally {
    await db.close();
  }
});

test("L74 keeps custom colour creation for active sellers but blocks locked/inactive stores", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.is_admin() returns boolean language sql stable as $$ select false $$;
      create function public.fn_assert_active_actor() returns void language plpgsql as $$ begin end $$;
      create function public.fn_assert_my_store_operational() returns void language plpgsql as $$
      begin
        if current_setting('test.locked', true) = '1' then
          raise exception 'onboarding_locked' using errcode = 'P0001';
        end if;
      end $$;
      create table public.attribute_defs(id uuid primary key, code text);
      create table public.attribute_options(
        id uuid primary key default gen_random_uuid(), attribute_id uuid, code text, label_ar text,
        label_en text, color_hex text, sort int, is_custom boolean, created_by uuid,
        deleted_at timestamptz, unique(attribute_id, code)
      );
      create table public.vendors(id uuid primary key, owner_id uuid, status text);
      create table public.store_members(vendor_id uuid, user_id uuid);
      insert into public.attribute_defs values ('${uuid(50)}', 'color');
      insert into public.vendors values
        ('${uuid(10)}', '${uuid(2)}', 'active'), ('${uuid(11)}', '${uuid(3)}', 'draft');
      insert into public.store_members values ('${uuid(10)}', '${uuid(4)}'), ('${uuid(11)}', '${uuid(4)}');
      set test.locked='0';
    `);
    await db.exec(fnSql("fn_vendor_add_color"));
    await db.exec(`set test.uid='${uuid(2)}'`);
    const made = (await db.query<{ value: { id: string; code: string } }>(
      "select public.fn_vendor_add_color('#112233', 'كحلي', 'Navy') as value",
    )).rows[0]!.value;
    assert.equal(made.code, "c_112233");
    await db.exec(`set test.uid='${uuid(4)}'`);
    const member = (await db.query<{ value: { code: string } }>(
      "select public.fn_vendor_add_color('#445566', 'رمادي', 'Gray') as value",
    )).rows[0]!.value;
    assert.equal(member.code, "c_445566");
    await db.exec(`delete from public.store_members where vendor_id = '${uuid(10)}'`);
    await assert.rejects(
      () => db.query("select public.fn_vendor_add_color('#778899', 'فضي', 'Silver')"),
      /not allowed: sellers only/,
    );
    await db.exec(`set test.uid='${uuid(2)}'; set test.locked='1'`);
    await assert.rejects(
      () => db.query("select public.fn_vendor_add_color('#778899', 'فضي', 'Silver')"),
      /onboarding_locked/,
    );
  } finally {
    await db.close();
  }
});

test("L81 attribute_options policies hide product-scoped shade rows from unrelated readers", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create function public.has_catalog(area text) returns boolean language sql stable
        as $$ select current_setting('test.catalog', true) = '1' $$;
      create function public.product_is_public(pid uuid) returns boolean language sql stable
        as $$ select current_setting('test.public_ids', true) like '%' || pid::text || '%' $$;
      create function public.product_owned_or_admin(pid uuid) returns boolean language sql stable
        as $$ select current_setting('test.owned_ids', true) like '%' || pid::text || '%' $$;
      create table public.attribute_options(id int primary key, product_id uuid, deleted_at timestamptz);
      alter table public.attribute_options enable row level security;
      create policy attribute_options_read on public.attribute_options for select to authenticated
        using (((deleted_at is null) or (select public.has_catalog('attributes'))));
      create policy attribute_options_read_anon on public.attribute_options for select to anon
        using ((deleted_at is null));
      insert into public.attribute_options values
        (1, null, null), (2, '${uuid(20)}', null), (3, '${uuid(21)}', null),
        (4, '${uuid(22)}', null), (5, '${uuid(22)}', now()), (6, null, now());
      grant select on table public.attribute_options to authenticated, anon;
      set test.public_ids='${uuid(20)}';
      set test.owned_ids='${uuid(21)}';
      set test.catalog='0';
    `);
    await db.exec(sql.slice(sql.indexOf("alter policy attribute_options_read on"), sql.lastIndexOf("commit;")));
    const ids = async () => (await db.query<{ id: number }>("select id from public.attribute_options order by id")).rows.map((row) => row.id);
    await db.exec("set role authenticated");
    assert.deepEqual(await ids(), [1, 2, 3]);
    await db.exec("reset role; set test.owned_ids=''; set role anon");
    assert.deepEqual(await ids(), [1, 2]);
    await db.exec("reset role; set test.catalog='1'; set role authenticated");
    assert.deepEqual(await ids(), [1, 2, 3, 4, 5, 6]);
    await db.exec("reset role");
  } finally {
    await db.close();
  }
});
