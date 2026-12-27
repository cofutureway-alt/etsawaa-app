import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { action, loader } from "../app/routes/api/portal/team-stats";
import { action as salesAction } from "../app/routes/api/portal/sales";
import { action as todayAction } from "../app/routes/api/portal/today-activity";

const sql = ["20261223000040_portal_team_stats", "20261225000030_portal_real_products", "20261225000040_portal_own_products", "20261225000050_portal_person_months"]
  .map((name) => readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8")).join("\n");
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

test("monthly product numbers: only accepted products in active merchant stores, by Cairo month", async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.profiles(id uuid primary key, role text);
    create table public.vendors(id uuid primary key, store_name_ar text, store_name_en text, owner_id uuid, status text);
    create table public.products(id uuid primary key default gen_random_uuid(), vendor_id uuid, status text, created_at timestamptz, deleted_at timestamptz);
    create table public.vendor_staff_attribution(vendor_id uuid primary key, portal_employee_id uuid);
  `);
  await db.exec(sql);
  const stats = async (day: string) =>
    (await db.query<{ r: Record<string, unknown> }>("select public.fn_portal_team_stats($1::date) as r", [day])).rows[0]!.r;
  assert.deepEqual(await stats("2026-12-23"), {
    as_of: "2026-12-23", totals: { products: 0, waiting: 0 }, months: [{ month: "2026-12", products: 0 }],
    previous_same_days: { products: 0 }, stores: [], stores_count: 0, staff: [], own_stores: [],
  });
  await db.exec(`
    insert into public.profiles values ('${uuid(11)}', 'vendor'), ('${uuid(12)}', 'vendor'), ('${uuid(13)}', 'vendor'), ('${uuid(14)}', 'vendor'), ('${uuid(15)}', 'staff'), ('${uuid(16)}', 'admin'), ('${uuid(17)}', 'vendor');
    insert into public.vendors values
      ('${uuid(1)}', 'أ', 'A', '${uuid(11)}', 'active'), ('${uuid(2)}', 'ب', 'B', '${uuid(12)}', 'active'),
      ('${uuid(3)}', 'ج', 'C', '${uuid(13)}', 'active'), ('${uuid(4)}', 'د', 'Empty', '${uuid(14)}', 'active'),
      ('${uuid(5)}', 'ه', 'Staff store', '${uuid(15)}', 'active'), ('${uuid(6)}', 'و', 'Admin store', '${uuid(16)}', 'active'),
      ('${uuid(7)}', 'ز', 'Suspended', '${uuid(17)}', 'suspended');
    insert into public.vendor_staff_attribution values ('${uuid(1)}', '${uuid(90)}'), ('${uuid(2)}', '${uuid(90)}'), ('${uuid(3)}', null), ('${uuid(5)}', '${uuid(91)}');
    insert into public.products(vendor_id, status, created_at, deleted_at) values
      ('${uuid(1)}', 'approved', '2026-12-01 00:00 Africa/Cairo', null),
      ('${uuid(1)}', 'draft',    '2026-12-23 23:59 Africa/Cairo', null),
      ('${uuid(1)}', 'approved', '2026-12-24 00:00 Africa/Cairo', null),
      ('${uuid(1)}', 'approved', '2026-12-05 12:00 Africa/Cairo', now()),
      ('${uuid(2)}', 'pending',  '2026-11-30 23:59 Africa/Cairo', null),
      ('${uuid(2)}', 'rejected', '2026-11-23 23:59 Africa/Cairo', null),
      ('${uuid(2)}', 'approved', '2026-11-23 23:59 Africa/Cairo', null),
      ('${uuid(2)}', 'approved', '2026-11-24 00:00 Africa/Cairo', null),
      ('${uuid(2)}', 'pending',  '2026-12-02 12:00 Africa/Cairo', null),
      ('${uuid(5)}', 'approved', '2026-08-02 12:00 Africa/Cairo', null),
      ('${uuid(5)}', 'approved', '2026-12-02 12:00 Africa/Cairo', null),
      ('${uuid(5)}', 'pending',  '2026-12-02 12:00 Africa/Cairo', null),
      ('${uuid(5)}', 'pending',  '2026-12-03 12:00 Africa/Cairo', null),
      ('${uuid(5)}', 'pending',  '2026-11-03 12:00 Africa/Cairo', null),
      ('${uuid(6)}', 'approved', '2026-12-03 12:00 Africa/Cairo', null),
      ('${uuid(7)}', 'approved', '2026-12-03 12:00 Africa/Cairo', null),
      ('${uuid(3)}', 'approved', '2026-11-01 00:00 Africa/Cairo', null),
      ('${uuid(3)}', 'approved', '2026-09-10 12:00 Africa/Cairo', null),
      ('${uuid(3)}', 'approved', '2026-12-10 12:00 Africa/Cairo', null);
  `);
  assert.deepEqual(await stats("2026-12-23"), {
    as_of: "2026-12-23",
    totals: { products: 6, waiting: 2 },
    months: [{ month: "2026-09", products: 1 }, { month: "2026-10", products: 0 }, { month: "2026-11", products: 3 }, { month: "2026-12", products: 2 }],
    previous_same_days: { products: 2 },
    stores: [
      { store_id: uuid(3), name_ar: "ج", name_en: "C", products: 3 },
      { store_id: uuid(2), name_ar: "ب", name_en: "B", products: 2 },
      { store_id: uuid(1), name_ar: "أ", name_en: "A", products: 1 },
    ],
    stores_count: 3,
    staff: [
      { staff_key: uuid(90), products: 1, previous: 1, waiting: 1,
        month: { published: 1, waiting: 1, rejected: 0 }, all: { published: 3, waiting: 2, rejected: 1 },
        months: [{ month: "2026-11", products: 2 }, { month: "2026-12", products: 1 }] },
    ],
    // stores that staff and administrators own are never part of a person's merchants, even when linked to one
    own_stores: [
      { site_user_id: uuid(15), month: { published: 1, waiting: 2, rejected: 0 }, all: { published: 2, waiting: 3, rejected: 0 } },
      { site_user_id: uuid(16), month: { published: 1, waiting: 0, rejected: 0 }, all: { published: 1, waiting: 0, rejected: 0 } },
    ],
  });
  assert.equal((await stats("2028-01-31")).months instanceof Array && ((await stats("2028-01-31")).months as unknown[]).length, 12);
  await db.exec("set role authenticated");
  await assert.rejects(stats("2026-12-23"), /permission denied/);
  await db.exec("reset role; set role service_role");
  assert.equal(((await stats("2026-12-23")).totals as { products: number }).products, 6);
  await db.close();
});

test("sales: merchants' orders only, split into completed, in progress and paid", async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.profiles(id uuid primary key, role text);
    create table public.vendors(id uuid primary key, owner_id uuid, status text);
    create table public.orders(id uuid primary key, status text, payment_status text, payment_mode text default 'live', total_piastres integer, created_at timestamptz);
    create table public.order_vendor_groups(order_id uuid, vendor_id uuid, status text, items_subtotal_piastres integer, discount_piastres integer default 0, commission_piastres integer);
  `);
  await db.exec(readFileSync(new URL("../supabase/migrations/20261227000010_portal_sales.sql", import.meta.url), "utf8"));
  const sales = async (day: string) =>
    (await db.query<{ r: { as_of: string; sales: Record<string, Record<string, number>> } }>("select public.fn_portal_sales($1::date) as r", [day])).rows[0]!.r;
  const none = {
    orders: 0, total_piastres: 0, completed_orders: 0, completed_piastres: 0, in_progress_orders: 0, in_progress_piastres: 0,
    shipping_orders: 0, shipping_piastres: 0, paid_orders: 0, paid_piastres: 0, merchants_piastres: 0, commission_piastres: 0, fees_piastres: 0,
  };
  assert.deepEqual(await sales("2026-12-27"), { as_of: "2026-12-27", sales: { all: none, month: none } });
  await db.exec(`
    insert into public.profiles values ('${uuid(11)}', 'vendor'), ('${uuid(12)}', 'staff'), ('${uuid(13)}', 'admin');
    insert into public.vendors values ('${uuid(1)}', '${uuid(11)}', 'active'), ('${uuid(2)}', '${uuid(12)}', 'active'), ('${uuid(3)}', '${uuid(13)}', 'active'), ('${uuid(4)}', '${uuid(11)}', 'suspended');
    insert into public.orders(id, status, payment_status, payment_mode, total_piastres, created_at) values
      ('${uuid(20)}', 'completed',       'cod_collected',      'live', 101000, '2026-11-30 23:59 Africa/Cairo'),
      ('${uuid(21)}', 'completed',       'paid',               'live',  60000, '2026-12-01 00:00 Africa/Cairo'),
      ('${uuid(22)}', 'processing',      'cod_pending',        'live',  30000, '2026-12-10 12:00 Africa/Cairo'),
      ('${uuid(23)}', 'on_hold',         'paid',               'live',  21000, '2026-12-11 12:00 Africa/Cairo'),
      ('${uuid(24)}', 'cancelled',       'unpaid',             'live',  70000, '2026-12-11 12:00 Africa/Cairo'),
      ('${uuid(25)}', 'pending_payment', 'unpaid',             'live',  70000, '2026-12-11 12:00 Africa/Cairo'),
      ('${uuid(26)}', 'completed',       'paid',               'test',  70000, '2026-12-11 12:00 Africa/Cairo'),
      ('${uuid(27)}', 'completed',       'refunded',           'live',  70000, '2026-12-11 12:00 Africa/Cairo'),
      ('${uuid(28)}', 'completed',       'paid',               'live',  70000, '2026-12-11 12:00 Africa/Cairo'),
      ('${uuid(29)}', 'processing',      'paid',               'live',  95000, '2026-12-12 12:00 Africa/Cairo'),
      ('${uuid(30)}', 'processing',      'cod_pending',        'live',  50000, '2026-12-28 00:00 Africa/Cairo');
    insert into public.order_vendor_groups values
      ('${uuid(20)}', '${uuid(1)}', 'delivered',         100000, 10000, 9000),
      ('${uuid(21)}', '${uuid(4)}', 'delivered',          50000,     0, 5000),
      ('${uuid(22)}', '${uuid(1)}', 'preparing',          20000,     0, 2000),
      ('${uuid(23)}', '${uuid(1)}', 'out_for_delivery',   20000,  9000, 1000),
      ('${uuid(24)}', '${uuid(1)}', 'cancelled',          60000,     0, 6000),
      ('${uuid(25)}', '${uuid(1)}', 'pending',            60000,     0, 6000),
      ('${uuid(26)}', '${uuid(1)}', 'delivered',          60000,     0, 6000),
      ('${uuid(27)}', '${uuid(1)}', 'delivered',          60000,     0, 6000),
      ('${uuid(28)}', '${uuid(3)}', 'delivered',          60000,     0, 6000),
      ('${uuid(29)}', '${uuid(1)}', 'preparing',          30000,     0, 3000),
      ('${uuid(29)}', '${uuid(2)}', 'handed_to_carrier',  40000,     0, 4000),
      ('${uuid(29)}', '${uuid(4)}', 'cancelled',          15000,     0, 1500),
      ('${uuid(30)}', '${uuid(1)}', 'pending',            40000,     0, 4000);
  `);
  const { sales: numbers } = await sales("2026-12-27");
  // order 29 keeps 30,000 of goods and 10,000 of fees: the staff store's goods and the cancelled part are left out
  const month = {
    orders: 4, total_piastres: 151000, completed_orders: 1, completed_piastres: 60000, in_progress_orders: 3, in_progress_piastres: 91000,
    shipping_orders: 1, shipping_piastres: 21000, paid_orders: 3, paid_piastres: 121000, merchants_piastres: 82000, commission_piastres: 9000, fees_piastres: 30000,
  };
  assert.deepEqual(numbers.month, month);
  assert.deepEqual(numbers.all, {
    ...month, orders: 5, total_piastres: 252000, completed_orders: 2, completed_piastres: 161000,
    paid_orders: 4, paid_piastres: 222000, merchants_piastres: 163000, commission_piastres: 18000, fees_piastres: 41000,
  });
  for (const n of Object.values(numbers)) {
    assert.equal(n.total_piastres, n.completed_piastres! + n.in_progress_piastres!);
    assert.equal(n.paid_piastres, n.merchants_piastres! + n.commission_piastres! + n.fees_piastres!);
  }
  await db.exec("set role authenticated");
  await assert.rejects(sales("2026-12-27"), /permission denied/);
  await db.close();
});

test("the portal number routes accept only the portal's secret and a real day", async () => {
  const before = process.env.SITE_SYNC_SECRET;
  const secret = "test-only-".repeat(4);
  const ask = (run: typeof action, headers: Record<string, string>, body = "") =>
    run({ request: new Request("https://store.test/api/portal/x", { method: "POST", headers, body }) } as Parameters<typeof action>[0]);
  try {
    assert.equal(loader().status, 405);
    for (const run of [action, todayAction, salesAction]) {
      delete process.env.SITE_SYNC_SECRET;
      assert.equal((await ask(run, { "x-site-sync-secret": secret })).status, 503);
      process.env.SITE_SYNC_SECRET = secret;
      assert.equal((await ask(run, {})).status, 403);
      assert.equal((await ask(run, { "x-site-sync-secret": `${secret}x` })).status, 403);
      for (const body of ["{", '{"day":"2026-13-40"}', '{"day":"2999-01-01"}', '{"day":"2020-01-01"}', '{"day":"2026-12-23","more":1}'])
        assert.equal((await ask(run, { "x-site-sync-secret": secret }, body)).status, 400, body);
    }
  } finally {
    if (before === undefined) delete process.env.SITE_SYNC_SECRET; else process.env.SITE_SYNC_SECRET = before;
  }
});
