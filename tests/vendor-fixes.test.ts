import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { documentMime, documentErrorKey } from "../app/features/vendor/documents";
import { documentDeadline, parseVendorConfig } from "../app/features/vendor/config";
import { groupCommissionCategories, parseCommissionPercent } from "../app/features/admin/commission.shared";
import { loadVendorCommission, saveVendorCommission } from "../app/features/admin/commission.server";
import { getAccessibleStore } from "../app/features/storefront/store-access.server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toWebp } from "../app/lib/media-pipeline.server";

test("real HEIC bytes decode to WebP without relying on sharp's HEVC codec", async () => {
  // Upstream libheif example: https://github.com/strukturag/libheif/blob/master/examples/example.heic
  const input = await readFile(new URL("./fixtures/vendor-phone.heic", import.meta.url));
  assert.equal(documentMime(input), "image/heic");
  const out = await toWebp(input, "image/heic", "heic");
  assert.equal(out.mime, "image/webp");
  assert.equal(documentMime(out.bytes), "image/webp");
  assert.ok(out.width && out.height && out.width <= 2560 && out.height <= 2560);
  assert.ok(out.bytes.length < 5 * 1024 * 1024);
});

test("phone documents use signatures, not filenames or empty MIME metadata", () => {
  assert.equal(documentMime(Uint8Array.from([255, 216, 255, 224])), "image/jpeg");
  assert.equal(documentMime(Buffer.from("\x89PNG\r\n\x1a\n", "latin1")), "image/png");
  assert.equal(documentMime(Buffer.from("RIFF1234WEBP")), "image/webp");
  assert.equal(documentMime(Buffer.from("%PDF-1.7")), "application/pdf");
  for (const brand of ["heic", "heix", "hevc", "mif1", "msf1"]) assert.equal(documentMime(Buffer.from(`0000ftyp${brand}0000`)), "image/heic");
  assert.equal(documentMime(Buffer.from("0000ftypavif0000mif1")), null);
  assert.equal(documentMime(Buffer.from("<script>renamed.jpg</script>")), null);
  assert.equal(documentMime(new Uint8Array()), null);
  for (const reason of ["no_file", "bad_type", "bad_mime", "too_large", "network", "store_suspended", "infected", "scan_unavailable", "bad_image", "random database text"]) {
    assert.match(documentErrorKey(reason), /^(vendorDocs\.|verify\.)/);
  }
});

test("only ID is required by default; optional deadlines honor hours, days and calendar months", () => {
  const config = parseVendorConfig(null);
  assert.deepEqual(config.required_documents, { national_id: true, commercial_register: false, tax_card: false });
  const { required_documents: _removed, ...settings } = config;
  assert.equal(parseVendorConfig({ ...settings, grace_value: 12 }).grace_value, 12);
  assert.equal(documentDeadline({ grace_value: 1, grace_unit: "months" }, "2026-01-31T12:00:00Z"), "2026-02-28T12:00:00.000Z");
  assert.equal(documentDeadline({ grace_value: 2, grace_unit: "hours" }, "2026-11-28T23:00:00Z"), "2026-11-29T01:00:00.000Z");
  assert.equal(documentDeadline({ grace_value: 7, grace_unit: "days" }, "2026-11-28T00:00:00Z"), "2026-12-05T00:00:00.000Z");
});

test("commission rows contain only chosen depth 2/3 descendants, grouped under roots", () => {
  const cat = (id: string, parent_id: string | null, depth: number) => ({ id, parent_id, depth, name_ar: id, name_en: id });
  const groups = groupCommissionCategories([cat("a", null, 1), cat("b", "a", 2), cat("c", "b", 3), cat("d", "c", 4), cat("other", null, 1)], ["a"]);
  assert.deepEqual(groups.map((g) => [g.root.id, g.rows.map((r) => r.id)]), [["a", ["b", "c"]]]);
  for (const value of ["0", "100", "9.25", "0.01", "99.99"]) assert.equal(typeof parseCommissionPercent(value), "number");
  assert.equal(parseCommissionPercent(""), null);
  for (const value of ["100.01", "-1", "1.234", "NaN", "Infinity", "1e1", "0x10"]) assert.equal(parseCommissionPercent(value), undefined);
});

test("commission saves reject mode saves and send only validated row/bulk patches", async () => {
  const calls: Array<Record<string, unknown>> = [];
  const client = { rpc: async (_fn: string, args: Record<string, unknown>) => { calls.push(args); return { data: { ok: true }, error: null }; } } as unknown as SupabaseClient;
  const form = new FormData(); form.set("mode", "fixed"); form.set("fixed_percent", "7.25");
  assert.deepEqual(await saveVendorCommission(client, "vendor", form, false), { ok: false, reason: "forbidden" });
  assert.equal(calls.length, 0);
  assert.deepEqual(await saveVendorCommission(client, "vendor", form, true), { ok: false, reason: "bad_mode" });
  form.set("scope", "mode");
  assert.deepEqual(await saveVendorCommission(client, "vendor", form, true), { ok: false, reason: "bad_mode" });
  assert.equal(calls.length, 0);
  form.delete("mode"); form.delete("fixed_percent");
  form.set("scope", "row"); form.set("overrides", JSON.stringify([{ category_id: "00000000-0000-0000-0000-000000000001", percent: "0" }]));
  assert.equal((await saveVendorCommission(client, "vendor", form, true)).ok, true);
  assert.equal(calls[0]?.p_mode, null);
  assert.equal(calls[0]?.p_fixed_percent, null);
  assert.deepEqual(calls[0]?.p_overrides, [{ category_id: "00000000-0000-0000-0000-000000000001", percent: 0 }]);
  form.set("overrides", JSON.stringify([{ category_id: "00000000-0000-0000-0000-000000000001", percent: "2.333" }]));
  assert.equal((await saveVendorCommission(client, "vendor", form, true)).ok, false);
  assert.equal(calls.length, 1);
  form.set("scope", "bulk");
  form.set("overrides", JSON.stringify([
    { category_id: "00000000-0000-0000-0000-000000000001", percent: "" },
    { category_id: "00000000-0000-0000-0000-000000000002", percent: "100.00" },
  ]));
  assert.deepEqual(await saveVendorCommission(client, "vendor", form, true), { ok: true });
  assert.equal(calls[1]?.p_mode, null);
  assert.deepEqual(calls[1]?.p_overrides, [
    { category_id: "00000000-0000-0000-0000-000000000001", percent: null },
    { category_id: "00000000-0000-0000-0000-000000000002", percent: 100 },
  ]);
});

test("store lookup uses public active/suspended data or an authorized preview and fails closed", async () => {
  let previewCalls = 0;
  let publicData: unknown[] = [{ status: "active", is_listable: true }];
  let privateData: unknown = null;
  const query = { select() { return this; }, eq() { return this; }, in() { return this; }, limit: async () => ({ data: publicData, error: null }) };
  const client = { from: () => query, rpc: async () => { previewCalls++; return { data: privateData, error: null }; } } as unknown as SupabaseClient;
  assert.equal((await getAccessibleStore(client, "store"))?.privatePreview, false);
  assert.equal(previewCalls, 0);
  publicData = [];
  assert.equal(await getAccessibleStore(client, "store"), null);
  privateData = { status: "draft", slug: "store" };
  assert.equal((await getAccessibleStore(client, "store"))?.privatePreview, true);
  // suspended stores stay public with their suspension notice
  publicData = [{ status: "suspended", is_listable: true }]; privateData = null;
  assert.equal((await getAccessibleStore(client, "store"))?.privatePreview, false);
  publicData = [{ status: "active", is_listable: false }];
  assert.equal(await getAccessibleStore(client, "store"), null);
});

test("migrations execute locally: final overrides, inherited reduction, fixed-mode rejection, atomic patches and private access", async () => {
  const db = new PGlite();
  const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema auth;
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
      create table profiles(id uuid primary key, role text, status text default 'active');
      create table vendor_levels(id uuid primary key, rewards jsonb, name_ar text, name_en text, icon text, color text);
      create table vendors(id uuid primary key, owner_id uuid, slug text, category_ids uuid[], level_id uuid,
        commission_mode text default 'inherit', commission_fixed_percent numeric, updated_at timestamptz,
        store_name_ar text, store_name_en text, short_desc_ar text, short_desc_en text, logo_path text, banner_path text, status text);
      create table categories(id uuid primary key, parent_id uuid, depth int, deleted_at timestamptz, sort int default 0, name_ar text default 'category', name_en text default 'category');
      create table category_commissions(category_id uuid primary key, percent numeric);
      create table vendor_commission_overrides(vendor_id uuid, category_id uuid, percent numeric, primary key(vendor_id,category_id));
      create table store_members(vendor_id uuid, user_id uuid);
      create table vendor_documents(vendor_id uuid, type text);
      create table audit_logs(action text, entity_id text, before jsonb, after jsonb);
      create function is_admin() returns boolean language sql stable as $$ select exists(select 1 from profiles where id=auth.uid() and role='admin') $$;
      create function has_permission(p_key text) returns boolean language sql stable as $$ select is_admin() $$;
      create function fn_audit(p_action text,p_entity text,p_entity_id text,p_before jsonb,p_after jsonb) returns void language sql as $$ insert into audit_logs values(p_action,p_entity_id,p_before,p_after) $$;
      create function fn_vendor_commission_reduction(p_vendor uuid) returns numeric language sql as $$ select 3::numeric $$;
      create function fn_category_within(p_leaf uuid,p_root uuid) returns boolean language sql as $$
        with recursive tree as (select id,parent_id from categories where id=p_leaf union all select c.id,c.parent_id from categories c join tree on c.id=tree.parent_id)
        select exists(select 1 from tree where id=p_root) $$;
      create function fn_effective_commission(p_category uuid) returns numeric language sql as $$
        with recursive tree as (select id,parent_id,depth from categories where id=p_category union all select c.id,c.parent_id,c.depth from categories c join tree on c.id=tree.parent_id)
        select cc.percent from tree join category_commissions cc on cc.category_id=tree.id where tree.depth>1 order by depth desc limit 1 $$;
      create function fn_vendor_config() returns jsonb language plpgsql as $$
        begin return jsonb_build_object('required_documents', '{}'::jsonb, 'grace_value', 7, 'terms_version', 'keep-installed-legal'); end $$;
      create function fn_vendor_onboard(p_data jsonb) returns jsonb language plpgsql as $$
        begin return jsonb_build_object('saved', true); end $$;
      create function fn_admin_set_commission(p_category uuid,p_percent numeric) returns jsonb language sql as $$ select jsonb_build_object('category_overload',true) $$;
      insert into profiles(id,role) values ('${id(1)}','admin'),('${id(2)}','vendor'),('${id(3)}','staff'),('${id(4)}','customer'),('${id(5)}','vendor');
      insert into vendor_levels values('${id(9)}','{"commission_percent":8}','level','level',null,null);
      insert into vendors(id,owner_id,slug,category_ids,level_id,status) values('${id(10)}','${id(2)}','draft-store',array['${id(20)}'::uuid],'${id(9)}','draft');
      insert into categories(id,parent_id,depth) values('${id(20)}',null,1),('${id(21)}','${id(20)}',2),('${id(22)}','${id(21)}',3),('${id(23)}','${id(22)}',4),('${id(24)}','${id(20)}',2),('${id(30)}',null,1);
      insert into category_commissions values('${id(21)}',12),('${id(22)}',10);
      set test.uid='${id(1)}';
    `);
    await db.exec(await readFile(new URL("../supabase/migrations/20261128120000_vendor_fixes.sql", import.meta.url), "utf8"));
    // Legacy values are normalized safely without dropping columns or overrides.
    await db.exec(`update vendors set commission_mode='fixed', commission_fixed_percent=6;
      insert into vendors(id,commission_mode,commission_fixed_percent) values('${id(11)}','category',null),('${id(12)}','inherit',5);
      insert into categories(id,parent_id,depth) values('${id(31)}','${id(30)}',2);
      insert into vendor_commission_overrides values('${id(10)}','${id(31)}',17);`);
    const migration = await readFile(new URL("../supabase/migrations/20261129100000_commission_simplify.sql", import.meta.url), "utf8");
    await db.exec(migration);
    const scalar = async (sql: string) => (await db.query<{ value: unknown }>(`select ${sql} as value`)).rows[0]!.value;
    const rate = (leaf = id(23)) => scalar(`fn_vendor_line_commission('${id(10)}','${leaf}')`);
    const save = (mode: string | null, fixed: number | null, patch: unknown = null) => scalar(`fn_admin_set_commission('${id(10)}',${mode ? `'${mode}'` : 'null'},${fixed ?? 'null'},${patch === null ? 'null' : `'${JSON.stringify(patch)}'::jsonb`})`);
    assert.equal(Number(await scalar("(select count(*) from vendors where commission_mode <> 'inherit' or commission_fixed_percent is not null)")), 0);
    const definition = String(await scalar("pg_get_functiondef('fn_vendor_line_commission(uuid,uuid)'::regprocedure)"));
    assert.doesNotMatch(definition, /commission_mode|commission_fixed_percent/);
    assert.equal(Number(await rate()), 7); // depth-4 inherits 10 minus level reduction 3
    // Even a stale legacy value cannot reintroduce a store-wide fixed rate.
    await db.exec(`update vendors set commission_mode='fixed', commission_fixed_percent=6 where id='${id(10)}'`);
    assert.equal(Number(await rate()), 7);
    await db.exec(`update vendors set commission_mode='inherit', commission_fixed_percent=null where id='${id(10)}'`);
    await db.exec(`revoke execute on function fn_vendor_line_commission(uuid,uuid), fn_vendor_commission_reduction(uuid) from public; set role authenticated;`);
    const editor = await scalar(`fn_admin_vendor_commission_editor('${id(10)}')`) as { categories: Array<{ id: string; category_rate: number; effective: number }> };
    assert.equal(Number(editor.categories.find((row) => row.id === id(22))?.effective), 7);
    assert.deepEqual(await save("fixed", 6, [{ category_id: id(21), percent: 1 }]), { ok: false, reason: "bad_mode" });
    await db.exec('reset role');
    for (const row of editor.categories.filter((row) => row.id !== id(20))) {
      const normal = await scalar(`fn_effective_commission('${row.id}')`);
      assert.equal(row.category_rate === null ? null : Number(row.category_rate), normal === null ? null : Number(normal));
      assert.equal(Number(row.effective), Number(await rate(row.id)));
    }
    const snapshotClient = { rpc: async () => ({ data: editor, error: null }) } as unknown as SupabaseClient;
    const loaded = await loadVendorCommission(snapshotClient, id(10));
    assert.equal(loaded.available, true);
    assert.equal(loaded.groups[0]?.rows.find((row) => row.id === id(22))?.category_rate, 10);
    assert.equal(loaded.groups[0]?.rows.find((row) => row.id === id(22))?.effective, 7);
    assert.equal(Number(await rate()), 7); // rejected save changed nothing
    assert.equal(Number(await scalar("(select count(*) from vendor_commission_overrides)")), 1);
    assert.deepEqual(await save(null, null, [{ category_id: id(21), percent: 9.25 }]), { ok: true });
    assert.equal(Number(await rate()), 9.25);
    await save(null, null, [{ category_id: id(22), percent: 4 }]);
    assert.equal(Number(await rate()), 4); // deepest match, FINAL
    await save("inherit", null);
    assert.equal(Number(await rate()), 4); // mode save must not wipe overrides
    await save("category", null);
    assert.equal(Number(await rate()), 4);
    await save(null, null, [{ category_id: id(22), percent: null }]);
    assert.equal(Number(await rate()), 9.25); // other row preserved
    assert.equal(Number(await scalar(`(select percent from vendor_commission_overrides where vendor_id='${id(10)}' and category_id='${id(31)}')`)), 17); // unselected root preserved
    const invalid = await save(null, null, [{ category_id: id(21), percent: 5 }, { category_id: id(22), percent: 101 }]);
    assert.deepEqual(invalid, { ok: false, reason: "bad_percent" });
    assert.equal(Number(await rate()), 9.25); // all-or-nothing
    for (const percent of [-1, 100.01, 1.234]) {
      assert.deepEqual(await save(null, null, [{ category_id: id(21), percent }]), { ok: false, reason: "bad_percent" });
      assert.equal(Number(await rate()), 9.25);
    }
    assert.deepEqual(await save(null, null, [{ category_id: id(20), percent: 5 }]), { ok: false, reason: "bad_category" });
    assert.deepEqual(await save(null, null, [{ category_id: id(30), percent: 5 }]), { ok: false, reason: "bad_category" });
    await save(null, null, [{ category_id: id(21), percent: 0 }]); assert.equal(Number(await rate()), 0);
    await save(null, null, [{ category_id: id(21), percent: null }]); assert.equal(Number(await rate()), 7);
    await db.exec(`update category_commissions set percent=1 where category_id='${id(22)}'`); assert.equal(Number(await rate()), 0);
    assert.equal(Number(await rate(id(24))), 8); // no category rate -> level rate, no extra reduction
    await db.exec(`update vendor_levels set rewards='{}'`); assert.equal(Number(await rate(id(24))), 5);
    assert.equal(Number(await scalar(`fn_vendor_effective_commission('${id(10)}','${id(23)}')`)), 0);
    assert.deepEqual(await scalar(`fn_admin_set_commission('${id(21)}',4)`), { category_overload: true });
    assert.equal(Number(await scalar("(select count(*) from audit_logs)")), 7);
    const config = await scalar("fn_vendor_config()") as { required_documents: unknown; terms_version: string };
    assert.deepEqual(config.required_documents, { national_id: true, commercial_register: false, tax_card: false });
    assert.equal(config.terms_version, "keep-installed-legal");
    await db.exec(`set test.uid='${id(2)}'`);
    await assert.rejects(() => scalar("fn_vendor_onboard('{}')"), /national_id_required/);
    await db.exec(`insert into vendor_documents values('${id(10)}','national_id')`);
    assert.deepEqual(await scalar("fn_vendor_onboard('{}')"), { saved: true }); // no tax/register needed
    for (const status of ["draft", "pending", "rejected", "suspended"]) {
      await db.exec(`update vendors set status='${status}'`);
      for (const who of [1, 2, 3]) {
        await db.exec(`set test.uid='${id(who)}'`);
        const preview = await scalar("fn_store_private_preview('draft-store')") as Record<string, unknown>;
        assert.equal(preview.status, status); assert.equal(preview.owner_id, undefined);
      }
      for (const who of [4, 5]) {
        await db.exec(`set test.uid='${id(who)}'`); assert.equal(await scalar("fn_store_private_preview('draft-store')"), null);
      }
    }
    await db.exec(`set test.uid='${id(4)}'`);
    assert.deepEqual(await save("fixed", 4), { ok: false, reason: "forbidden" });
    await assert.rejects(() => scalar(`fn_admin_vendor_commission_editor('${id(10)}')`), /forbidden/);
    await db.exec(`insert into store_members values('${id(10)}','${id(5)}'); set test.uid='${id(5)}'`);
    assert.ok(await scalar("fn_store_private_preview('draft-store')"));
    await db.exec("set test.uid=''"); assert.equal(await scalar("fn_store_private_preview('draft-store')"), null);
    await db.exec("set role anon");
    await assert.rejects(() => scalar("fn_store_private_preview('draft-store')"), /permission denied/);
    await db.exec("reset role");
  } finally { await db.close(); }
});
