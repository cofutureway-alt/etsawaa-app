import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import { adVisitorHash, recordAdRequest } from "../app/features/ads/ad-event.server";
import { canSendOrderText, verifiedTextPhone } from "../app/features/orders/emails.server";

const sql = readFileSync(new URL("../supabase/migrations/20261218000090_ads_otp_hardening.sql", import.meta.url), "utf8");
const fn = (name: string) => sql.slice(sql.indexOf(`FUNCTION public.${name}(`), sql.indexOf("$function$;", sql.indexOf(`FUNCTION public.${name}(`)));
const fnDef = (name: string) => {
  const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  assert.ok(start >= 0, name);
  const end = sql.indexOf("$function$;", start);
  return sql.slice(start, end + "$function$;".length);
};
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

test("migration is LF, wrapped in a transaction", () => {
  assert.ok(!sql.includes("\r"));
  assert.match(sql, /^begin;/);
  assert.match(sql.trimEnd(), /commit;$/);
});
test("ad orders: placements and counts must be in the package; approval and banner reuse are bound to it", () => {
  const place = fn("fn_vendor_place_ad_order");
  assert.match(place, /placement_not_in_package/);
  assert.match(place, /v_n > coalesce/);
  const decide = fn("fn_admin_decide_ad_order");
  assert.match(decide, /package_snapshot->'items'/);
  assert.match(decide, /is_admin\(\) or public\.has_permission\('banners\.manage'\)/);
  assert.match(decide, /vendor_id is null or vendor_id = v_order\.vendor_id/);
});
test("phone codes: cooldown and supersession are per (phone, user) with a per-phone ceiling", () => {
  const f = fn("fn_issue_phone_code");
  assert.match(f, /user_id is not distinct from p_user/);
  assert.match(f, /phone_daily >= 30/);
});
test("ad events: guest views are capped per campaign and cannot expire it", () => {
  const f = fn("fn_record_ad_event");
  assert.match(f, /p_guest boolean DEFAULT true/);
  assert.match(f, /guest_cap/);
  assert.match(f, /sum\(guest_views\)/);
  assert.match(f, /and not p_guest/);
});

test("ad event identity is per IP and UA changes do not mint a new guest visitor", async () => {
  const makeDeps = (uid: string | null) => {
    const recorded: Record<string, unknown>[] = [];
    const rows: Record<string, unknown> = {
      ad_campaigns: { vendor_id: uuid(10), placement: "home_section", status: "active", started_at: "2020-01-01", ends_at: "2099-01-01" },
      profiles: { role: "customer" }, vendors: { owner_id: uuid(1) }, store_members: [],
    };
    const admin = {
      from(table: string) {
        return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: rows[table], error: null }), limit: async () => ({ data: rows[table], error: null }) };
      },
      async rpc(_name: string, args: Record<string, unknown>) { recorded.push(args); return { error: null }; },
    } as unknown as SupabaseClient;
    const client = { auth: { getUser: async () => ({ data: { user: uid ? { id: uid } : null }, error: null }) } } as unknown as SupabaseClient;
    return { recorded, admin, client, salt: "test-salt", ip: () => "192.0.2.10", limit: () => true };
  };
  const request = (userAgent: string) => new Request("https://example.test/api/ad-event", {
    method: "POST", headers: { "user-agent": userAgent, origin: "https://example.test" },
    body: JSON.stringify({ id: uuid(30), kind: "view", placement: "home_section" }),
  });
  const guest = makeDeps(null);
  await recordAdRequest(request("Mozilla/5.0 Chrome/130"), guest);
  await recordAdRequest(request("Mozilla/5.0 Firefox/135"), guest);
  assert.equal(guest.recorded.length, 2);
  assert.equal(guest.recorded[0]!.p_visitor_hash, adVisitorHash("test-salt", "guest:192.0.2.10"));
  assert.equal(guest.recorded[1]!.p_visitor_hash, guest.recorded[0]!.p_visitor_hash);
  assert.equal(guest.recorded[0]!.p_guest, true);
  assert.equal(guest.recorded[1]!.p_guest, true);
  const signedIn = makeDeps(uuid(2));
  await recordAdRequest(request("Mozilla/5.0 Chrome/130"), signedIn);
  assert.equal(signedIn.recorded[0]!.p_visitor_hash, adVisitorHash("test-salt", `user:${uuid(2)}`));
  assert.equal(signedIn.recorded[0]!.p_guest, false);
});

test("SQL: guest views cannot exhaust or expire a capped campaign", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table public.ad_campaigns(id uuid primary key, vendor_id uuid, status text default 'active',
        started_at timestamptz default now() - interval '1 hour', ends_at timestamptz default now() + interval '1 day',
        impressions int default 0, clicks int default 0, placement text, impressions_limit int);
      create table public.ad_event_dedupe(campaign_id uuid references public.ad_campaigns, visitor_hash text, kind text, day date,
        primary key(campaign_id, visitor_hash, kind, day));
      create table public.ad_campaign_daily(campaign_id uuid references public.ad_campaigns, day date, views int default 0,
        clicks int default 0, primary key(campaign_id, day));
      grant select on public.ad_campaigns, public.ad_campaign_daily to service_role;
      insert into public.ad_campaigns(id, vendor_id, placement, impressions_limit) values
        ('${uuid(1)}', '${uuid(9)}', 'home_section', 10), ('${uuid(2)}', '${uuid(9)}', 'home_section', 1),
        ('${uuid(3)}', '${uuid(9)}', 'home_section', 10), ('${uuid(4)}', '${uuid(9)}', 'home_section', 10);
      update public.ad_campaigns set impressions = 9 where id = '${uuid(3)}';
    `);
    await db.exec(sql.slice(sql.indexOf("alter table public.ad_campaign_daily"), sql.indexOf("-- #85")));
    const value = async (expr: string) => (await db.query<{ v: unknown }>(`select ${expr} as v`)).rows[0]!.v;
    const record = (campaign: string, kind: string, hash: string, guest?: boolean) =>
      guest === undefined
        ? db.query("select public.fn_record_ad_event($1, $2, $3, 'home_section')", [campaign, kind, hash.repeat(64)])
        : db.query("select public.fn_record_ad_event($1, $2, $3, 'home_section', $4)", [campaign, kind, hash.repeat(64), guest]);
    await db.exec("set role service_role");
    await record(uuid(1), "view", "a", true);
    await record(uuid(1), "view", "a", true); // dedupe
    await record(uuid(1), "view", "b", true);
    await record(uuid(1), "view", "c", true); // lifetime guest cap is floor(10 * 0.2) = 2
    assert.equal(await value(`(select impressions from ad_campaigns where id='${uuid(1)}')`), 2);
    assert.equal(await value(`(select guest_views from ad_campaign_daily where campaign_id='${uuid(1)}')`), 2);
    await record(uuid(1), "view", "d", false);
    assert.equal(await value(`(select impressions from ad_campaigns where id='${uuid(1)}')`), 3);
    assert.equal(await value(`(select status from ad_campaigns where id='${uuid(1)}')`), "active");
    // limit 1: guest cap is 0 and a guest view never reaches the limit; a signed-in view can expire it
    await record(uuid(2), "view", "a", true);
    assert.equal(await value(`(select impressions from ad_campaigns where id='${uuid(2)}')`), 0);
    assert.equal(await value(`(select status from ad_campaigns where id='${uuid(2)}')`), "active");
    await record(uuid(2), "view", "a", false);
    assert.equal(await value(`(select status from ad_campaigns where id='${uuid(2)}')`), "expired");
    // at limit - 1 a guest view is refused, so guests alone can never make it expire
    await record(uuid(3), "view", "a", true);
    assert.equal(await value(`(select impressions from ad_campaigns where id='${uuid(3)}')`), 9);
    assert.equal(await value(`(select status from ad_campaigns where id='${uuid(3)}')`), "active");
    await record(uuid(3), "view", "b", false);
    assert.equal(await value(`(select status from ad_campaigns where id='${uuid(3)}')`), "expired");
    // an old 4-argument call defaults to guest (safe until every caller passes p_guest)
    await record(uuid(4), "view", "a");
    assert.equal(await value(`(select guest_views from ad_campaign_daily where campaign_id='${uuid(4)}')`), 1);
  } finally {
    await db.close();
  }
});

test("SQL: phone code budgets and supersession are isolated per user with a per-phone ceiling", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create table public.profiles(id uuid primary key, status text);
      create table public.phone_codes(id uuid primary key, phone text not null, purpose text not null, user_id uuid,
        code_hash text not null, attempts int not null default 0, channel text, ip text, expires_at timestamptz not null,
        consumed_at timestamptz, created_at timestamptz not null default now());
      create function public.fn_lock_phone_recovery_factor(p_user uuid, p_phone text) returns timestamptz
        language sql stable as $$ select now() - interval '1 day' $$;
    `);
    await db.exec(fnDef("fn_issue_phone_code"));
    const issue = async (id: string, phone: string, user: string, purpose = "checkout") => {
      const result = await db.query("select public.fn_issue_phone_code($1, $2, $3, $4, $5, '192.0.2.1') as result", [id, phone, purpose, user, "a".repeat(64)]);
      return (result.rows[0] as { result: { ok: boolean; reason?: string } }).result;
    };
    const consumed = async (id: string) => (await db.query<{ consumed: boolean }>("select consumed_at is not null as consumed from public.phone_codes where id = $1", [id])).rows[0]!.consumed;
    const phone = "+201001111111";
    const user1 = uuid(1), user2 = uuid(2);
    // three sends by another user do not consume this user's per-user budget
    for (let i = 10; i < 13; i++) {
      await db.query("insert into public.phone_codes(id, phone, purpose, user_id, code_hash, expires_at, created_at) values ($1, $2, 'checkout', $3, 'b', now() + interval '10 minutes', now() - interval '2 minutes')", [uuid(i), phone, i < 12 ? user2 : uuid(3)]);
    }
    assert.deepEqual(await issue(uuid(20), phone, user1), { ok: true, id: uuid(20) });
    assert.equal(await consumed(uuid(10)), false);
    // 60s cooldown per (phone, user); another user is not cooled down by it
    assert.deepEqual(await issue(uuid(21), phone, user1), { ok: false, reason: "too_soon", resendIn: 60 });
    assert.deepEqual(await issue(uuid(22), phone, user2), { ok: true, id: uuid(22) });
    // supersession is scoped to the issuing user: user1's earlier code is consumed by user1's next
    // send (after its cooldown), while user2's code stays open
    await db.query("update public.phone_codes set created_at = now() - interval '2 minutes' where id = $1", [uuid(20)]);
    assert.deepEqual(await issue(uuid(23), phone, user1), { ok: true, id: uuid(23) });
    assert.equal(await consumed(uuid(20)), true);
    assert.equal(await consumed(uuid(22)), false);
    // per-user 3 per 10 minutes cap
    const p4 = "+201002222222", user4 = uuid(4);
    for (const [n, id] of [30, 31, 32, 33].entries()) {
      if (n > 0) await db.query("update public.phone_codes set created_at = now() - interval '2 minutes' where phone = $1 and user_id = $2", [p4, user4]);
      assert.deepEqual(await issue(uuid(id), p4, user4), n < 3 ? { ok: true, id: uuid(id) } : { ok: false, reason: "too_many" });
    }
    // per-phone ceiling across users: 9 sends per 10 minutes
    const p5 = "+201003333333";
    for (let i = 40; i < 49; i++) {
      await db.query("insert into public.phone_codes(id, phone, purpose, user_id, code_hash, expires_at, created_at) values ($1, $2, 'checkout', $3, 'b', now() + interval '10 minutes', now() - interval '2 minutes')", [uuid(i), p5, uuid(100 + i)]);
    }
    assert.deepEqual(await issue(uuid(50), p5, uuid(5)), { ok: false, reason: "too_many" });
  } finally {
    await db.close();
  }
});

test("SQL: ad order placement rejects extra placements and approval only activates package items", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      grant usage on schema auth to anon, authenticated, service_role;
      create function auth.uid() returns uuid language sql stable as $$ select '${uuid(1)}'::uuid $$;
      create table public.vendors(id uuid primary key, status text, owner_id uuid, store_name_ar text, store_name_en text);
      create table public.ad_packages(id uuid primary key, name_en text, is_active boolean, visibility text, items jsonb,
        price_piastres int, discount_percent int, discount_ends_at timestamptz, duration_days int, impressions_included int);
      create table public.ad_orders(id uuid primary key default gen_random_uuid(), number text, attempt_key uuid, vendor_id uuid, package_id uuid,
        package_snapshot jsonb, assignments jsonb, amount_piastres int, payment_method text, status text, payment_status text,
        notes text, created_by uuid, decided_by uuid, decided_at timestamptz, starts_at timestamptz, ends_at timestamptz, reject_reason text,
        refund_method text, refunded_at timestamptz, paid_at timestamptz, created_at timestamptz default now());
      create table public.ad_placements(code text primary key, kind text, needs_product boolean default false, needs_image boolean default false);
      create table public.products(id uuid primary key, vendor_id uuid, status text, deleted_at timestamptz);
      create view public.v_storefront_products as select p.id, false as has_sale, null::numeric as event_percent from public.products p;
      create table public.categories(id uuid primary key, deleted_at timestamptz);
      create table public.banners(id uuid primary key default gen_random_uuid(), title_ar text, title_en text, image_path text, link_url text,
        position int, is_active boolean, starts_at timestamptz, ends_at timestamptz, placement text, vendor_id uuid, category_id uuid, created_at timestamptz default now());
      create table public.ad_campaigns(id uuid primary key default gen_random_uuid(), package_id uuid, vendor_id uuid, product_id uuid,
        source text, status text, started_at timestamptz, ends_at timestamptz, order_id uuid, placement text, section text, spot text,
        category_id uuid, template text, image_path text, link_url text, position int, impressions_limit int, banner_id uuid, granted_by uuid);
      create table public.wallets(vendor_id uuid primary key, available_piastres int);
      create table public.audit_logs(action text, entity text, entity_id text, before jsonb, after jsonb);
      create sequence public.ad_order_seq;
      create function public.fn_assert_active_actor() returns void language sql as $$ select $$;
      create function public.fn_assert_my_store_operational() returns void language sql as $$ select $$;
      create function public.own_vendor_id() returns uuid language sql stable as $$ select '${uuid(10)}'::uuid $$;
      create function public.is_admin() returns boolean language sql stable as $$ select false $$;
      create function public.has_permission(p text) returns boolean language sql stable as $$ select p = any(string_to_array(coalesce(current_setting('test.perms', true), ''), ',')) $$;
      create function public.fn_ad_package_price(p public.ad_packages) returns int language sql as $$ select p.price_piastres $$;
      create function public.fn_audit(text, text, text, jsonb, jsonb) returns void language sql as $$ select $$;
      create function public.fn_notify(uuid, text, jsonb) returns void language sql as $$ select $$;
      create function public.fn_ads_notify_admins(ad_orders) returns void language sql as $$ select $$;
      create function public.fn_post_transaction(uuid, text, int, text, text, uuid, text, jsonb) returns void language sql as $$ select $$;
      insert into public.vendors values ('${uuid(10)}', 'active', '${uuid(2)}', 'متجر', 'Store');
      insert into public.ad_placements values ('home_section', 'home_section', false, false), ('store_spotlight', 'banner', false, true),
        ('category_banner', 'banner', false, true), ('product_page', 'product_page', true, false);
      insert into public.ad_packages values ('${uuid(20)}', 'pack', true, 'vendors',
        '[{"placement":"home_section","count":1}]'::jsonb, 50000, 0, null, 7, null);
    `);
    await db.exec(fnDef("fn_vendor_place_ad_order"));
    await db.exec(fnDef("fn_admin_decide_ad_order"));
    const payload = (assignments: unknown[]) => JSON.stringify({
      attempt_key: uuid(99), package_id: uuid(20), method: "card",
      assignments,
    });
    // order numbers start with the two-digit year of the database clock
    const year = (await db.query<{ yy: string }>("select to_char(now(), 'YY') as yy")).rows[0]!.yy;
    const place = async (assignments: unknown[]) => (await db.query<{ result: { ok: boolean; reason?: string } }>("select public.fn_vendor_place_ad_order($1::jsonb) as result", [payload(assignments)])).rows[0]!.result;
    assert.deepEqual(await place([{ placement: "home_section" }, { placement: "store_spotlight", image_path: "u/x/a.png" }]),
      { ok: false, reason: "placement_not_in_package" });
    assert.deepEqual(await place([{ placement: "home_section" }, { placement: "home_section" }]),
      { ok: false, reason: "slots_incomplete", placement: "home_section" });
    assert.deepEqual(await place([{ placement: "home_section", section: "best" }]), { ok: true, number: `AD-${year}000001`, status: "pending_payment", amount_piastres: 50000, method: "card" });
    // a legacy/malicious order with an extra assignment activates only the package item
    await db.query(`insert into public.ad_orders(id, number, vendor_id, package_id, package_snapshot, assignments, amount_piastres, payment_method, status, payment_status)
      values ($1, 'AD-26-000002', $2, $3, $4::jsonb, $5::jsonb, 50000, 'card', 'in_review', 'paid')`, [
      uuid(40), uuid(10), uuid(20),
      JSON.stringify({ name_ar: "باقة", name_en: "pack", duration_days: 7, impressions_included: 100, items: [{ placement: "home_section", count: 1 }] }),
      JSON.stringify([{ placement: "home_section" }, { placement: "store_spotlight", image_path: "u/x/a.png" }]),
    ]);
    await db.exec("set role authenticated");
    await db.exec("set test.perms = 'ads.manage'");
    const approved = await db.query<{ result: { ok: boolean; reason?: string } }>("select public.fn_admin_decide_ad_order($1, 'approve') as result", [uuid(40)]);
    assert.deepEqual(approved.rows[0]!.result, { ok: true });
    await db.exec("reset role");
    const camps = await db.query<{ placement: string }>("select placement from public.ad_campaigns order by placement");
    assert.deepEqual(camps.rows, [{ placement: "home_section" }]);
    // reusing an existing banner without banners.manage is refused; with banners.manage a site banner or own vendor banner works
    await db.query("insert into public.banners(id, title_ar, title_en, image_path, vendor_id) values ($1, 'site', 'site', 'banners/a.png', null), ($2, 'other', 'other', 'banners/b.png', $3)", [uuid(60), uuid(61), uuid(11)]);
    const bannerOrder = (id: string) => db.query(`insert into public.ad_orders(id, number, vendor_id, package_id, package_snapshot, assignments, amount_piastres, payment_method, status, payment_status)
      values ($1, $2, $3, $4, $5::jsonb, $6::jsonb, 50000, 'card', 'in_review', 'paid')`, [
      id, `AD-${id.slice(-4)}`, uuid(10), uuid(20),
      JSON.stringify({ name_ar: "باقة", name_en: "pack", duration_days: 7, items: [{ placement: "category_banner", count: 1 }] }),
      JSON.stringify([{ placement: "category_banner", category_id: uuid(70) }]),
    ]);
    await db.query("insert into public.categories values ($1, null)", [uuid(70)]);
    await bannerOrder(uuid(41));
    await db.exec("set role authenticated");
    const deny = await db.query<{ result: { ok: boolean; reason?: string } }>("select public.fn_admin_decide_ad_order($1, 'approve', null, 'wallet', $2::jsonb) as result", [uuid(41), JSON.stringify([{ banner_id: uuid(60), placement: "category", category_id: uuid(70) }])]);
    assert.deepEqual(deny.rows[0]!.result, { ok: false, reason: "forbidden" });
    await db.exec("set test.perms = 'ads.manage,banners.manage'");
    const other = await db.query<{ result: { ok: boolean; reason?: string } }>("select public.fn_admin_decide_ad_order($1, 'approve', null, 'wallet', $2::jsonb) as result", [uuid(41), JSON.stringify([{ banner_id: uuid(61), placement: "category", category_id: uuid(70) }])]);
    assert.deepEqual(other.rows[0]!.result, { ok: false, reason: "banner_not_found" });
    const site = await db.query<{ result: { ok: boolean; reason?: string } }>("select public.fn_admin_decide_ad_order($1, 'approve', null, 'wallet', $2::jsonb) as result", [uuid(41), JSON.stringify([{ banner_id: uuid(60), placement: "category", category_id: uuid(70) }])]);
    assert.deepEqual(site.rows[0]!.result, { ok: true });
  } finally {
    await db.close();
  }
});

test("order texts: only a verified phone, with a canonical per-user/recipient/event quota", async () => {
  const verifiedAdmin = (data: { phone: string } | null, error: Error | null = null) => ({
    from(table: string) {
      assert.equal(table, "user_verified_phones");
      return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: error ? null : data, error }) };
    },
  }) as unknown as SupabaseClient;
  assert.equal(await verifiedTextPhone(verifiedAdmin({ phone: "+201001111111" }), { phone: "+201001111111", user_id: uuid(1) }), "+201001111111");
  assert.equal(await verifiedTextPhone(verifiedAdmin(null), { phone: "+201001111111", user_id: uuid(1) }), null);
  assert.equal(await verifiedTextPhone(verifiedAdmin({ phone: "+201001111111" }, new Error("db down")), { phone: "+201001111111", user_id: uuid(1) }), null);
  assert.equal(await verifiedTextPhone(verifiedAdmin({ phone: "+201001111111" }), { phone: "+201001111111", user_id: null }), null);

  type Row = { user_id: string | null; to_address: string; event_key: string; reference: string | null };
  const deliveriesAdmin = (rows: Row[], error: Error | null = null) => ({
    from(table: string) {
      assert.equal(table, "message_deliveries");
      const query = {
        select() { return query; }, in() { return query; }, gte() { return query; },
        eq(column: string, value: string) {
          return Promise.resolve({ data: error ? null : rows.filter((r) => column === "user_id" ? r.user_id === value : r.to_address === value), error });
        },
      };
      return query;
    },
  }) as unknown as SupabaseClient;
  const ctx = { phone: "+201001111111", user_id: uuid(1), number: "ETS-26-001" };
  const row = (n: number, patch: Partial<Row> = {}): Row => ({ user_id: uuid(1), to_address: "+201001111111", event_key: "order_confirmation", reference: `ETS-26-${n}`, ...patch });
  assert.equal(await canSendOrderText(deliveriesAdmin([]), ctx, "order_confirmation"), true);
  assert.equal(await canSendOrderText(deliveriesAdmin([row(1, { reference: "ETS-26-001" })]), ctx, "order_confirmation"), false);
  assert.equal(await canSendOrderText(deliveriesAdmin(Array.from({ length: 5 }, (_, i) => row(i + 1))), ctx, "order_confirmation"), false);
  const otherPhones = Array.from({ length: 10 }, (_, i) => ({ user_id: uuid(1), to_address: "+201009999999", event_key: "order_confirmation", reference: `X-${i}` }));
  assert.equal(await canSendOrderText(deliveriesAdmin(otherPhones), ctx, "order_confirmation"), false);
  assert.equal(await canSendOrderText(deliveriesAdmin([], new Error("db down")), ctx, "order_confirmation"), false);
  assert.equal(await canSendOrderText(deliveriesAdmin([]), { ...ctx, user_id: null }, "order_confirmation"), false);
});
