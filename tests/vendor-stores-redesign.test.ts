import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { directoryFilters, graceDateTimestamp, selectCurrentId, storeStage, vendorCsv } from "../app/features/admin/vendor-stores";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("store review and reporting migrations enforce the two phases in PostgreSQL", async (t) => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth;
      create function auth.uid() returns uuid language sql stable
        as $$ select nullif(current_setting('fixture.actor', true), '')::uuid $$;
      grant usage on schema public, auth to authenticated;
      create table profiles (id uuid primary key, role text, staff_role text, status text default 'active',
        email text, full_name text, phone text, created_at timestamptz default now());
      create table roles (slug text primary key, permissions jsonb);
      create function fn_user_has_permission(p_user uuid, p_permission text) returns boolean
        language sql stable security definer as $$
        select exists (select from profiles p left join roles r on r.slug = p.staff_role
          where p.id = p_user and p.status = 'active' and (p.role = 'admin' or r.permissions ? p_permission))
        $$;
      create function has_permission(text) returns boolean language sql stable security definer
        as $$ select fn_user_has_permission(auth.uid(), $1) $$;
      create function is_admin() returns boolean language sql stable security definer
        as $$ select exists (select from profiles where id = auth.uid() and role = 'admin') $$;
      create function fn_assert_active_actor() returns void language sql as $$ select $$;
      create function fn_vendor_config() returns jsonb language sql as $$
        select '{"onboarding_mode":"direct","terms_version":"1.0","grace_value":42}'::jsonb $$;
      create function fn_grace_interval(jsonb) returns interval language sql
        as $$ select make_interval(days => ($1->>'grace_value')::int) $$;
      create function fn_vendor_slug(text) returns text language sql as $$ select $1 $$;
      create table governorates(id smallint primary key, name_ar text, name_en text);
      create table areas(id bigint primary key, governorate_id smallint);
      create table categories(id uuid primary key, is_active boolean default true, deleted_at timestamptz);
      create table vendor_levels(id uuid primary key, name_ar text, name_en text, min_successful_orders int, sort int);
      create table vendors (
        id uuid primary key default gen_random_uuid(), owner_id uuid unique, slug text unique,
        store_name_ar text default '', store_name_en text default '', short_desc_ar text, short_desc_en text,
        welcome_msg_ar text, welcome_msg_en text, logo_path text, banner_path text, category_ids uuid[],
        first_name text, last_name text, phone text, governorate_id smallint, area_id bigint,
        address1 text, address2 text, postal_code text, socials jsonb,
        status text default 'draft' check (status in ('draft','pending','active','rejected','suspended')),
        verification_status text default 'unverified', verification_note text, rejection_reason text, ban_reason text,
        hidden_from_listings boolean default false, reviewed_by uuid, reviewed_at timestamptz,
        grace_started_at timestamptz, grace_until timestamptz, submitted_at timestamptz, onboarding_step smallint default 1,
        terms_version text, terms_accepted_at timestamptz, terms_signature text, level_id uuid,
        created_at timestamptz default now(), updated_at timestamptz default now()
      );
      create table vendor_documents (
        id uuid primary key default gen_random_uuid(), vendor_id uuid references vendors,
        type text, position smallint default 0 not null, status text default 'pending',
        reject_reason text, review_note text, reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz default now()
      );
      create table legal_acceptances(vendor_id uuid, kind text);
      create table store_members(vendor_id uuid, user_id uuid, role text, primary key(vendor_id, user_id));
      create table vendor_status_history(vendor_id uuid, field text, from_value text, to_value text, created_at timestamptz);
      create table products(id uuid primary key, vendor_id uuid, status text, deleted_at timestamptz);
      create table variants(id uuid primary key, product_id uuid, is_active boolean, deleted_at timestamptz, updated_at timestamptz default now());
      create table orders(id uuid primary key, number text);
      create table order_vendor_groups(id uuid primary key default gen_random_uuid(), vendor_id uuid, order_id uuid, status text,
        items_subtotal_piastres int, discount_piastres int, commission_piastres int, created_at timestamptz default now());
      create table reviews(vendor_id uuid, rating numeric, status text);
      create table wallets(vendor_id uuid, available_piastres bigint, pending_piastres bigint);
      create table notifications(user_id uuid, type text, payload jsonb);
      create table message_routes(event_key text, audience text, enabled boolean, staff_permission text, email boolean);
      create table audit_logs (id uuid default gen_random_uuid(), actor uuid, action text, entity text,
        entity_id text, before jsonb, after jsonb, created_at timestamptz default now());
      create function fn_audit(text,text,text,jsonb,jsonb) returns void language sql security definer as $$
        insert into audit_logs(actor,action,entity,entity_id,before,after) values(auth.uid(),$1,$2,$3,$4,$5) $$;
      create function fn_notify(uuid,text,jsonb) returns void language sql security definer
        as $$ insert into notifications values ($1,$2,$3) $$;
      create table email_templates(key text primary key, subject_ar text, subject_en text, html_ar text, html_en text, variables jsonb, audience text);
      insert into roles values ('reviewer','["vendors.view","vendors.review"]'),
        ('viewer','["vendors.view"]'), ('role_e6608e8dbb','["vendors.view"]'), ('other_role','["vendors.view","vendors.finance"]');
      insert into message_routes values ('vendor.submitted', 'admin', false, null, false);
      insert into profiles (id,role,staff_role) values ('${id(1)}','admin',null), ('${id(2)}','staff','reviewer'),
        ('${id(3)}','staff','viewer'), ('${id(4)}','staff','role_e6608e8dbb'), ('${id(5)}','staff','other_role'),
        ('${id(6)}','customer',null), ('${id(7)}','customer',null), ('${id(8)}','customer',null);
      insert into governorates values (1,'القاهرة','Cairo');
      insert into areas values (1,1);
      insert into categories(id) values ('${id(100)}');
      insert into vendors (id,owner_id,slug,status,verification_status,grace_started_at,grace_until) values
        ('${id(10)}','${id(6)}','new','pending','unverified',now() - interval '60 days',now() - interval '1 day'),
        ('${id(11)}','${id(7)}','legacy','active','verified',now() - interval '60 days',now() - interval '1 day'),
        ('${id(12)}','${id(8)}','draft','draft','unverified',now() - interval '60 days',now() - interval '1 day'),
        ('${id(13)}','${id(9)}','submitted-before-redesign','active','submitted',now() - interval '60 days',now() - interval '1 day');
      insert into legal_acceptances values ('${id(10)}','seller_agreement');
      insert into vendor_documents(id,vendor_id,type,position,status,created_at) values
        ('${id(20)}','${id(11)}','national_id',1,'pending',now()),
        ('${id(24)}','${id(13)}','national_id',1,'verified',now());
      insert into products values ('${id(50)}','${id(11)}','approved',null);
      insert into variants(id,product_id,is_active) values ('${id(51)}','${id(50)}',true);
      insert into orders values ('${id(60)}','1000');
      insert into order_vendor_groups(vendor_id,order_id,status,items_subtotal_piastres,discount_piastres,commission_piastres)
        values ('${id(11)}','${id(60)}','delivered',5000,500,400),
               ('${id(11)}','${id(60)}','cancelled',9000,0,999);
    `);
    for (const name of ["20261206000001_vendor_review_phases", "20261206000002_admin_vendor_reporting", "20261206000012_retire_store_welcome_messages"]) {
      const text = await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
      assert.ok(!text.includes("\r"), `${name} uses LF`);
      await db.exec(text);
    }

    async function actor(user: number | null) {
      await db.exec(`reset role; set fixture.actor = '${user == null ? "" : id(user)}'; ${user == null ? "" : "set role authenticated"}`);
    }
    async function run<T>(sql: string) {
      const result = await db.query<{ value: T }>(`select ${sql} as value`);
      return result.rows[0]?.value;
    }
    const approve = (vendor: number) => `public.fn_admin_review_vendor('${id(vendor)}','approve',null)`;

    await t.test("backfill grants a fresh 90 days without disabling sales, clears drafts and retains legacy ID review", async () => {
      assert.deepEqual(await run(`(select jsonb_build_array(status, verification_status, grace_until = grace_started_at + interval '90 days')
        from vendors where id = '${id(11)}')`), ["active", "unverified", true]);
      assert.equal(await run(`(select grace_until is null and grace_started_at is null from vendors where id = '${id(12)}')`), true);
      assert.equal(await run(`(select grace_until = grace_started_at + interval '90 days' from vendors where id = '${id(13)}')`), true);
      await db.exec(`update vendors set grace_until = now() - interval '1 day' where id = '${id(11)}'`);
      assert.equal(await run("fn_expire_grace()"), 0);
      assert.equal(await run(`(select is_active from variants where id = '${id(51)}')`), true);
      await actor(2);
      const listing = await run<{ rows: Array<{ id: string; legacy_id: boolean }> }>(`fn_admin_vendor_directory('{"stage":"review"}')`);
      assert.equal(listing?.rows.find((row) => row.id === id(11))?.legacy_id, true);
    });

    await t.test("approval requires ID, detects a changed upload, accepts the latest sides and starts configured grace", async () => {
      await assert.rejects(run(approve(10)), /national_id_required/);
      await actor(null);
      await db.exec(`insert into vendor_documents(id,vendor_id,type,position,created_at) values
        ('${id(21)}','${id(10)}','national_id',1,now() - interval '1 day'),
        ('${id(22)}','${id(10)}','national_id',1,now()),
        ('${id(23)}','${id(10)}','national_id',2,now())`);
      await actor(2);
      await assert.rejects(run(`fn_admin_review_vendor_snapshot('${id(10)}','approve',null,array['${id(21)}'::uuid,'${id(23)}'])`), /not_pending/);
      await run(`fn_admin_review_vendor_snapshot('${id(10)}','approve',null,array['${id(22)}'::uuid,'${id(23)}'])`);
      await actor(null);
      assert.deepEqual(await run(`(select jsonb_build_array(status, grace_until = grace_started_at + interval '42 days')
        from vendors where id = '${id(10)}')`), ["active", true]);
      assert.deepEqual(await run(`(select jsonb_agg(status order by id) from vendor_documents where vendor_id = '${id(10)}')`), ["pending", "verified", "verified"]);
    });

    await t.test("phase-two verification requires both verified business documents and grace writes require permission", async () => {
      await actor(2);
      await assert.rejects(run(`fn_admin_set_vendor_grace('${id(10)}',now()+interval '3 days')`), /forbidden/);
      await actor(1);
      const verify = `fn_admin_verify_vendor('${id(10)}','approve',null)`;
      await assert.rejects(run(verify), /business_documents_required/);
      await actor(null);
      await db.exec(`insert into vendor_documents(vendor_id,type,status) values
        ('${id(10)}','commercial_register','verified'),('${id(10)}','tax_card','pending')`);
      await actor(1);
      await assert.rejects(run(verify), /business_documents_required/);
      await run(`fn_admin_set_vendor_grace('${id(10)}',now()+interval '3 days')`);
      await actor(null);
      await run("fn_expire_grace()");
      await run("fn_expire_grace()");
      assert.equal(await run(`(select count(*)::int from notifications where type = 'verification.grace_reminder')`), 1);
      await db.exec(`update vendor_documents set status='verified' where vendor_id='${id(10)}' and type='tax_card'`);
      await actor(1);
      assert.deepEqual(await run(verify), { verification_status: "verified" });
      await actor(null);
      assert.equal(await run(`(select count(*)::int from audit_logs where action = 'vendor.grace_changed')`), 1);
    });

    await t.test("expiry pauses active variants, and extension restores only those paused by expiry", async () => {
      await actor(null);
      await db.exec(`insert into products values ('${id(52)}','${id(10)}','approved',null);
        insert into variants(id,product_id,is_active) values ('${id(53)}','${id(52)}',true),('${id(54)}','${id(52)}',false);
        insert into vendor_documents (vendor_id,type,status,created_at)
          values ('${id(10)}','tax_card','pending',now()+interval '1 second');
        update vendors set grace_until = now() - interval '1 second' where id = '${id(10)}';`);
      assert.equal(await run("fn_expire_grace()"), 1);
      assert.equal(await run(`(select verification_status from vendors where id = '${id(10)}')`), "grace_expired");
      assert.deepEqual(await run(`(select jsonb_agg(is_active order by id) from variants where product_id = '${id(52)}')`), [false, false]);
      await actor(1);
      await run(`fn_admin_set_vendor_grace('${id(10)}',now()+interval '30 days')`);
      await actor(null);
      assert.deepEqual(await run(`(select jsonb_agg(is_active order by id) from variants where product_id = '${id(52)}')`), [true, false]);
    });

    await t.test("return and decline record reasons, and resubmission reaches reviewers and admins only", async () => {
      await actor(2);
      await assert.rejects(run(`fn_admin_review_vendor('${id(11)}','return','  ')`), /reason_required/);
      await run(`fn_admin_review_vendor('${id(11)}','return','Retake images')`);
      await actor(null);
      assert.deepEqual(await run(`(select jsonb_build_array(status,review_note) from vendor_documents where id='${id(20)}')`),
        ["rejected", "Retake images"]);
      assert.equal(await run(`(select status from vendors where id='${id(11)}')`), "rejected");
      await db.exec("update vendors set welcome_msg_ar = 'old Arabic copy', welcome_msg_en = 'old English copy' where slug = 'legacy'");
      const payload = `'{"store_name_ar":"متجر","store_name_en":"Store","governorate_id":1,"area_id":1,
        "category_ids":["${id(100)}"],"terms_version":"1.0","terms_signature":"Merchant","welcome_msg_ar":"retired write"}'`;
      await db.exec(`insert into vendor_documents(vendor_id,type,position,created_at) values ('${id(11)}','national_id',1,now())`);
      await actor(7);
      await run("fn_vendor_autosave(3::smallint,'{\"welcome_msg_en\":\"retired draft write\"}')");
      assert.equal((await run<{ status: string }>(`fn_vendor_onboard(${payload})`))?.status, "pending");
      await run(`fn_vendor_onboard(${payload})`);
      await actor(null);
      assert.deepEqual(await run(`(select jsonb_agg(user_id order by user_id) from notifications where type = 'vendor.submitted')`), [id(1), id(2)]);
      assert.equal(await run(`(select enabled and email from message_routes where event_key = 'vendor.submitted' and audience = 'admin')`), true);
      assert.deepEqual(await run("fn_store_review_fields() && array['welcome_msg_ar','welcome_msg_en']"), false);
      assert.deepEqual(await run("(select jsonb_build_array(welcome_msg_ar,welcome_msg_en) from vendors where slug='legacy')"),
        ["old Arabic copy", "old English copy"]);
      assert.equal(await run(`(select grace_until is null from vendors where id='${id(11)}')`), true);
      await actor(2);
      await run(`fn_admin_review_vendor('${id(11)}','decline','Final decision')`);
      await actor(7);
      await assert.rejects(run(`fn_vendor_onboard(${payload})`), /onboarding_locked/);
      await assert.rejects(run("fn_vendor_autosave(3::smallint,'{}')"), /onboarding is locked/);
      await actor(null);
      assert.equal(await run(`(select status from vendors where id='${id(11)}')`), "declined");
    });

    await t.test("finance is absent for ordinary staff, and export ignores filters and pagination", async () => {
      await actor(null);
      await db.exec(`insert into vendors(owner_id,slug,status)
        select gen_random_uuid(), 'extra-' || n, 'draft' from generate_series(1,27) n`);
      type Directory = { finance: boolean; rows: Array<Record<string, unknown>>; totals: Record<string, unknown> };
      for (const staff of [3, 5]) {
        await actor(staff);
        const list = await run<Directory>("fn_admin_vendor_directory()");
        assert.equal(list?.finance, false);
        assert.ok(list?.rows.every((row) => !("sales" in row || "orders" in row || "commission" in row)));
        assert.equal(list?.rows.length, 25);
        assert.ok(list && !("sales" in list.totals));
        const summary = await run<Record<string, unknown>>(`fn_admin_vendor_summary('${id(11)}')`);
        assert.ok(summary && !("orders" in summary || "sales" in summary || "recent_orders" in summary));
        assert.deepEqual(summary?.products, { approved: 1 });
      }
      await actor(4);
      const all = await run<Directory>(`fn_admin_vendor_directory('{"stage":"nonsense","q":"no match"}',100,true,null)`);
      assert.equal(all?.finance, true);
      assert.equal(all?.rows.length, 31);
      const legacy = all?.rows.find((row) => row.id === id(11));
      assert.deepEqual([legacy?.orders, legacy?.sales, legacy?.commission], [1, 4500, 400]);
      const selected = await run<Directory>(`fn_admin_vendor_directory('{}',1,true,array['${id(11)}'::uuid])`);
      assert.deepEqual(selected?.rows.map((row) => row.id), [id(11)]);
    });

    await t.test("Hug lookup assigns the employee, and one day's numbers match the lists they open", async () => {
      await actor(null);
      await db.exec(`
        alter table profiles add phone_alternate text, add avatar_url text;
        alter table products add created_at timestamptz default now();
        create table vendor_staff_attribution(vendor_id uuid primary key references vendors on delete cascade, added_by uuid,
          added_by_name text not null, portal_employee_id uuid, portal_business_id uuid, onboarded_on date, synced_at timestamptz default now());
        create table staff_portal_links(user_id uuid primary key, portal_employee_id uuid unique, portal_name text, portal_role text);
        insert into vendors(id,owner_id,slug,phone,socials,created_at) values
          ('${id(201)}','${id(1)}','day-a','01011110001','{"whatsapp":"+201011110009"}','2026-03-10 00:00 Africa/Cairo'),
          ('${id(202)}',gen_random_uuid(),'day-b','not a phone',null,'2026-03-10 23:59 Africa/Cairo'),
          ('${id(203)}',gen_random_uuid(),'day-c',null,null,'2026-03-10 12:00 Africa/Cairo'),
          ('${id(204)}',gen_random_uuid(),'day-d',null,null,'2026-03-11 00:00 Africa/Cairo');
        insert into products(id,vendor_id,status,deleted_at,created_at) values
          ('${id(211)}','${id(201)}','draft',null,'2026-03-10 09:00 Africa/Cairo'), ('${id(212)}','${id(201)}','approved',null,'2026-03-10 09:00 Africa/Cairo'),
          ('${id(213)}','${id(201)}','approved',now(),'2026-03-10 09:00 Africa/Cairo'), ('${id(214)}','${id(203)}','pending',null,'2026-03-10 09:00 Africa/Cairo');
        insert into vendor_documents(vendor_id,type,position,status) values ('${id(201)}','national_id',0,'verified'), ('${id(201)}','national_id',1,'verified'), ('${id(202)}','national_id',0,'verified'), ('${id(203)}','national_id',0,'verified');
        update vendors set status = 'active' where id in ('${id(201)}','${id(202)}');
        update vendor_documents set status = 'pending' where vendor_id = '${id(202)}';
        insert into staff_portal_links values ('${id(3)}','${id(301)}','Employee one','employee'), ('${id(5)}','${id(302)}','Employee two','team_leader');
      `);
      for (const name of ["20261207000002_portal_store_search", "20261225000010_hug_lookup_day_activity", "20261225000020_portal_store_accepted"]) {
        const text = await readFile(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), "utf8");
        assert.ok(!text.includes("\r"), `${name} uses LF`);
        await db.exec(text);
      }
      await db.exec("alter role service_role bypassrls; grant select on vendors, vendor_documents, profiles, staff_portal_links to service_role; grant all on vendor_staff_attribution to service_role; set role service_role");
      const sent = await run<Array<{ id: string; slug: string; phones: string[]; accepted: boolean }>>("fn_hug_lookup_stores()");
      // accepted = active with an accepted ID card; an older active store without one is not
      const accepted = async (slug: string) => run<boolean>(`(select accepted from fn_portal_store_search(null, null, null, '${slug}'))`);
      assert.deepEqual([await accepted("day-a"), await accepted("day-b"), await accepted("day-c")], [true, false, false]);
      assert.deepEqual(sent?.filter((s) => s.accepted && s.slug.startsWith("day-")).map((s) => s.slug), ["day-a"]);
      assert.deepEqual(sent?.find((s) => s.id === id(201))?.phones, ["1011110001", "1011110009"]);
      assert.deepEqual(sent?.find((s) => s.id === id(202))?.phones, []);

      const hit = (vendor: number, employee: number, extra: object = {}) => ({ vendor_id: id(vendor), match: "phone", business_id: id(vendor + 200),
        business_name: "Merchant", status: "initial_approval", hidden: false, assigned: true, onboarded_on: null,
        employee_id: id(employee), employee_name: `Name ${employee}`, site_user_id: null, others: [], ...extra });
      const save = (matches: object[]) => run<number>(`fn_sync_hug_matches((select array_agg(id) from vendors), '${JSON.stringify(matches)}'::jsonb)`);
      const pulled = { hidden: true, assigned: false };
      assert.equal(await save([hit(201, 301), hit(202, 303, { others: ["Another"] }), hit(203, 302, pulled)]), 2);
      const kept = () => run(`(select jsonb_object_agg(vendor_id, portal_employee_id) from vendor_staff_attribution)`);
      assert.deepEqual(await kept(), { [id(201)]: id(301), [id(202)]: id(303) });
      assert.equal(await run(`(select added_by from vendor_staff_attribution where vendor_id = '${id(201)}')`), id(3));
      assert.deepEqual(await run(`(select jsonb_build_array(employee_name, hidden) from vendor_hug_matches where vendor_id = '${id(203)}')`), ["Name 302", true]);
      assert.equal(await run(`(select business_id is null from vendor_hug_matches where vendor_id = '${id(204)}')`), true);
      // hidden later: the store stays with the employee it was assigned to; an empty answer changes nothing
      assert.equal(await save([hit(201, 301, pulled), hit(202, 303), hit(203, 302, pulled)]), 2);
      assert.equal(await save([]), 0);
      assert.deepEqual(await kept(), { [id(201)]: id(301), [id(202)]: id(303) });

      type Activity = { total: number; drafts: number; unassigned: number; staff: Array<{ key: string; name: string; count: number }> };
      await actor(1);
      const stores = await run<Activity>("fn_admin_day_activity('vendors','2026-03-10')");
      assert.deepEqual([stores?.total, stores?.drafts, stores?.unassigned], [3, 0, 1]);
      assert.deepEqual(stores?.staff.map((p) => [p.key, p.name, p.count]),
        [[id(301), "Employee one", 1], [id(303), "Name 303", 1], [id(302), "Employee two", 0]]);
      const products = await run<Activity>("fn_admin_day_activity('products','2026-03-10')");
      assert.deepEqual([products?.total, products?.drafts, products?.unassigned, products?.staff[0]?.count], [3, 1, 1, 2]);
      const listed = async (filters: object) => (await run<{ rows: Array<{ slug: string }> }>(`fn_admin_vendor_directory('${JSON.stringify(filters)}')`))?.rows.map((r) => r.slug).sort();
      assert.deepEqual(await listed({ day: "2026-03-10", staff: "" }), ["day-a", "day-b", "day-c"]);
      assert.deepEqual(await listed({ day: "2026-03-10", staff: id(301) }), ["day-a"]);
      assert.deepEqual(await listed({ day: "2026-03-10", staff: "none" }), ["day-c"]);
      assert.deepEqual(await listed({ staff: id(303) }), ["day-b"]);

      await actor(5);
      assert.equal((await run<Activity>("fn_admin_day_activity('vendors','2026-03-11')"))?.total, 1);
      await assert.rejects(run("fn_admin_day_activity('products','2026-03-10')"), /forbidden/);
      await assert.rejects(run("fn_admin_day_activity('orders','2026-03-10')"), /bad_input/);
      await assert.rejects(run("fn_sync_hug_matches('{}','[]')"), /permission denied/);
      await assert.rejects(run("fn_hug_lookup_stores()"), /permission denied/);
      await actor(7);
      await assert.rejects(run("fn_admin_day_activity('vendors','2026-03-10')"), /forbidden/);
      assert.equal(await run("(select count(*)::int from vendor_hug_matches)"), 0);
    });
  } finally {
    await db.close();
  }
});

test("directory links, ID selection and CSV formatting match the store reporting contract", () => {
  assert.equal(directoryFilters(new URLSearchParams("status=pending&sort=sales&activity=sales"), false).stage, "review");
  assert.equal(directoryFilters(new URLSearchParams("sort=sales&activity=sales"), false).activity, "");
  assert.equal(storeStage({ status: "active", legacy_id: true }), "review");
  const picked = directoryFilters(new URLSearchParams("day=2026-12-24&staff=none"));
  assert.deepEqual([picked.day, picked.staff], ["2026-12-24", "none"]);
  const wrong = directoryFilters(new URLSearchParams("day=2026-02-30&staff=x,y)"));
  assert.deepEqual([wrong.day, wrong.staff], ["", ""]);
  assert.equal(graceDateTimestamp("2027-02-30"), null);
  assert.match(graceDateTimestamp("2027-02-05") ?? "", /T23:59:59\+02:00$/);
  const docs = [
    { id: "new", type: "national_id", position: 1 },
    { id: "old", type: "national_id", position: 1 },
    { id: "legacy", type: "national_id", position: 0 },
  ];
  assert.deepEqual(selectCurrentId(docs).map((doc) => doc?.id), ["new", "legacy"]);
  assert.equal(vendorCsv(["المتجر", "value"], [['متجر "أ"', "=1"], ["متجر ب", 3]]),
    '\uFEFF"المتجر","value"\r\n"متجر ""أ""","\'=1"\r\n"متجر ب","3"\r\n');
});
