import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import ts from "typescript";
import type { SupabaseClient } from "@supabase/supabase-js";
import { recordAdRequest, adVisitorHash, sameSiteAdRequest } from "../app/features/ads/ad-event.server";
import { observeAdVisibility } from "../app/features/ads/visibility";
import { campaignDays, clickRate } from "../app/features/ads/daily-stats";
import { checkSignupPhone } from "../app/features/auth/signup-phone.server";
import { databaseErrorCode, safeErrorMessage, logServerError } from "../app/lib/error-log.server";
import { errorText } from "../app/lib/errors";
import { getI18n, registerLocale } from "../app/lib/i18n/config";
import { ar } from "../app/lib/i18n/ar";
import { en } from "../app/lib/i18n/en";

const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
registerLocale("ar", ar); registerLocale("en", en);

test("audit migration: installed bodies, cron documents, ACLs, views, dedupe, daily RLS, CPM, COD and retention", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      set time zone 'Africa/Cairo';
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
      grant usage on schema auth to anon, authenticated, service_role;
      create table profiles(id uuid primary key, role text);
      create function is_admin() returns boolean language sql stable as $$ select exists(select 1 from profiles where id=auth.uid() and role='admin') $$;
      create function has_permission(p text) returns boolean language sql stable as $$ select is_admin() or coalesce(current_setting('test.permission',true),'')=p $$;
      create function own_vendor_id() returns uuid language sql stable as $$ select nullif(current_setting('test.vendor',true),'')::uuid $$;
      create table vendors(id uuid primary key, owner_id uuid, store_name_ar text, status text, verification_status text, grace_until timestamptz);
      create table vendor_documents(vendor_id uuid, type text, status text);
      create table products(id uuid primary key, vendor_id uuid);
      create table variants(product_id uuid, is_active boolean, deleted_at timestamptz);
      create table audit_logs(action text, entity_id uuid);
      create table notifications(user_id uuid, kind text);
      create function fn_notify(p_user uuid,p_kind text,p_payload jsonb) returns void language sql as $$ insert into notifications values(p_user,p_kind) $$;
      create function fn_expire_grace() returns integer language plpgsql security definer set search_path to 'public' as $function$
      declare v_vendor record; v_count integer := 0; v_admins uuid[];
      begin
        if not public.is_admin() then raise exception 'forbidden_admin_only' using errcode = '42501'; end if;
        select coalesce(array_agg(id), '{}'::uuid[]) into v_admins from public.profiles where role='admin';
        for v_vendor in select * from public.vendors where status='active' and verification_status = 'unverified'
          and grace_until is not null and grace_until < now() loop
          update public.vendors set verification_status='grace_expired' where id=v_vendor.id;
          update public.variants set is_active=false where product_id in (select id from public.products where vendor_id=v_vendor.id) and deleted_at is null;
          perform public.fn_notify(v_vendor.owner_id,'verification.grace_expired','{}');
          for i in 1..coalesce(cardinality(v_admins),0) loop perform public.fn_notify(v_admins[i],'vendor.grace_expired','{}'); end loop;
          insert into audit_logs values('vendor.grace_expired',v_vendor.id);
          v_count:=v_count+1;
        end loop;
        return v_count;
      end $function$;
      create table ad_orders(id uuid);
      create table ad_campaigns(id uuid primary key, vendor_id uuid, placement text, status text default 'active',
        started_at timestamptz default now()-interval '1 day', ends_at timestamptz default now()+interval '1 day',
        impressions int default 0, clicks int default 0, impressions_limit int, banner_id uuid);
      create view v_active_ads as select ac.id, ac.placement from public.ad_campaigns ac where ac.status='active';
      create function fn_ad_event(uuid,text) returns void language sql as $$ select $$;
      create function fn_notify_vendor_new_order(uuid) returns void language sql as $$ select $$;
      create function fn_ads_notify_admins(ad_orders) returns void language sql as $$ select $$;
      create function fn_cart_resolve(uuid) returns void language sql as $$ select $$;
      create function fn_media_usage(text) returns void language sql as $$ select $$;
      create function fn_resolve_role(text) returns void language sql as $$ select $$;
      create function fn_packaging_order_cap_reached(uuid) returns void language sql as $$ select $$;
      create function fn_signup_phone_taken(text) returns boolean language sql as $$ select false $$;
      create function fn_vendor_team_owned(p_owner uuid) returns boolean language sql stable security definer as $$
        select exists(select 1 from profiles where id=p_owner and role in ('admin','staff')) $$;
      create view v_storefront_stores as select v.id, not fn_vendor_team_owned(v.owner_id) as in_store_lists from vendors v;
      create view v_storefront_products as select v.id from vendors v where not fn_vendor_team_owned(v.owner_id);
      grant select on v_storefront_stores,v_storefront_products to anon, authenticated;
      grant select on profiles, ad_campaigns to authenticated;
      create table orders(id uuid primary key, payment_method text, payment_status text, updated_at timestamptz);
      create table order_vendor_groups(id uuid primary key, order_id uuid, status text);
      create function fn_set_cod_collected(p_order_id uuid) returns jsonb language plpgsql security definer as $$
      declare v_order orders%rowtype;
      begin
        if not public.has_permission('orders.edit') then return jsonb_build_object('ok',false,'reason','forbidden'); end if;
        select * into v_order from orders where id=p_order_id;
        if not found then return jsonb_build_object('ok',false,'reason','not_found'); end if;
        if v_order.payment_method <> 'cod' then return jsonb_build_object('ok',false,'reason','not_cod'); end if;
        if v_order.payment_status='cod_collected' then return jsonb_build_object('ok',false,'reason','already_collected'); end if;
        update public.orders set payment_status = 'cod_collected', updated_at=now() where id=p_order_id;
        insert into audit_logs values('cod.history.installed',p_order_id);
        return jsonb_build_object('ok',true);
      end $$;
      insert into profiles values('${uuid(1)}','admin'),('${uuid(2)}','vendor'),('${uuid(3)}','customer');
      insert into vendors values
        ('${uuid(10)}','${uuid(2)}','overdue','active','unverified',now()-interval '1 day'),
        ('${uuid(11)}','${uuid(2)}','complete','active','unverified',now()-interval '1 day'),
        ('${uuid(12)}','${uuid(2)}','label_only','active','verified',now()-interval '1 day'),
        ('${uuid(13)}','${uuid(1)}','team','active','unverified',now()+interval '1 day');
      insert into vendor_documents values('${uuid(10)}','national_id','verified'),('${uuid(10)}','commercial_register','rejected'),('${uuid(11)}','national_id','verified'),('${uuid(11)}','commercial_register','pending'),('${uuid(11)}','tax_card','pending');
      insert into products values('${uuid(20)}','${uuid(10)}'); insert into variants values('${uuid(20)}',true,null);
      insert into ad_campaigns(id,vendor_id,placement,impressions_limit) values('${uuid(30)}','${uuid(10)}','home_section',2),('${uuid(31)}','${uuid(11)}','popup',null);
      insert into orders values('${uuid(40)}','cod','cod_pending',now());
      insert into order_vendor_groups values('${uuid(41)}','${uuid(40)}','preparing'),('${uuid(42)}','${uuid(40)}','handed_to_carrier');
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/20261129120000_audit_fixes.sql", import.meta.url), "utf8"));
    const value = async (expr: string) => (await db.query<{ v: unknown }>(`select ${expr} as v`)).rows[0]!.v;
    await db.exec(`set test.uid='${uuid(2)}'`);
    await assert.rejects(() => value("fn_expire_grace()"), /forbidden_admin_only/);
    await db.exec("set test.uid=''");
    assert.equal(await value("fn_expire_grace()"), 1);
    assert.equal(await value(`(select verification_status from vendors where id='${uuid(11)}')`), "unverified");
    assert.equal(await value(`(select verification_status from vendors where id='${uuid(12)}')`), "verified");
    assert.equal(await value(`(select verification_status from vendors where id='${uuid(10)}')`), "grace_expired");
    assert.equal(await value("(select is_active from variants limit 1)"), false);
    assert.equal(Number(await value("(select count(*) from notifications)")), 2);
    assert.equal(Number(await value("(select count(*) from audit_logs)")), 1);
    assert.equal(await value("fn_expire_grace()"), 0);
    for (const role of ["anon", "authenticated"]) {
      await db.exec(`set role ${role}`);
      for (const expr of ["fn_expire_grace()", `fn_ad_event('${uuid(30)}','view')`, `fn_record_ad_event('${uuid(30)}','view','${"a".repeat(64)}','home_section')`,
        `fn_notify_vendor_new_order('${uuid(1)}')`, "fn_ads_notify_admins(null::ad_orders)", `fn_cart_resolve('${uuid(1)}')`, "fn_media_usage('x')", "fn_resolve_role('staff')",
        `fn_packaging_order_cap_reached('${uuid(1)}')`, `fn_vendor_team_owned('${uuid(1)}')`, "fn_signup_phone_taken('x')"]) {
        await assert.rejects(() => value(expr), /permission denied/);
      }
      assert.equal(Number(await value("(select count(*) from v_storefront_products)")), 3);
      assert.equal(await value(`(select in_store_lists from v_storefront_stores where id='${uuid(13)}')`), false);
      await db.exec("reset role");
    }
    const record = (kind: string, hash = "a", campaign = 30, placement = "home_section") => value(`fn_record_ad_event('${uuid(campaign)}','${kind}','${hash.repeat(64)}','${placement}')`);
    await db.exec("set role service_role");
    await record("view"); await record("view"); await record("click"); await record("click");
    await record("view", "b", 30, "popup"); // placement mismatch is ignored
    await db.exec("reset role");
    assert.equal(await value(`(select impressions from ad_campaigns where id='${uuid(30)}')`), 1);
    assert.deepEqual((await db.query("select views,clicks from ad_campaign_daily")).rows, [{ views: 1, clicks: 1 }]);
    await record("view", "b");
    assert.equal(await value(`(select status from ad_campaigns where id='${uuid(30)}')`), "expired");
    await record("view", "c");
    assert.equal(await value(`(select impressions from ad_campaigns where id='${uuid(30)}')`), 2);
    await db.exec(`update ad_campaigns set ends_at=now()-interval '1 second' where id='${uuid(31)}'`);
    await record("click", "a", 31, "popup");
    assert.equal(await value(`(select clicks from ad_campaigns where id='${uuid(31)}')`), 0);
    await db.exec(`set role authenticated; set test.uid='${uuid(2)}'; set test.vendor='${uuid(10)}'`);
    assert.equal(Number(await value("(select count(*) from ad_campaign_daily)")), 1);
    await db.exec(`set test.vendor='${uuid(11)}'`);
    assert.equal(Number(await value("(select count(*) from ad_campaign_daily)")), 0);
    await db.exec("set test.permission='ads.manage'");
    assert.equal(Number(await value("(select count(*) from ad_campaign_daily)")), 1);
    await assert.rejects(() => db.query("select * from ad_event_dedupe"), /permission denied/);
    await db.exec(`reset role; set test.uid='${uuid(1)}'; set test.permission=''`);
    assert.deepEqual(await value(`fn_set_cod_collected('${uuid(40)}')`), { ok: false, reason: "not_delivered" });
    await db.exec(`update order_vendor_groups set status='delivered' where id='${uuid(41)}'`);
    assert.deepEqual(await value(`fn_set_cod_collected('${uuid(40)}')`), { ok: false, reason: "not_delivered" });
    await db.exec("update order_vendor_groups set status='delivered'");
    assert.deepEqual(await value(`fn_set_cod_collected('${uuid(40)}')`), { ok: true });
    assert.equal(Number(await value("(select count(*) from audit_logs where action='cod.history.installed')")), 1);
    await db.exec(`insert into ad_event_dedupe values('${uuid(31)}','${"d".repeat(64)}','view',current_date-4),('${uuid(31)}','${"e".repeat(64)}','view',current_date-3);
      insert into app_error_logs(route,method,status,code,message,request_id,created_at) values
      ('/test','POST',500,'failed','safe diagnostic','${uuid(90)}',now()),('/old','GET',500,'failed','old','${uuid(91)}',now()-interval '31 days');
      select fn_cleanup_ad_event_dedupe(); select fn_cleanup_app_error_logs();`);
    assert.equal(Number(await value("(select count(*) from ad_event_dedupe where day < current_date-3)")), 0);
    assert.equal(Number(await value("(select count(*) from ad_event_dedupe where day = current_date-3)")), 1);
    await db.exec(`set role authenticated; set test.uid='${uuid(3)}'; set test.permission=''`);
    assert.equal(Number(await value("(select count(*) from app_error_logs)")), 0);
    await db.exec("set test.permission='settings.view'");
    assert.equal(Number(await value("(select count(*) from app_error_logs)")), 1);
    await assert.rejects(() => db.exec("delete from app_error_logs"), /permission denied/);
    await db.exec("reset role");
  } finally { await db.close(); }
});

function adMocks(options: { role?: string; owner?: boolean; member?: boolean; expired?: boolean; uid?: string | null; placement?: string } = {}) {
  const recorded: Record<string, unknown>[] = [];
  const rows: Record<string, unknown> = {
    ad_campaigns: { vendor_id: uuid(10), placement: options.placement ?? "home_section", status: "active", started_at: "2020-01-01", ends_at: options.expired ? "2020-01-02" : "2099-01-01" },
    profiles: { role: options.role ?? "customer" }, vendors: { owner_id: options.owner ? uuid(2) : uuid(1) },
    store_members: options.member ? [{ user_id: uuid(2) }] : [],
  };
  const admin = {
    from(table: string) { return { select() { return this; }, eq() { return this; },
      maybeSingle: async () => ({ data: rows[table], error: null }), limit: async () => ({ data: rows[table], error: null }) }; },
    async rpc(_name: string, args: Record<string, unknown>) { recorded.push(args); return { error: null }; },
  } as unknown as SupabaseClient;
  const client = { auth: { getUser: async () => ({ data: { user: options.uid === null ? null : { id: options.uid ?? uuid(2) } }, error: null }) } } as unknown as SupabaseClient;
  return { recorded, admin, client, salt: "test-only-salt", ip: () => "192.0.2.1", limit: () => true };
}
const adRequest = (headers: Record<string, string> = {}, body: unknown = { id: uuid(30), kind: "view", placement: "home_section" }) => new Request("https://example.test/api/ad-event", {
  method: "POST", headers: { "user-agent": "Mozilla/5.0 normal browser", origin: "https://example.test", ...headers }, body: JSON.stringify(body),
});

test("ad route rejects bots, missing/cross-site origins, self/team/staff, expired campaigns and rate limits", async () => {
  for (const ua of ["", "Googlebot", "HeadlessChrome", "curl/8", "python-requests", "WhatsApp/2.23.20.0 A", "TelegramBot (like TwitterBot)", "facebookexternalhit", "Preview", "wget"]) {
    const deps = adMocks(); await recordAdRequest(adRequest({ "user-agent": ua }), deps); assert.equal(deps.recorded.length, 0, ua);
  }
  for (const headers of [{ origin: "" }, { origin: "https://evil.test", referer: "https://example.test/" }] as Record<string, string>[]) {
    const deps = adMocks(); await recordAdRequest(adRequest(headers), deps); assert.equal(deps.recorded.length, 0);
  }
  for (const options of [{ owner: true }, { member: true }, { role: "admin" }, { role: "staff" }, { expired: true }, { placement: "popup" }]) {
    const deps = adMocks(options); await recordAdRequest(adRequest(), deps); assert.equal(deps.recorded.length, 0, JSON.stringify(options));
  }
  const limited = adMocks(); limited.limit = () => false;
  await recordAdRequest(adRequest(), limited); assert.equal(limited.recorded.length, 0);
  const noProxy = adMocks(); await recordAdRequest(adRequest(), { ...noProxy, ip: () => null }); assert.equal(noProxy.recorded.length, 0);
  const noSalt = adMocks(); await recordAdRequest(adRequest(), { ...noSalt, salt: null }); assert.equal(noSalt.recorded.length, 0);
  const valid = adMocks(); await recordAdRequest(adRequest(), valid);
  assert.equal(valid.recorded.length, 1);
  assert.equal(valid.recorded[0]!.p_visitor_hash, adVisitorHash(valid.salt, `user:${uuid(2)}`));
  const guest = adMocks({ uid: null }); await recordAdRequest(adRequest(), guest);
  assert.match(String(guest.recorded[0]!.p_visitor_hash), /^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(guest.recorded), /192\.0\.2|Mozilla/);
  assert.notEqual(adVisitorHash("salt-a", "visitor"), adVisitorHash("salt-b", "visitor"));
  assert.equal(sameSiteAdRequest(new Request("https://example.test/api", { headers: { referer: "https://example.test/ar" } })), true);
  // behind the proxy the app sees http://host; the public SITE_URL origin must still match
  const prevSite = process.env.SITE_URL; process.env.SITE_URL = "https://etsawaa.example";
  assert.equal(sameSiteAdRequest(new Request("http://etsawaa.example/api/ad-event", { headers: { origin: "https://etsawaa.example" } })), true);
  assert.equal(sameSiteAdRequest(new Request("http://etsawaa.example/api/ad-event", { headers: { origin: "https://etsawaa.example", "sec-fetch-site": "cross-site" } })), false);
  if (prevSite === undefined) delete process.env.SITE_URL; else process.env.SITE_URL = prevSite;
  // real people in the Telegram / WhatsApp in-app browsers still count
  for (const ua of ["Mozilla/5.0 (Linux; Android 14) Chrome/130 Mobile Safari/537.36 Telegram-Android/11.2", "Mozilla/5.0 (iPhone) Mobile/15E148 WhatsApp"]) {
    const deps = adMocks(); await recordAdRequest(adRequest({ "user-agent": ua }), deps); assert.equal(deps.recorded.length, 1, ua);
  }
});

test("visibility hook engine requires 50% for one continuous visible second, fires once, and cleans up", () => {
  let now = 0, next = 0, views = 0, ratio: (n: number) => void = () => {}, visibility: () => void = () => {}, disconnected = false;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const document = { visibilityState: "visible" as DocumentVisibilityState,
    addEventListener: (_type: string, listener: unknown) => { visibility = listener as () => void; }, removeEventListener: () => { visibility = () => {}; } };
  const advance = (ms: number) => { now += ms; for (const [id, timer] of timers) if (timer.at <= now) { timers.delete(id); timer.fn(); } };
  const stop = observeAdVisibility({} as Element, () => views++, {
    document, observe(callback) { ratio = callback; return () => { disconnected = true; }; },
    setTimer(fn, ms) { const id = ++next; timers.set(id, { at: now + ms, fn }); return id; }, clearTimer: (id) => { timers.delete(id); },
  });
  ratio(0.49); advance(2000); assert.equal(views, 0);
  ratio(0.5); advance(999); assert.equal(views, 0);
  ratio(0.4); advance(100); assert.equal(views, 0);
  ratio(1); advance(700); document.visibilityState = "hidden"; visibility(); advance(2000); assert.equal(views, 0);
  document.visibilityState = "visible"; visibility(); advance(999); assert.equal(views, 0); advance(1); assert.equal(views, 1);
  ratio(0); ratio(1); advance(5000); assert.equal(views, 1);
  stop(); assert.equal(disconnected, true); assert.equal(timers.size, 0);
});

test("signup phone feature is server-only and rate limited before RPC", async () => {
  let calls = 0;
  const admin = { rpc: async () => { calls++; return { data: true, error: null }; } } as unknown as SupabaseClient;
  assert.equal(await checkSignupPhone(adRequest(), "+201000000001", admin, () => false), "rate_limited"); assert.equal(calls, 0);
  assert.equal(await checkSignupPhone(adRequest(), "+201000000001", admin, () => true), "taken"); assert.equal(calls, 1);
  assert.equal(await checkSignupPhone(adRequest(), "+201000000001", null, () => true), "unavailable");
});

test("error mapper, localized fallback, bounded redaction and persistent log payload", async () => {
  for (const [code, expected] of [["23505", "duplicate"], ["23503", "in_use"], ["23514", "invalid_value"], ["42501", "forbidden"], ["PGRST301", "forbidden"], ["XX000", "failed"]]) {
    assert.equal(databaseErrorCode({ code, message: "database problem" }), expected);
  }
  const message = safeErrorMessage(new Error("password=hunter2 token=private cookie=session Bearer eyJabc.def.ghi https://example.test/?token=secret 'private value' Key (email)=(a@example.test) " + "x".repeat(1000)));
  assert.ok(message.length <= 500); assert.doesNotMatch(message, /hunter2|private|session|eyJ|secret|a@example/);
  const rows: unknown[] = [];
  const client = { from(table: string) { assert.equal(table, "app_error_logs"); return { async insert(row: unknown) { rows.push(row); return { error: null }; } }; } } as unknown as SupabaseClient;
  await logServerError({ code: "23505", message: "duplicate 'private value'" }, { request: adRequest(), status: 400 }, client);
  assert.equal(rows.length, 1); assert.doesNotMatch(JSON.stringify(rows), /user-agent|cookie|private value|test-only-salt/);
  for (const lang of ["ar", "en"] as const) {
    const t = getI18n(lang).t;
    assert.equal(errorText("raw database message", t), t("admin.err_failed"));
    assert.equal(errorText("unknown_code", t), t("admin.err_failed"));
    assert.notEqual(errorText("duplicate", t), "duplicate");
  }
  for (const [key, value] of Object.entries(ar)) if (key.startsWith("adStats.") || key.startsWith("errorLogs.")) {
    assert.match(value, /[\u0600-\u06ff]/); assert.doesNotMatch(value, /\?{2}/); assert.ok(key in en);
  }
});

test("daily stats fill zero days, cap at 30 campaign days, handle past and future campaigns and click rates", () => {
  const rows = campaignDays("2026-01-01", "2026-03-31", [{ day: "2026-03-30", views: 12, clicks: 2 }], new Date("2026-11-29"));
  assert.equal(rows.length, 30); assert.equal(rows[0]!.day, "2026-03-02"); assert.equal(rows.at(-1)!.day, "2026-03-31");
  assert.equal(rows.find((row) => row.day === "2026-03-30")!.views, 12); assert.equal(rows.at(-1)!.views, 0);
  assert.deepEqual(campaignDays("2099-01-01", "2099-01-02", [], new Date("2026-11-29")), []);
  assert.equal(clickRate(100, 3), "3.0%"); assert.equal(clickRate(0, 3), "—");
});

test("source guard: action reasons never render raw; database messages never leave server responses", async () => {
  const files = async (url: URL): Promise<URL[]> => (await Promise.all((await readdir(url, { withFileTypes: true })).map((entry) => {
    const child = new URL(`${entry.name}${entry.isDirectory() ? "/" : ""}`, url);
    return entry.isDirectory() ? files(child) : Promise.resolve(/\.tsx?$/.test(entry.name) ? [child] : []);
  }))).flat();
  for (const file of await files(new URL("../app/", import.meta.url))) {
    const source = await readFile(file, "utf8");
    const tree = ts.createSourceFile(file.pathname, source, ts.ScriptTarget.Latest, true, file.pathname.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
    const visit = (node: ts.Node) => {
      if (ts.isJsxExpression(node) && node.expression) {
        const expr = node.expression.getText(tree);
        assert.doesNotMatch(expr, /^\s*(?:String\()?\w+(?:Fetcher|fetcher|reply)?\.data\??\.reason\)?\s*$/, file.pathname);
        assert.doesNotMatch(expr, /defaultValue:\s*\w+\.data\.reason/, file.pathname);
      }
      if (ts.isPropertyAssignment(node) && node.name.getText(tree) === "reason") {
        const expr = node.initializer.getText(tree);
        if (/\berror\??\.message|\b\w+Err\.message/.test(expr)) assert.match(expr, /databaseError\(/, file.pathname);
      }
      if (ts.isCallExpression(node) && node.expression.getText(tree) === "fail" && /\berror\.message/.test(node.getText(tree))) {
        assert.match(node.getText(tree), /databaseError\(/, file.pathname);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);
    if (file.pathname.endsWith(".tsx") && !file.pathname.endsWith("root.tsx")) {
      assert.doesNotMatch(source, /String\([^\n]*\b(?:fetcher|\w+Fetcher)\.data\.reason/, file.pathname);
    }
  }
});
