import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { action, loader } from "../app/routes/api/portal/team-stats";
import { action as todayAction } from "../app/routes/api/portal/today-activity";

const sql = readFileSync(new URL("../supabase/migrations/20261223000040_portal_team_stats.sql", import.meta.url), "utf8");
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

test("monthly product numbers: Cairo months, deleted products left out, stores without staff still counted", async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create table public.vendors(id uuid primary key, store_name_ar text, store_name_en text);
    create table public.products(id uuid primary key default gen_random_uuid(), vendor_id uuid, status text, created_at timestamptz, deleted_at timestamptz);
    create table public.vendor_staff_attribution(vendor_id uuid primary key, portal_employee_id uuid);
  `);
  await db.exec(sql);
  const stats = async (day: string) =>
    (await db.query<{ r: Record<string, unknown> }>("select public.fn_portal_team_stats($1::date) as r", [day])).rows[0]!.r;
  assert.deepEqual(await stats("2026-12-23"), {
    as_of: "2026-12-23", totals: { products: 0 }, months: [{ month: "2026-12", products: 0 }],
    previous_same_days: { products: 0 }, stores: [], stores_count: 0, staff: [],
  });
  await db.exec(`
    insert into public.vendors values ('${uuid(1)}', 'أ', 'A'), ('${uuid(2)}', 'ب', 'B'), ('${uuid(3)}', 'ج', 'C'), ('${uuid(4)}', 'د', 'Empty');
    insert into public.vendor_staff_attribution values ('${uuid(1)}', '${uuid(90)}'), ('${uuid(2)}', '${uuid(90)}'), ('${uuid(3)}', null);
    insert into public.products(vendor_id, status, created_at, deleted_at) values
      ('${uuid(1)}', 'approved', '2026-12-01 00:00 Africa/Cairo', null),
      ('${uuid(1)}', 'draft',    '2026-12-23 23:59 Africa/Cairo', null),
      ('${uuid(1)}', 'approved', '2026-12-24 00:00 Africa/Cairo', null),
      ('${uuid(1)}', 'approved', '2026-12-05 12:00 Africa/Cairo', now()),
      ('${uuid(2)}', 'pending',  '2026-11-30 23:59 Africa/Cairo', null),
      ('${uuid(2)}', 'rejected', '2026-11-23 23:59 Africa/Cairo', null),
      ('${uuid(3)}', 'approved', '2026-11-01 00:00 Africa/Cairo', null),
      ('${uuid(3)}', 'approved', '2026-09-10 12:00 Africa/Cairo', null),
      ('${uuid(3)}', 'approved', '2026-12-10 12:00 Africa/Cairo', null);
  `);
  assert.deepEqual(await stats("2026-12-23"), {
    as_of: "2026-12-23",
    totals: { products: 7 },
    months: [{ month: "2026-09", products: 1 }, { month: "2026-10", products: 0 }, { month: "2026-11", products: 3 }, { month: "2026-12", products: 3 }],
    previous_same_days: { products: 2 },
    stores: [
      { store_id: uuid(3), name_ar: "ج", name_en: "C", products: 3 },
      { store_id: uuid(1), name_ar: "أ", name_en: "A", products: 2 },
      { store_id: uuid(2), name_ar: "ب", name_en: "B", products: 2 },
    ],
    stores_count: 3,
    staff: [{ staff_key: uuid(90), products: 2, previous: 1 }],
  });
  assert.equal((await stats("2028-01-31")).months instanceof Array && ((await stats("2028-01-31")).months as unknown[]).length, 12);
  await db.exec("set role authenticated");
  await assert.rejects(stats("2026-12-23"), /permission denied/);
  await db.exec("reset role; set role service_role");
  assert.equal(((await stats("2026-12-23")).totals as { products: number }).products, 7);
  await db.close();
});

test("the portal number routes accept only the portal's secret and a real day", async () => {
  const before = process.env.SITE_SYNC_SECRET;
  const secret = "test-only-".repeat(4);
  const ask = (run: typeof action, headers: Record<string, string>, body = "") =>
    run({ request: new Request("https://store.test/api/portal/x", { method: "POST", headers, body }) } as Parameters<typeof action>[0]);
  try {
    assert.equal(loader().status, 405);
    for (const run of [action, todayAction]) {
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
