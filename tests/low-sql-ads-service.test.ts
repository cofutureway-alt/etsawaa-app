import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const sql = readFileSync(new URL("../supabase/migrations/20261219000020_low_ads_service_test_guards.sql", import.meta.url), "utf8");
const fnDef = (name: string) => {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.ok(start >= 0, name);
  const end = sql.indexOf("$function$;", start);
  return sql.slice(start, end + "$function$;".length);
};
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

test("L76/L86 migration is LF, wrapped in a transaction, and comments name the findings", () => {
  assert.ok(!sql.includes("\r"));
  assert.match(sql, /^begin;/);
  assert.match(sql.trimEnd(), /commit;$/);
  assert.match(sql, /-- L76 \(X-66b8d0f9ae\).*fn_admin_service_order/s);
  const decide = sql.indexOf("CREATE OR REPLACE FUNCTION public.fn_admin_decide_ad_order");
  const decideComment = sql.slice(sql.lastIndexOf("--", decide), decide);
  assert.match(decideComment, /L76 \(X-66b8d0f9ae\)/);
  assert.match(decideComment, /L86 \(X-173cbf0ccd\)/);
  const place = sql.indexOf("CREATE OR REPLACE FUNCTION public.fn_vendor_place_ad_order");
  assert.match(sql.slice(sql.lastIndexOf("--", place), place), /L86 \(X-173cbf0ccd\)/);
});

async function seedBase(db: PGlite) {
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    grant usage on schema auth to anon, authenticated, service_role;
    create function auth.uid() returns uuid language sql stable as $$ select '${uuid(1)}'::uuid $$;
    create function public.fn_assert_active_actor() returns void language sql as $$ select $$;
    create function public.fn_assert_my_store_operational() returns void language sql as $$ select $$;
    create function public.own_vendor_id() returns uuid language sql stable as $$ select '${uuid(10)}'::uuid $$;
    create function public.is_admin() returns boolean language sql stable as $$ select false $$;
    create function public.has_permission(p text) returns boolean language sql stable
      as $$ select p = any(string_to_array(coalesce(current_setting('test.perms', true), ''), ',')) $$;
    create function public.fn_audit(text, text, text, jsonb, jsonb) returns void language sql as $$ select $$;
    create table public.tx_calls(vendor_id uuid, kind text, amount int, ref text, reason text);
    create table public.notifications(user_id uuid, key text, body jsonb);
    create function public.fn_post_transaction(vendor uuid, kind text, amount int, ref text, reason text, order_id uuid, group_id uuid, meta jsonb) returns jsonb
      language sql as $$ insert into public.tx_calls(vendor_id, kind, amount, ref, reason) values (vendor, kind, amount, ref, reason); select '{"ok":true}'::jsonb $$;
    create function public.fn_notify(uid uuid, key text, body jsonb) returns void language sql
      as $$ insert into public.notifications values (uid, key, body) $$;
    create table public.vendors(id uuid primary key, status text, owner_id uuid, store_name_ar text, store_name_en text);
    insert into public.vendors values ('${uuid(10)}', 'active', '${uuid(2)}', 'متجر', 'Store');
    create table public.ad_packages(id uuid primary key, name_en text, is_active boolean, visibility text, items jsonb,
      price_piastres int, discount_percent int, discount_ends_at timestamptz, duration_days int, impressions_included int);
    create function public.fn_ad_package_price(p public.ad_packages) returns int language sql as $$ select p.price_piastres $$;
    create table public.ad_orders(id uuid primary key default gen_random_uuid(), number text, attempt_key uuid, vendor_id uuid, package_id uuid,
      package_snapshot jsonb, assignments jsonb, amount_piastres int, payment_method text, payment_mode text default 'live' not null, status text,
      payment_status text, notes text, created_by uuid, decided_by uuid, decided_at timestamptz, starts_at timestamptz, ends_at timestamptz,
      reject_reason text, refund_method text, refunded_at timestamptz, paid_at timestamptz, created_at timestamptz default now());
    create function public.fn_ads_notify_admins(ad_orders) returns void language sql as $$ select $$;
    create table public.ad_placements(code text primary key, kind text, needs_product boolean default false, needs_image boolean default false);
    insert into public.ad_placements values ('home_section', 'home_section', false, false), ('store_spotlight', 'banner', false, false),
      ('category_banner', 'banner', false, true), ('product_page', 'product_page', true, false);
    create table public.products(id uuid primary key, vendor_id uuid, status text, deleted_at timestamptz);
    create view public.v_storefront_products as select p.id, false as has_sale, null::numeric as event_percent from public.products p;
    create table public.categories(id uuid primary key, deleted_at timestamptz);
    create table public.banners(id uuid primary key default gen_random_uuid(), title_ar text, title_en text, image_path text, link_url text,
      position int, is_active boolean, starts_at timestamptz, ends_at timestamptz, placement text, vendor_id uuid, category_id uuid, created_at timestamptz default now());
    create table public.ad_campaigns(id uuid primary key default gen_random_uuid(), package_id uuid, vendor_id uuid, product_id uuid,
      source text, status text, started_at timestamptz, ends_at timestamptz, order_id uuid, placement text, section text, spot text,
      category_id uuid, template text, image_path text, link_url text, position int, impressions_limit int, banner_id uuid, granted_by uuid);
    create table public.wallets(vendor_id uuid primary key, available_piastres int);
    create table public.withdrawal_requests(id uuid primary key default gen_random_uuid(), vendor_id uuid, amount_piastres int, method text,
      details jsonb, requested_by uuid, kind text, reference text, created_at timestamptz default now());
    create table public.wallet_transactions(id uuid primary key default gen_random_uuid(), vendor_id uuid, type text, amount_piastres int,
      reference text, reason text, created_by uuid);
    create sequence public.ad_order_seq;
    insert into public.ad_packages values ('${uuid(20)}', 'pack', true, 'vendors',
      '[{"placement":"store_spotlight","count":1}]'::jsonb, 50000, 0, null, 7, null);
    grant all on all tables in schema public to authenticated;
    grant usage on all sequences in schema public to authenticated;
  `);
  await db.exec(fnDef("fn_vendor_place_ad_order"));
  await db.exec(fnDef("fn_admin_decide_ad_order"));
}

test("L86 SQL: vendor ad placement and admin approval reject unsafe link_url schemes", async () => {
  const db = new PGlite();
  const order = (n: number, over: { mode?: string; link?: string; status?: string; paid?: string; items?: unknown; assignments?: unknown }) => db.query(`
    insert into public.ad_orders(id, number, vendor_id, package_id, package_snapshot, assignments, amount_piastres, payment_method,
      payment_mode, status, payment_status)
    values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, 50000, 'card', $7, $8, $9)`, [
    uuid(n), `AD-26-${n}`, uuid(10), uuid(20),
    JSON.stringify({ name_ar: "باقة", name_en: "pack", duration_days: 7, impressions_included: 100,
      items: over.items ?? [{ placement: "store_spotlight", count: 1 }] }),
    JSON.stringify(over.assignments ?? [{ placement: "store_spotlight", link_url: over.link ?? "" }]),
    over.mode ?? "live", over.status ?? "in_review", over.paid ?? "paid",
  ]);
  const decide = async (id: string, decision: string, banners: unknown = [], reason: string | null = null) =>
    (await db.query<{ result: { ok: boolean; reason?: string } }>(
      "select public.fn_admin_decide_ad_order($1, $2, $3, 'wallet', $4::jsonb) as result",
      [id, decision, reason, JSON.stringify(banners)],
    )).rows[0]!.result;
  try {
    await seedBase(db);
    await db.exec("set role authenticated; set test.perms = 'ads.manage,banners.manage'");

    const place = async (n: number, link: string) => (await db.query<{ result: { ok: boolean; reason?: string } }>(
      "select public.fn_vendor_place_ad_order($1::jsonb) as result",
      [JSON.stringify({ attempt_key: uuid(90 + n), package_id: uuid(20), method: "card", assignments: [{ placement: "store_spotlight", link_url: link }] })],
    )).rows[0]!.result;

    for (const [n, bad] of ["javascript:alert(1)", "data:text/html,<b>x</b>", "//evil.example/x", "/\\evil.example/x", "vbscript:x", "mailto:a@b.c"].entries()) {
      assert.deepEqual(await place(n, bad), { ok: false, reason: "bad_link", placement: "store_spotlight" }, bad);
    }
    for (const [n, good] of ["", "https://example.com/x?y=1", "http://example.com", "HTTPS://Example.com/X", "/ar/store/demo", "/"].entries()) {
      assert.equal((await place(10 + n, good)).ok, true, good);
    }

    // test-mode paid ad order cannot be approved, and rejecting it posts no real refund
    await order(40, { mode: "test", link: "/ar/store/demo", status: "in_review" });
    assert.deepEqual(await decide(uuid(40), "approve"), { ok: false, reason: "test_order" });
    const approvedState = (await db.query<{ status: string; campaigns: number }>(
      "select o.status, (select count(*)::int from public.ad_campaigns c where c.order_id = o.id) as campaigns from public.ad_orders o where o.id = $1", [uuid(40)],
    )).rows[0]!;
    assert.deepEqual(approvedState, { status: "in_review", campaigns: 0 });
    assert.deepEqual(await decide(uuid(40), "reject", [], "bad"), { ok: true });
    assert.equal((await db.query<{ tx: number }>("select count(*)::int as tx from public.tx_calls")).rows[0]!.tx, 0);
    const rejectedState = (await db.query<{ status: string; payment_status: string }>(
      "select status, payment_status from public.ad_orders where id = $1", [uuid(40)],
    )).rows[0]!;
    assert.deepEqual(rejectedState, { status: "rejected", payment_status: "paid" });
    const rejectedBody = (await db.query<{ body: { en: { body: string } } }>(
      "select body from public.notifications where key = 'ad_order_rejected' order by user_id",
    )).rows[0]!.body.en.body;
    assert.ok(!/refunded|payout/i.test(rejectedBody), rejectedBody);

    // live paid order still refunds
    await order(41, { mode: "live", link: "/ar/store/demo" });
    assert.deepEqual(await decide(uuid(41), "reject", [], "bad"), { ok: true });
    assert.deepEqual((await db.query("select kind, amount from public.tx_calls")).rows, [{ kind: "ad_refund", amount: 50000 }]);
    assert.deepEqual((await db.query("select status, payment_status from public.ad_orders where id = $1", [uuid(41)])).rows[0],
      { status: "rejected", payment_status: "refunded" });

    // unsafe assignment link blocks approval and leaves nothing behind
    await order(42, { mode: "live", link: "javascript:alert(1)" });
    assert.deepEqual(await decide(uuid(42), "approve", [{ placement: "bottom", image_path: "banners/a.png", link_url: "" }]),
      { ok: false, reason: "bad_link" });
    assert.deepEqual((await db.query("select status from public.ad_orders where id = $1", [uuid(42)])).rows[0], { status: "in_review" });
    assert.equal((await db.query<{ n: number }>("select count(*)::int as n from public.ad_campaigns")).rows[0]!.n, 0);
    assert.equal((await db.query<{ n: number }>("select count(*)::int as n from public.banners")).rows[0]!.n, 0);

    // unsafe banner link supplied by the admin also blocks approval
    await order(43, { mode: "live", link: "/ar/store/demo" });
    assert.deepEqual(await decide(uuid(43), "approve", [{ placement: "bottom", image_path: "banners/a.png", link_url: "data:text/html,x" }]),
      { ok: false, reason: "bad_link" });
    assert.equal((await db.query<{ n: number }>("select count(*)::int as n from public.ad_campaigns")).rows[0]!.n, 0);

    // safe banner link approves and is stored on both banner and campaign
    assert.deepEqual(await decide(uuid(43), "approve", [{ placement: "bottom", image_path: "banners/a.png", link_url: "https://example.com/offer" }]),
      { ok: true });
    assert.deepEqual((await db.query("select link_url from public.banners")).rows, [{ link_url: "https://example.com/offer" }]);
    assert.deepEqual((await db.query("select link_url, status from public.ad_campaigns")).rows, [{ link_url: "https://example.com/offer", status: "active" }]);

    // reusing an existing banner whose stored link is unsafe is refused and rolled back
    await db.query("insert into public.banners(id, title_ar, title_en, image_path, link_url) values ($1, 'site', 'site', 'banners/b.png', 'javascript:alert(1)')", [uuid(60)]);
    await order(44, { mode: "live", link: "" });
    assert.deepEqual(await decide(uuid(44), "approve", [{ banner_id: uuid(60), placement: "bottom", link_url: "" }]),
      { ok: false, reason: "bad_link" });
    assert.deepEqual((await db.query("select status from public.ad_orders where id = $1", [uuid(44)])).rows[0], { status: "in_review" });
    assert.equal((await db.query<{ n: number }>("select count(*)::int as n from public.banners where link_url = 'javascript:alert(1)'")).rows[0]!.n, 1);
  } finally {
    await db.close();
  }
});

test("L76 SQL: test-mode paid service order rejection posts no wallet refund, live still does", async () => {
  const db = new PGlite();
  try {
    await seedBase(db);
    await db.exec(`
      create table public.service_orders(id uuid primary key, number text, vendor_id uuid, amount_piastres int, payment_method text,
        payment_mode text default 'live' not null, payment_status text, status text, reject_reason text, refund_method text,
        refunded_at timestamptz, quote_note text, scheduled_at timestamptz, updated_at timestamptz default now(),
        delivered_files text[], delivered_links text[], delivery_note text, delivered_at timestamptz, completed_at timestamptz);
      create table public.service_events(order_id uuid, kind text, note text, meta jsonb);
      create function public.fn_service_event(oid uuid, kind text, note text, meta jsonb default '{}'::jsonb) returns void language sql
        as $$ insert into public.service_events values (oid, kind, note, meta) $$;
      create function public.fn_service_notify_vendor(service_orders, text, text, text) returns void language sql as $$ select $$;
      insert into public.service_orders(id, number, vendor_id, amount_piastres, payment_mode, payment_status, status) values
        ('${uuid(50)}', 'SV-1', '${uuid(10)}', 5000, 'test', 'paid', 'new'),
        ('${uuid(51)}', 'SV-2', '${uuid(10)}', 5000, 'live', 'paid', 'new'),
        ('${uuid(52)}', 'SV-3', '${uuid(10)}', 5000, 'test', 'unpaid', 'pending_payment');
      grant all on public.service_orders, public.service_events to authenticated;
    `);
    await db.exec(fnDef("fn_admin_service_order"));
    await db.exec("set role authenticated; set test.perms = 'services.manage'");
    const reject = async (id: string) => (await db.query<{ result: { ok: boolean } }>(
      "select public.fn_admin_service_order($1, 'reject', $2::jsonb) as result", [id, JSON.stringify({ note: "no" })],
    )).rows[0]!.result;

    assert.deepEqual(await reject(uuid(50)), { ok: true, status: "rejected" });
    assert.equal((await db.query<{ n: number }>("select count(*)::int as n from public.tx_calls")).rows[0]!.n, 0);
    assert.deepEqual((await db.query("select status, payment_status, refund_method from public.service_orders where id = $1", [uuid(50)])).rows[0],
      { status: "rejected", payment_status: "paid", refund_method: null });
    assert.deepEqual((await db.query("select kind, meta->>'refunded' as refunded from public.service_events where order_id = $1", [uuid(50)])).rows[0],
      { kind: "rejected", refunded: "false" });

    assert.deepEqual(await reject(uuid(51)), { ok: true, status: "rejected" });
    assert.deepEqual((await db.query("select kind, amount from public.tx_calls")).rows, [{ kind: "service_refund", amount: 5000 }]);
    assert.deepEqual((await db.query("select status, payment_status, refund_method from public.service_orders where id = $1", [uuid(51)])).rows[0],
      { status: "rejected", payment_status: "refunded", refund_method: "wallet" });
    assert.deepEqual((await db.query("select kind, meta->>'refunded' as refunded from public.service_events where order_id = $1", [uuid(51)])).rows[0],
      { kind: "rejected", refunded: "true" });

    // other actions keep working
    assert.deepEqual((await db.query<{ result: { ok: boolean; status: string } }>(
      "select public.fn_admin_service_order($1, 'quote', $2::jsonb) as result", [uuid(52), JSON.stringify({ amount_piastres: 7000, note: "q" })],
    )).rows[0]!.result, { ok: true, status: "pending_payment" });
  } finally {
    await db.close();
  }
});
