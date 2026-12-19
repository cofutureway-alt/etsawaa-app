/**
 * SQL/TS regression tests for supabase/migrations/20261219000010_low_orders_catalog_search.sql
 * (BRIEF-3 lows: L4, L13, L38, L40, L46, L50, L55, L64, L70, L78, L82, L83, L84,
 * L103, L108, L109). PGlite fixtures load the exact functions extracted from the
 * migration over minimal stubs.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const migrationSql = readFileSync(
  new URL("../supabase/migrations/20261219000010_low_orders_catalog_search.sql", import.meta.url),
  "utf8",
);
const checkoutSource = readFileSync(new URL("../app/features/checkout/checkout.server.ts", import.meta.url), "utf8");
const couponRouteSource = readFileSync(new URL("../app/routes/api/coupon.ts", import.meta.url), "utf8");
const returnRouteSource = readFileSync(new URL("../app/routes/account/return-new.tsx", import.meta.url), "utf8");

const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

function fnSql(name: string): string {
  const match = migrationSql.match(
    new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$function\\$\\s*;`),
  );
  if (!match) throw new Error(`missing function ${name} in migration`);
  return match[0];
}

function revokeLine(pattern: RegExp): string {
  const line = migrationSql.split("\n").find((l) => pattern.test(l));
  if (!line) throw new Error(`missing revoke ${pattern}`);
  return line;
}

test("orders/catalog/search migration text: transactional, LF only, all finding guards present", () => {
  assert.match(migrationSql, /^begin;\s/);
  assert.match(migrationSql, /\ncommit;\s*$/);
  assert.ok(!migrationSql.includes("\r"));
  for (const marker of [
    "L4 F-701ad3135b", "L13 F-873ccba30a", "L38 F-4892f4e4cb", "L40 F-39c3765a69",
    "L46 X-28a3064434", "L50 X-39ad7f18e9", "L55 F-52c2c9f1bb", "L64 F-36c0a24ff4",
    "L70 X-fc0b9f0654", "L78 X-13e2c1f9b0", "L82 X-f15d9b0afb", "L83 X-c51df77e30",
    "L84 X-24a4e5b15b", "L103 F-907604fdd8", "L108 F-348f9aac95", "L109 F-beb1ccc1b6",
  ]) {
    assert.ok(migrationSql.includes(marker), `missing finding marker ${marker}`);
  }

  // L4/L83: terms gate + idempotent card-order coupon release
  const createOrder = fnSql("fn_create_order");
  assert.match(createOrder, /d\.kind = 'terms' and d\.is_current/);
  assert.match(createOrder, /join public\.legal_documents d on d\.id = la\.document_id[\s\S]*?la\.kind = 'terms' and d\.kind = 'terms' and d\.is_current/);
  assert.match(createOrder, /'reason', 'terms_required'/);
  // L55: cart cap checked before locking the cart lines
  assert.ok(createOrder.indexOf("select count(*) into v_count from public.cart_items") < createOrder.indexOf("perform 1 from public.cart_items where user_id = v_uid order by variant_id for update"));
  assert.match(createOrder, /if v_count > 60 then\s+return jsonb_build_object\('ok', false, 'reason', 'cart_too_large'\)/);
  // L84: stale pending_payment reservations released
  assert.match(createOrder, /delete from public\.coupon_redemptions cr[\s\S]*?o\.status = 'pending_payment'[\s\S]*?o\.created_at < now\(\) - interval '24 hours'/);

  // L84: failed release + paid retry restore (including paired coupon), admin cancel release
  const confirm = fnSql("fn_confirm_payment");
  assert.match(confirm, /if v_order\.payment_status = 'unpaid' then\s+delete from public\.coupon_redemptions where order_id = v_order\.id/);
  assert.match(confirm, /a paid retry re-records them/);
  assert.match(confirm, /pairs_with/);
  assert.match(confirm, /v_pair_id/);
  const cancelAdmin = fnSql("fn_cancel_order_admin");
  assert.match(cancelAdmin, /delete from public\.coupon_redemptions where order_id = p_order_id/);
  assert.match(cancelAdmin, /perform public\.fn_assert_active_actor\(\);/);

  // L13/L78/L109
  const refund = fnSql("fn_request_refund");
  assert.match(refund, /v_evidence_path !~ \('\^u\/' \|\| v_uid::text \|\| '\/\[A-Za-z0-9\._-\]\+\$'\)/);
  assert.match(refund, /char_length\(v_evidence_path\) > 300/);
  assert.match(refund, /jsonb_array_length\(p_items\) > 50/);
  assert.match(refund, /'reason', 'too_many_items'/);
  assert.match(refund, /'reason', 'duplicate_item'/);
  assert.match(refund, /jsonb_typeof\(p_items\) is distinct from 'array'/);

  // L70/L46 + L50
  const applyCoupon = fnSql("fn_apply_coupon");
  assert.match(applyCoupon, /jsonb_typeof\(p_lines\) is distinct from 'array' or jsonb_array_length\(p_lines\) > 60/);
  assert.match(applyCoupon, /char_length\(coalesce\(p_code, ''\)\) > 40/);
  assert.match(applyCoupon, /'reason', 'too_many_lines'/);
  assert.match(applyCoupon, /'reason', 'bad_code'/);
  assert.match(migrationSql, /revoke all on function public\.fn_apply_coupon\(text, jsonb\) from public, anon, authenticated;/);
  assert.match(migrationSql, /revoke all on function public\.c_scope_ok\(uuid, jsonb\) from public, anon, authenticated;/);

  // L64
  assert.match(fnSql("ar_norm"), /left\(coalesce\(txt, ''\), 500\)/);
  const matchFn = fnSql("fn_search_match");
  assert.match(matchFn, /left\(coalesce\(p_q, ''\), 80\)/);
  assert.match(matchFn, /left\(coalesce\(p_hay, ''\), 500\)/);
  assert.match(migrationSql, /revoke all on function public\.ar_norm\(text\) from public, anon;/);
  assert.match(migrationSql, /revoke all on function public\.fn_search_match\(text, text\) from public, anon;/);

  // L38 / L103 / L40 / L108
  assert.match(fnSql("fn_tsv_match"), /join public\.v_storefront_products vp on vp\.id = p\.id/);
  const dym = fnSql("fn_search_did_you_mean");
  assert.match(dym, /char_length\(btrim\(coalesce\(p_q, ''\)\)\) < 2/);
  assert.match(dym, /left\(btrim\(coalesce\(p_q, ''\)\), 60\)/);
  assert.match(dym, /from public\.v_storefront_products/);
  assert.doesNotMatch(dym, /from public\.products where status = 'approved'/);
  const merge = fnSql("fn_recently_viewed_merge");
  assert.match(merge, /v_n > 50/);
  assert.match(merge, /if not public\.product_is_public\(\(v_item->>'product_id'\)::uuid\) then\s+continue;/);
  const prune = fnSql("fn_recently_viewed_prune");
  assert.match(prune, /where p_user = auth\.uid\(\)/);
  assert.match(migrationSql, /revoke all on function public\.fn_recently_viewed_prune\(uuid\) from public, anon, authenticated;/);

  // L82 plus the L65/L100/L101/L102 caps kept from the 20261218000070 base body
  const search = fnSql("fn_search_products");
  assert.match(search, /v_page := least\(greatest\(coalesce\(p_page, 1\), 1\), 500\);/);
  assert.match(search, /v_limit := greatest\(least\(coalesce\(p_per_page, 24\), 60\), 1\);/);
  assert.match(search, /v_off := \(v_page - 1\) \* v_limit;/);
  assert.match(search, /too many attribute filters \(max 10\)/);
  assert.match(search, /too many option filters \(max 50\)/);
  assert.match(search, /event_max_piastres caps the DISCOUNT/);
});

test("app routes fail closed on legal status, validate evidence paths, and use server-only coupon engine", () => {
  // L4: fail closed on RPC error or null/missing acceptance
  assert.match(checkoutSource, /const \{ data: legal, error: legalError \} = await client\.rpc\("fn_legal_status"\);/);
  assert.match(checkoutSource, /if \(legalError \|\| \(legal as \{ terms\?: \{ accepted\?: boolean \} \} \| null\)\?\.terms\?\.accepted !== true\)/);
  // L46: quote runs fn_apply_coupon through the service client (both calls)
  assert.equal(checkoutSource.match(/loadCheckoutQuote\(getSupabaseAdminClient\(\) \?\? client, viewer\.user\.id/g)?.length, 2);
  assert.match(couponRouteSource, /const \{ data: res, error \} = await admin\.rpc\("fn_apply_coupon"/);
  assert.doesNotMatch(couponRouteSource, /const engine = userId \? client : admin/);
  // L13/L78: evidence must be strings under the caller's own u/<uid>/ folder
  assert.match(returnRouteSource, /export async function action[\s\S]*?const viewer = await requirePanelAccess\(client, lang, "account", request\);/);
  assert.match(returnRouteSource, /const evidencePrefix = `u\/\$\{viewer\.user\.id\}\/`;/);
  assert.match(returnRouteSource, /!item\.startsWith\(evidencePrefix\)/);
  assert.match(returnRouteSource, /!\/\^\[A-Za-z0-9\._-\]\+\$\/\.test\(item\.slice\(evidencePrefix\.length\)\)/);
  assert.match(returnRouteSource, /parsed\.length > 5\) return data\(\{ ok: false, reason: "bad_evidence" \}/);
});

test("L64 ar_norm and fn_search_match bound their inputs and revoke anon execute", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create role probe;
      ${fnSql("ar_norm")}
      ${fnSql("fn_search_match")}
      grant execute on function public.ar_norm(text) to public, anon, authenticated;
      grant execute on function public.fn_search_match(text, text) to public, anon, authenticated;
      ${revokeLine(/revoke all on function public\.ar_norm\(text\)/)}
      ${revokeLine(/revoke all on function public\.fn_search_match\(text, text\)/)}
    `);

    const norm = await db.query<{ v: string }>("select public.ar_norm($1) as v", ["إسلام ١٢٣"]);
    assert.equal(norm.rows[0]!.v, "اسلام 123");
    const capped = await db.query<{ n: number }>("select length(public.ar_norm($1))::int as n", ["ا".repeat(1000)]);
    assert.equal(capped.rows[0]!.n, 500);

    const trailing = await db.query<{ m: boolean }>(
      "select public.fn_search_match($1, $2) as m",
      ["ا".repeat(80), "ا".repeat(80) + "ز"],
    );
    assert.equal(trailing.rows[0]!.m, true, "query is truncated to 80 characters");
    const huge = await db.query<{ m: boolean }>(
      "select public.fn_search_match($1, $2) as m",
      ["x".repeat(20000), "y".repeat(5000)],
    );
    assert.equal(huge.rows[0]!.m, false);

    const acl = await db.query<{ anon_ar: boolean; anon_match: boolean; auth_ar: boolean; auth_match: boolean; probe_ar: boolean }>(`
      select has_function_privilege('anon', 'public.ar_norm(text)', 'EXECUTE') as anon_ar,
             has_function_privilege('anon', 'public.fn_search_match(text, text)', 'EXECUTE') as anon_match,
             has_function_privilege('authenticated', 'public.ar_norm(text)', 'EXECUTE') as auth_ar,
             has_function_privilege('authenticated', 'public.fn_search_match(text, text)', 'EXECUTE') as auth_match,
             has_function_privilege('probe', 'public.ar_norm(text)', 'EXECUTE') as probe_ar
    `);
    assert.deepEqual(acl.rows[0], {
      anon_ar: false, anon_match: false, auth_ar: true, auth_match: true, probe_ar: false,
    });
  } finally {
    await db.close();
  }
});

test("L38 fn_tsv_match only matches storefront-visible products", async () => {
  const db = new PGlite();
  const visible = uuid(1);
  const hidden = uuid(2);
  const unlisted = uuid(3);
  try {
    await db.exec(`
      create table public.products (id uuid primary key, search_tsv tsvector);
      create table public.v_storefront_products (id uuid primary key, min_price_piastres integer, is_listable boolean);
      insert into public.products values
        ('${visible}', to_tsvector('arabic', 'هاتف ذكي')),
        ('${hidden}', to_tsvector('arabic', 'هاتف مخفي')),
        ('${unlisted}', to_tsvector('arabic', 'هاتف غير معروض'));
      insert into public.v_storefront_products values
        ('${visible}', 1000, true),
        ('${unlisted}', null, false);
      ${fnSql("fn_tsv_match")}
    `);
    const hit = await db.query<{ a: boolean; b: boolean; c: boolean; d: boolean }>(
      `select public.fn_tsv_match($1::uuid, 'هاتف') as a,
              public.fn_tsv_match($2::uuid, 'هاتف') as b,
              public.fn_tsv_match($3::uuid, 'هاتف') as c,
              public.fn_tsv_match($1::uuid, 'مخفي') as d`,
      [visible, hidden, unlisted],
    );
    assert.deepEqual(hit.rows[0], { a: true, b: false, c: false, d: false });
  } finally {
    await db.close();
  }
});

test("L103 fn_search_did_you_mean caps p_q and sources words only from listable products", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.v_storefront_products (
        id uuid primary key, name_ar text, name_en text, min_price_piastres integer, is_listable boolean
      );
      insert into public.v_storefront_products values
        ('${uuid(1)}', 'هاتف ذكي', 'Smart Phone', 1000, true),
        ('${uuid(2)}', 'سري مخفي', 'Hidden Secret', 1000, false),
        ('${uuid(3)}', 'بدون سعر', 'No Price', null, true);
      ${fnSql("ar_norm")}
      create or replace function public.similarity(a text, b text) returns real language sql immutable
        as $$ select case when a = b then 1.0::real else 0.0::real end $$;
      ${fnSql("fn_search_did_you_mean")}
    `);
    const q = (value: string | null) => db.query<{ r: string | null }>("select public.fn_search_did_you_mean($1) as r", [value]);
    assert.equal((await q("هاتف")).rows[0]!.r, "هاتف");
    assert.equal((await q("سري")).rows[0]!.r, null);
    assert.equal((await q("بدون")).rows[0]!.r, null);
    assert.equal((await q("ه")).rows[0]!.r, null);
    assert.equal((await q(null)).rows[0]!.r, null);
    assert.equal((await q("هاتف " + "x".repeat(5000))).rows[0]!.r, null);
    assert.equal((await q("هاتف" + " ".repeat(5000))).rows[0]!.r, "هاتف");
  } finally {
    await db.close();
  }
});

test("L40/L108 recently-viewed merge caps items and only records public products; prune is caller-owned", async () => {
  const db = new PGlite();
  const userA = uuid(100);
  const userB = uuid(101);
  const visible = uuid(1);
  const hidden = uuid(2);
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create function public.fn_assert_active_actor() returns void language sql as $$ select $$;
      create table public.recently_viewed (
        user_id uuid, product_id uuid, viewed_at timestamptz not null default now(), primary key (user_id, product_id)
      );
      create table public.visible_products (id uuid primary key);
      create function public.product_is_public(p_product_id uuid) returns boolean language sql stable
        as $$ select exists (select 1 from public.visible_products where id = p_product_id) $$;
      insert into public.visible_products values ('${visible}'), ('${uuid(3)}');
      create function public.fn_recently_viewed_prune(p_user uuid) returns void language sql as $$ select $$;
      ${fnSql("fn_recently_viewed_merge")}
    `);
    await db.exec(`set test.uid = '${userA}'`);

    const hiddenMerge = await db.query<{ n: number }>(
      "select public.fn_recently_viewed_merge($1::jsonb) as n",
      [JSON.stringify([{ product_id: hidden }, { product_id: visible }])],
    );
    assert.equal(hiddenMerge.rows[0]!.n, 1);
    const stored = await db.query<{ product_id: string }>("select product_id::text from public.recently_viewed");
    assert.deepEqual(stored.rows.map((r) => r.product_id), [visible]);

    // 55 public items: only the first 50 are processed (stub prune keeps them all)
    const items = Array.from({ length: 55 }, (_, i) => ({ product_id: uuid(3), viewed_at: new Date(2026, 0, 1, 0, i).toISOString() }));
    items[1] = { product_id: uuid(3), viewed_at: items[1]!.viewed_at };
    const many = await db.query<{ n: number }>("select public.fn_recently_viewed_merge($1::jsonb) as n", [JSON.stringify(items)]);
    assert.equal(many.rows[0]!.n, 2, "duplicate product ids collapse into one history row");

    // Distinct public ids to observe the 50-item loop cap.
    await db.exec("delete from public.recently_viewed");
    await db.exec(`insert into public.visible_products select ('00000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1000, 1060) g`);
    const distinct = Array.from({ length: 60 }, (_, i) => ({ product_id: uuid(1000 + i) }));
    const capped = await db.query<{ n: number }>("select public.fn_recently_viewed_merge($1::jsonb) as n", [JSON.stringify(distinct)]);
    assert.equal(capped.rows[0]!.n, 50);

    await db.exec(`
      create or replace function public.fn_recently_viewed_prune(p_user uuid) returns void language sql security definer
        set search_path to 'public'
        as $function$
          select public.fn_assert_active_actor();
          delete from public.recently_viewed
          where p_user = auth.uid()
            and user_id = p_user
            and product_id in (
              select product_id from (
                select product_id, row_number() over (order by viewed_at desc) rn
                from public.recently_viewed where user_id = p_user
              ) ranked where rn > 20
            );
        $function$;
      delete from public.recently_viewed;
      insert into public.recently_viewed (user_id, product_id, viewed_at)
        select '${userA}', ('00000000-0000-0000-0000-' || lpad((2000 + g)::text, 12, '0'))::uuid, now()
        from generate_series(1, 25) g;
      insert into public.recently_viewed (user_id, product_id, viewed_at)
        select '${userB}', ('00000000-0000-0000-0000-' || lpad((3000 + g)::text, 12, '0'))::uuid, now()
        from generate_series(1, 25) g;
      set test.uid = '${userA}';
    `);
    await db.query("select public.fn_recently_viewed_prune($1::uuid)", [userB]);
    const untouched = await db.query<{ n: number }>("select count(*)::int as n from public.recently_viewed where user_id = $1::uuid", [userB]);
    assert.equal(untouched.rows[0]!.n, 25);
    await db.query("select public.fn_recently_viewed_prune($1::uuid)", [userA]);
    const trimmed = await db.query<{ n: number }>("select count(*)::int as n from public.recently_viewed where user_id = $1::uuid", [userA]);
    assert.equal(trimmed.rows[0]!.n, 20);
    const stillB = await db.query<{ n: number }>("select count(*)::int as n from public.recently_viewed where user_id = $1::uuid", [userB]);
    assert.equal(stillB.rows[0]!.n, 25);
  } finally {
    await db.close();
  }
});

test("L13/L78/L109 fn_request_refund validates evidence paths and item count", async () => {
  const db = new PGlite();
  const uid = uuid(50);
  const orderId = uuid(51);
  const other = uuid(52);
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select '${uid}'::uuid $$;
      create function public.fn_assert_active_actor() returns void language sql as $$ select $$;
      create table public.orders (id uuid primary key, user_id uuid, delivered_at timestamptz, status text, number text);
      insert into public.orders values ('${orderId}', '${uid}', now(), 'completed', 'ETS-26-001');
      ${fnSql("fn_request_refund")}
    `);
    const call = async (evidence: unknown, items: unknown) => {
      const res = await db.query<{ r: { ok: boolean; reason?: string } }>(
        "select public.fn_request_refund($1::uuid, 'return', $2::jsonb, 'desc', $3::jsonb) as r",
        [orderId, JSON.stringify(items), JSON.stringify(evidence)],
      );
      return res.rows[0]!.r;
    };
    const goodPath = `u/${uid}/evidence-1.webp`;
    assert.deepEqual(await call([`u/${other}/evidence.webp`], []), { ok: false, reason: "bad_evidence" });
    assert.deepEqual(await call(["u/not-a-path/evidence.webp"], []), { ok: false, reason: "bad_evidence" });
    assert.deepEqual(await call([`u/${uid}/../evidence.webp`], []), { ok: false, reason: "bad_evidence" });
    assert.deepEqual(await call([123], []), { ok: false, reason: "bad_evidence" });
    assert.deepEqual(await call({ not: "array" }, []), { ok: false, reason: "bad_evidence" });
    assert.deepEqual(await call([goodPath], []), { ok: false, reason: "no_items" });
    assert.deepEqual(await call([goodPath], { not: "array" }), { ok: false, reason: "no_items" });
    const tooMany = Array.from({ length: 51 }, (_, i) => ({ order_item_id: uuid(60 + i), qty: 1, reason: "defect" }));
    assert.deepEqual(await call([goodPath], tooMany), { ok: false, reason: "too_many_items" });
    assert.match(fnSql("fn_request_refund"), /'reason', 'duplicate_item'/);
  } finally {
    await db.close();
  }
});

test("orders/payment functions compile with the new guards", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.orders (id uuid, number text);
      create table public.coupons (id uuid, code text);
      ${fnSql("fn_create_order")}
      ${fnSql("fn_confirm_payment")}
      ${fnSql("fn_cancel_order_admin")}
    `);
    const rows = await db.query<{ proname: string }>(
      "select proname from pg_proc where proname in ('fn_create_order','fn_confirm_payment','fn_cancel_order_admin') order by proname",
    );
    assert.deepEqual(rows.rows.map((r) => r.proname), ["fn_cancel_order_admin", "fn_confirm_payment", "fn_create_order"]);
  } finally {
    await db.close();
  }
});

test("L70/L46 fn_apply_coupon bounds inputs and client execute is revoked; L50 c_scope_ok revoked", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create role probe;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;
      create table public.coupons (id uuid primary key, code text, status text);
      create function public.c_scope_ok(p_coupon_id uuid, v_line jsonb) returns boolean language sql
        as $$ select true $$;
      grant execute on function public.c_scope_ok(uuid, jsonb) to public, anon, authenticated;
      ${revokeLine(/revoke all on function public\.c_scope_ok\(uuid, jsonb\)/)}
      ${fnSql("fn_apply_coupon")}
      grant execute on function public.fn_apply_coupon(text, jsonb) to public, anon, authenticated;
      ${revokeLine(/revoke all on function public\.fn_apply_coupon\(text, jsonb\)/)}
    `);
    const call = async (code: string, lines: unknown) => {
      const res = await db.query<{ r: { ok: boolean; reason?: string } }>(
        "select public.fn_apply_coupon($1, $2::jsonb) as r",
        [code, JSON.stringify(lines)],
      );
      return res.rows[0]!.r;
    };
    const line = { unit_price_piastres: 1000, qty: 1 };
    assert.deepEqual(await call("CODE", Array.from({ length: 61 }, () => line)), { ok: false, reason: "too_many_lines" });
    assert.deepEqual(await call("CODE", { not: "an-array" }), { ok: false, reason: "too_many_lines" });
    assert.deepEqual(await call("X".repeat(41), []), { ok: false, reason: "bad_code" });

    const acl = await db.query<{ anon_coupon: boolean; auth_coupon: boolean; probe_coupon: boolean; auth_scope: boolean; anon_scope: boolean }>(`
      select has_function_privilege('anon', 'public.fn_apply_coupon(text,jsonb)', 'EXECUTE') as anon_coupon,
             has_function_privilege('authenticated', 'public.fn_apply_coupon(text,jsonb)', 'EXECUTE') as auth_coupon,
             has_function_privilege('probe', 'public.fn_apply_coupon(text,jsonb)', 'EXECUTE') as probe_coupon,
             has_function_privilege('authenticated', 'public.c_scope_ok(uuid,jsonb)', 'EXECUTE') as auth_scope,
             has_function_privilege('anon', 'public.c_scope_ok(uuid,jsonb)', 'EXECUTE') as anon_scope
    `);
    assert.deepEqual(acl.rows[0], {
      anon_coupon: false, auth_coupon: false, probe_coupon: false, auth_scope: false, anon_scope: false,
    });
  } finally {
    await db.close();
  }
});

test("L55 fn_cart_add and fn_cart_merge enforce the 60-line cap", async () => {
  const db = new PGlite();
  const uid = uuid(200);
  try {
    await db.exec(`
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select '${uid}'::uuid $$;
      create function public.fn_assert_active_actor() returns void language sql as $$ select $$;
      create function public.fn_cart_resolve(p_variant_id uuid) returns table (ov_product_id uuid, ov_stock integer)
        language sql stable as $$ select ('00000000-0000-0000-0000-' || lpad(900::text, 12, '0'))::uuid, 10 $$;
      create function public.fn_cart_get() returns jsonb language sql stable as $$ select '[]'::jsonb $$;
      create table public.cart_items (
        user_id uuid, variant_id uuid, product_id uuid, qty integer not null, primary key (user_id, variant_id)
      );
      insert into public.cart_items
        select '${uid}', ('00000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid,
               ('00000000-0000-0000-0000-' || lpad(900::text, 12, '0'))::uuid, 1
        from generate_series(1, 60) g;
      ${fnSql("fn_cart_add")}
      ${fnSql("fn_cart_merge")}
    `);
    await assert.rejects(
      () => db.query("select public.fn_cart_add($1::uuid, 1)", [uuid(61)]),
      /cart_too_many_lines/,
    );
    const existing = await db.query<{ r: { qty: number } }>("select public.fn_cart_add($1::uuid, 1) as r", [uuid(1)]);
    assert.ok(existing.rows[0]!.r.qty > 1);

    const merged = await db.query<{ r: { notices: Array<{ variant_id: string; key: string }> } }>(
      "select public.fn_cart_merge($1::jsonb) as r",
      [JSON.stringify([{ variant_id: uuid(61), qty: 1 }])],
    );
    assert.deepEqual(merged.rows[0]!.r.notices, [{ variant_id: uuid(61), key: "limit" }]);
    const count = await db.query<{ n: number }>("select count(*)::int as n from public.cart_items");
    assert.equal(count.rows[0]!.n, 60);

    await db.exec("delete from public.cart_items");
    const batch = Array.from({ length: 61 }, (_, i) => ({ variant_id: uuid(500 + i), qty: 1 }));
    const mergedMany = await db.query<{ r: { notices: Array<{ key: string }> } }>(
      "select public.fn_cart_merge($1::jsonb) as r",
      [JSON.stringify(batch)],
    );
    assert.equal(mergedMany.rows[0]!.r.notices.filter((n) => n.key === "limit").length, 1);
    const capped = await db.query<{ n: number }>("select count(*)::int as n from public.cart_items");
    assert.equal(capped.rows[0]!.n, 60);
  } finally {
    await db.close();
  }
});

test("L82 fn_search_products clamps page and per_page and keeps the p_attrs caps", async () => {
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
      insert into v_storefront_products(id, name_ar, name_en, store_name_ar, store_name_en, min_price_piastres, stock_total, is_listable, published_at) values
        ('${uuid(1)}', 'أ', 'A', 'متجر', 'Store', 200000, 5, true, now()),
        ('${uuid(2)}', 'ب', 'B', 'متجر', 'Store', 150000, 5, true, now());
      insert into product_facets values ('${uuid(1)}', '${attr}', '${opt}');
      ${fnSql("fn_search_products")}
    `);
    const tooManyAttrs = Array.from({ length: 11 }, () => ({ attribute_id: uuid(100), option_ids: [] }));
    await assert.rejects(
      () => db.query("select fn_search_products(p_attrs => $1::jsonb)", [JSON.stringify(tooManyAttrs)]),
      /too many attribute filters/,
    );
    const huge = await db.query<{ r: { page: number; per_page: number; total: number; items: unknown[] } }>(
      "select fn_search_products(p_page => 999999, p_per_page => 0) as r",
    );
    assert.equal(Number(huge.rows[0]!.r.page), 500);
    assert.equal(Number(huge.rows[0]!.r.per_page), 1);
    assert.equal(Number(huge.rows[0]!.r.total), 2);
    assert.deepEqual(huge.rows[0]!.r.items, []);
    const low = await db.query<{ r: { page: number; per_page: number } }>(
      "select fn_search_products(p_page => -5, p_per_page => 9999) as r",
    );
    assert.equal(Number(low.rows[0]!.r.page), 1);
    assert.equal(Number(low.rows[0]!.r.per_page), 60);
  } finally {
    await db.close();
  }
});
