import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { supabaseFetch } from "../app/lib/supabase/fetch.server";
import { createRobotChallenge } from "../app/lib/robot-check.server.ts";
import { solveRobotChallenge } from "../app/lib/robot-check.ts";
import { action as recoverPassword, loader as recoveryPage } from "../app/routes/auth/forgot";
import { forgetRasvioSecrets } from "../app/lib/messaging/rasvio.server";
import { refreshKashierPayment } from "../app/features/checkout/payment-refresh";
import { kashierOrderOwner, readKashierSession } from "../app/features/checkout/kashier.server";

async function migration(name: string) {
  return readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
}

test("admin access migrations retain trusted reporting and audit paths and scope settings writes", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create view v_admin_daily_sales as select 1 as total;
      create view v_admin_kpis as select 1 as total;
      create view v_admin_top_vendors as select 1 as total;
      grant select on v_admin_daily_sales, v_admin_kpis, v_admin_top_vendors to anon, authenticated, service_role;
      create table audit_logs (action text);
      create function fn_audit(text, text, text, jsonb, jsonb) returns void
        language sql security definer as $$ insert into public.audit_logs values ($1) $$;
      grant execute on function fn_audit(text, text, text, jsonb, jsonb) to authenticated;
      create function fixture_order_completed() returns void language sql security definer
        as $$ select public.fn_audit('order.completed','orders',null,null,null) $$;
      create table settings (key text primary key, value jsonb);
      alter table settings enable row level security;
      grant select, insert, update, delete on settings to authenticated;
      create policy settings_read on settings for select to authenticated using (true);
      create policy settings_write_permissioned on settings for insert to authenticated with check (true);
      create policy settings_update_permissioned on settings for update to authenticated using (true);
      create policy settings_delete_permissioned on settings for delete to authenticated using (true);
      create function is_admin() returns boolean language sql stable
        as $$ select current_setting('fixture.permission', true) is not distinct from 'admin' $$;
      create function has_permission(permission text) returns boolean language sql stable
        as $$ select current_setting('fixture.permission', true) is not distinct from permission $$;
    `);
    await db.exec(await migration("20261205000001_security_admin_access"));
    await db.exec(await migration("20261205000002_scope_settings_writes"));
    await db.exec(await migration("20261205000003_restrict_audit_rpc"));

    const grants = await db.query<{ allowed: boolean }>(`
      select has_table_privilege(role_name, view_name, 'SELECT') as allowed
      from unnest(array['anon','authenticated']) as roles(role_name)
      cross join unnest(array['public.v_admin_daily_sales','public.v_admin_kpis','public.v_admin_top_vendors']) as views(view_name)
      union all select has_function_privilege('anon', 'public.fn_audit(text,text,text,jsonb,jsonb)', 'EXECUTE')
      union all select has_function_privilege('authenticated', 'public.fn_audit(text,text,text,jsonb,jsonb)', 'EXECUTE')
    `);
    assert.deepEqual(grants.rows.map(row => row.allowed), Array(8).fill(false));

    await db.exec("set role service_role; insert into audit_logs values ('packaging.document_printed')");
    const report = await db.query("select total from v_admin_daily_sales");
    assert.deepEqual(report.rows, [{ total: 1 }]);
    await db.exec("reset role; set role authenticated; select fixture_order_completed()");
    await db.exec("set fixture.permission = 'settings.documents'; insert into settings values ('documents', '{}'::jsonb)");
    const scoped = await db.query("select fn_can_write_setting('documents') as documents, fn_can_write_setting('payments') as payments, fn_can_write_setting('messaging') as messaging");
    assert.deepEqual(scoped.rows, [{ documents: true, payments: false, messaging: false }]);
    await db.exec("set fixture.permission = 'admin'");
    const admin = await db.query("select fn_can_write_setting('payments') as payments");
    assert.deepEqual(admin.rows, [{ payments: true }]);
    await db.exec("reset role");
    const audit = await db.query("select action from audit_logs order by action");
    assert.deepEqual(audit.rows, [{ action: "order.completed" }, { action: "packaging.document_printed" }]);
  } finally {
    await db.close();
  }
});

test("each completed Auth user lookup gets a fresh GoTrue response", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => Promise.resolve(Response.json({ id: "fixture-user" })));
  const endpoint = "http://127.0.0.1:9/auth/v1/user";
  const options = { headers: { Authorization: "Bearer fixture-session" } };
  await (await supabaseFetch(endpoint, options)).json();
  await (await supabaseFetch(endpoint, options)).json();
  assert.equal(fetch.mock.callCount(), 2);
});

test("document logging records scoped prints and shares one result for unavailable orders", async () => {
  const db = new PGlite();
  const order = "10000000-0000-0000-0000-000000000001";
  const unavailable = "10000000-0000-0000-0000-000000000002";
  const missing = "10000000-0000-0000-0000-000000000003";
  const vendor = "20000000-0000-0000-0000-000000000001";
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select '30000000-0000-0000-0000-000000000001'::uuid $$;
      create function fn_assert_active_actor() returns void language plpgsql as $$ begin end $$;
      create function own_vendor_id() returns uuid language sql stable as $$ select '${vendor}'::uuid $$;
      create function has_permission(permission text) returns boolean language sql stable
        as $$ select current_setting('fixture.permission', true) is not distinct from permission $$;
      create table orders (id uuid primary key);
      create table order_vendor_groups (order_id uuid references orders, vendor_id uuid);
      create table order_documents (order_id uuid references orders, vendor_id uuid, doc_type text, copies integer, printed_by uuid);
      insert into orders values ('${order}'), ('${unavailable}');
      insert into order_vendor_groups values ('${order}', '${vendor}');
    `);
    await db.exec(await migration("20261205000004_scope_order_document_logging"));
    await db.exec("set role authenticated");
    const print = async (id: string, type: string, vendorId: string | null) => {
      const result = await db.query("select fn_log_document($1, $2, $3, 2) as result", [id, type, vendorId]);
      return result.rows[0];
    };
    assert.deepEqual(await print(order, "label_vendor", vendor), { result: { ok: true } });
    const notFound = { result: { ok: false, reason: "not_found" } };
    assert.deepEqual(await print(unavailable, "label_vendor", vendor), notFound);
    assert.deepEqual(await print(missing, "label_vendor", vendor), notFound);
    await db.exec("set fixture.permission = 'orders.view'");
    assert.deepEqual(await print(unavailable, "invoice_admin", null), { result: { ok: true } });
    await db.exec("reset role");
    const records = await db.query("select doc_type, copies from order_documents order by doc_type");
    assert.deepEqual(records.rows, [{ doc_type: "invoice_admin", copies: 2 }, { doc_type: "label_vendor", copies: 2 }]);
  } finally {
    await db.close();
  }
});

test("an invite link preview preserves the one-time proof for the password form", (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => Promise.resolve(Response.json({})));
  const token = "fixture-invite-token-123";
  const url = new URL(`http://127.0.0.1/en/auth/forgot?type=invite&token_hash=${token}`);
  const response = recoveryPage({
    request: new Request(url),
    url,
    pattern: "/:lang/auth/forgot",
    params: { lang: "en" },
    context: {},
  });
  assert.deepEqual(response.data.link, { token_hash: token, type: "invite" });
  const headers = new Headers(response.init?.headers);
  assert.equal(headers.get("Cache-Control"), "private, no-store");
  assert.equal(headers.get("Referrer-Policy"), "no-referrer");
  assert.equal(fetch.mock.callCount(), 0);
});

test("phone recovery binds issued codes to the verified profile factor and clears them on a phone change", async () => {
  const db = new PGlite();
  const user = "10000000-0000-0000-0000-000000000001";
  const pending = "10000000-0000-0000-0000-000000000002";
  const phone = "+201001111111";
  const nextPhone = "+201001111112";
  const pendingPhone = "+201001111113";
  const code = "123456";
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create table profiles (id uuid primary key, phone text, status text, phone_verified_at timestamptz);
      create table user_verified_phones (user_id uuid references profiles, phone text, verified_at timestamptz, primary key (user_id, phone));
      create table phone_codes (id uuid primary key, phone text, purpose text, user_id uuid references profiles, code_hash text,
        attempts int not null default 0, expires_at timestamptz, ip text, consumed_at timestamptz, created_at timestamptz not null default now());
      insert into profiles values ('${user}', '${phone}', 'active', now() - interval '1 day'), ('${pending}', '${pendingPhone}', 'active', null);
      insert into user_verified_phones values ('${user}', '${phone}', now() - interval '1 day');
    `);
    await db.exec(await migration("20261205000005_bind_phone_recovery_factor"));
    const issue = async (id: string, number: string, purpose: string, account: string) => {
      const hash = createHash("sha256").update(`${id}:${code}`).digest("hex");
      const result = await db.query("select fn_issue_phone_code($1, $2, $3, $4, $5, null) as result", [id, number, purpose, account, hash]);
      return result.rows[0];
    };
    const check = async (number: string, purpose: string, account: string) => {
      const result = await db.query("select fn_check_phone_code($1, $2, $3, $4) as result", [number, purpose, code, account]);
      return result.rows[0];
    };
    const one = "20000000-0000-0000-0000-000000000001";
    const two = "20000000-0000-0000-0000-000000000002";
    const three = "20000000-0000-0000-0000-000000000003";
    await db.exec("set role service_role");
    assert.deepEqual(await issue(one, phone, "reset", user), { result: { ok: true, id: one } });
    assert.deepEqual(await check(phone, "reset", user), { result: { ok: true, userId: user } });
    assert.deepEqual(await issue(three, pendingPhone, "reset", pending), { result: { ok: false, reason: "send_failed" } });
    assert.deepEqual(await issue(three, pendingPhone, "verify", pending), { result: { ok: true, id: three } });
    assert.deepEqual(await check(pendingPhone, "verify", pending), { result: { ok: true, userId: pending } });
    await db.exec("reset role; update phone_codes set created_at = now() - interval '2 minutes'");
    assert.deepEqual(await issue(two, phone, "reset", user), { result: { ok: true, id: two } });
    await db.query("update profiles set phone = $1, phone_verified_at = null where id = $2", [nextPhone, user]);
    const invalidated = await db.query("select consumed_at is not null as consumed from phone_codes where id = $1", [two]);
    assert.deepEqual(invalidated.rows, [{ consumed: true }]);
  } finally {
    await db.close();
  }
});

test("phone recovery email fallback uses the same reply and applies its limit before account lookup", async (t) => {
  const env = {
    SUPABASE_URL: "http://127.0.0.1:9", SUPABASE_ANON_KEY: "fixture-anon", SUPABASE_SERVICE_ROLE_KEY: "fixture-service",
    SUPABASE_INTERNAL_URL: "", RASVIO_API_KEY: "", RASVIO_WEBHOOK_SECRET: "",
  };
  for (const [key, value] of Object.entries(env)) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  }
  forgetRasvioSecrets();
  t.after(forgetRasvioSecrets);
  let found = true;
  let lookups = 0;
  let emails = 0;
  t.mock.method(globalThis, "fetch", (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, env.SUPABASE_URL);
    if (url.pathname.endsWith("/fn_resolve_email_from_phone")) {
      lookups++;
      return Promise.resolve(Response.json(found ? "fixture@example.invalid" : null));
    }
    if (url.pathname === "/auth/v1/recover") emails++;
    return Promise.resolve(Response.json(null));
  });
  const url = new URL("http://127.0.0.1/en/auth/forgot");
  const request = async () => recoverPassword({
    request: new Request(url, { method: "POST", headers: { Origin: url.origin }, body: new URLSearchParams({ identifier: "+201002222222", robot: (await solveRobotChallenge(createRobotChallenge())) ?? "" }) }),
    url, pattern: "/:lang/auth/forgot", params: { lang: "en" }, context: {},
  });
  const issued = await request();
  found = false;
  assert.deepEqual(await request(), issued);
  assert.deepEqual(await request(), issued);
  // L24: per-account/per-alias send caps are soft — the reply stays the same and no extra mail goes out.
  assert.deepEqual(await request(), issued);
  assert.equal(lookups, 3);
  assert.equal(emails, 1);
});

test("checkout refresh is a POST and each payment kind has its own owner field", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", () => Promise.resolve(Response.json({ changed: true, status: "processing", payment_status: "paid" })));
  const result = await refreshKashierPayment("order", "ETS-26-001");
  assert.equal(result?.payment_status, "paid");
  const [url, init] = fetch.mock.calls[0]!.arguments as [string, RequestInit];
  assert.equal(url, "/api/order-status");
  assert.equal(init.method, "POST");
  assert.equal(String(init.body), "kind=order&number=ETS-26-001");
  assert.deepEqual(kashierOrderOwner("order"), { table: "orders", column: "user_id" });
  assert.deepEqual(kashierOrderOwner("packaging"), { table: "packaging_orders", column: "vendor_id" });
  assert.deepEqual(kashierOrderOwner("ad"), { table: "ad_orders", column: "vendor_id" });
  assert.deepEqual(kashierOrderOwner("service"), { table: "service_orders", column: "vendor_id" });
});

test("a Kashier session stays pending during an authorization and succeeds on capture", async (t) => {
  const keys = { KASHIER_MERCHANT_ID: "MID-fixture", KASHIER_TEST_API_KEY: "test-fixture", KASHIER_TEST_SECRET_KEY: "secret-fixture" };
  for (const [key, value] of Object.entries(keys)) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  }
  const session = "0123456789abcdef01234567";
  let status = "AUTHORIZED";
  t.mock.method(globalThis, "fetch", () => Promise.resolve(Response.json({ data: {
    sessionId: session, merchantId: keys.KASHIER_MERCHANT_ID, merchantOrderId: "ETS-26-001_fixture",
    status, amount: "15.08", currency: "EGP", transactionId: "fixture-payment",
  } })));
  assert.equal((await readKashierSession("test", session))?.status, "pending");
  status = "CAPTURED";
  const captured = await readKashierSession("test", session);
  assert.equal(captured?.status, "succeeded");
  assert.equal(captured.amountPiastres, 1508);
});
