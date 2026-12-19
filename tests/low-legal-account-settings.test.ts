import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  DEFAULT_SITE_GENERAL,
  SETTINGS_KEYS,
  clearPublicSettingsCache,
  loadPortalSettings,
  loadPublicSettings,
  saveSettings,
} from "../app/features/settings/api";

const sql = readFileSync(
  new URL("../supabase/migrations/20261219000040_low_legal_account_settings.sql", import.meta.url),
  "utf8",
);
const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

test("L39/L41/L61/L62/L63 migration is wrapped, LF-only, and comments every changed object", () => {
  assert.ok(sql.startsWith("begin;"));
  assert.ok(sql.trimEnd().endsWith("commit;"));
  assert.ok(!sql.includes("\r"));
  for (const marker of [
    "L61 (X-ec77afc34d)",
    "L62 (F-00d395e2e7) / L105 (F-242234337e) / L106 (F-913ecedbbe)",
    "L63 (F-6b29b6a0a3)",
    "L41 (X-0765355811)",
    "L39 (X-9d25c78ff0)",
  ]) {
    assert.ok(sql.includes(marker), `migration names ${marker}`);
  }
  for (const object of [
    "legal_acceptances_read",
    "handle_new_user",
    "fn_vendor_orders_page",
    "refund_requests_select_reader",
    "fn_can_write_setting",
    "settings_read_portal_team",
  ]) {
    const at = sql.indexOf(object);
    assert.ok(at >= 0, `${object} is present`);
    const before = sql.slice(Math.max(0, at - 700), at);
    assert.match(before, /-- L(39|41|61|62|63|105|106) /, `${object} has a finding comment above it`);
  }
});

test("L61 legal_acceptances_read requires legal.manage and keeps g1 vendor/own reads", () => {
  const start = sql.indexOf("drop policy if exists legal_acceptances_read");
  const end = sql.indexOf(";", sql.indexOf("create policy legal_acceptances_read")) + 1;
  const policy = sql.slice(start, end);
  assert.match(policy, /user_id = auth\.uid\(\)/);
  assert.match(policy, /has_permission\('legal\.manage'\)/);
  assert.match(policy, /kind = 'seller_agreement' and \(select public\.has_permission\('vendors\.view'\)\)/);
  assert.ok(!policy.includes("users.view"));
});

test("L62/L105/L106 handle_new_user no longer inserts legal acceptance from raw metadata", () => {
  const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.handle_new_user()");
  const end = sql.indexOf("$function$", sql.indexOf("$function$", start) + 10);
  const fn = sql.slice(start, end);
  assert.ok(!fn.includes("legal_acceptances"));
  assert.ok(!fn.includes("terms_version"));
  assert.ok(!fn.includes("terms_ip"));
  assert.ok(!fn.includes("terms_ua"));
  assert.ok(!fn.includes("terms_accepted_at"));
  assert.match(fn, /insert into public\.profiles/);
  assert.match(fn, /from auth\.users u where u\.id = p\.id and u\.email_confirmed_at is null/);

  const register = source("../app/routes/auth/register.tsx");
  assert.ok(register.includes('from("legal_acceptances").upsert('));
  assert.match(register, /context: "signup"/);
  assert.ok(register.includes("acceptanceEvidence(request)"));
  assert.ok(!register.includes("terms_ip"));
  assert.ok(!register.includes("terms_ua"));
  assert.ok(!register.includes("terms_accepted_at"));
});

test("L63 fn_vendor_orders_page scopes order_documents to the caller's vendor", () => {
  const start = sql.indexOf("CREATE OR REPLACE FUNCTION public.fn_vendor_orders_page");
  const end = sql.indexOf("$function$", sql.indexOf("$function$", start) + 10);
  const fn = sql.slice(start, end);
  assert.match(fn, /from public\.order_documents d\s+where d\.order_id in \([^;]+\)\s+and d\.vendor_id = v_vendor;/);
  assert.match(fn, /v_vendor uuid := public\.own_vendor_id\(\)/);
});

test("L41 refund_requests_select_reader drops vendor-level request rows", () => {
  const start = sql.indexOf("drop policy if exists refund_requests_select_reader");
  const end = sql.indexOf(";", sql.indexOf("create policy refund_requests_select_reader")) + 1;
  const policy = sql.slice(start, end);
  assert.ok(!policy.includes("fn_refund_visible_to_vendor"));
  assert.match(policy, /has_permission\('refunds\.view'\)/);
  assert.match(policy, /has_permission\('orders\.view'\)/);
  assert.match(policy, /user_id = auth\.uid\(\)/);
});

test("L39 settings API moves portal fields to the non-public key", async (t) => {
  let upserted: Array<{ key: string; value: Record<string, unknown> }> = [];
  const writer = {
    from: () => ({
      upsert: async (rows: Array<{ key: string; value: Record<string, unknown> }>) => {
        upserted = rows;
        return { error: null };
      },
    }),
  } as unknown as SupabaseClient;
  const saved = await saveSettings(writer, {
    site: { ...DEFAULT_SITE_GENERAL, site_name_ar: "Store", portal_url: "https://portal.test", portal_label_ar: "بوابة", portal_label_en: "Portal" },
  });
  assert.deepEqual(saved, { ok: true });
  const general = upserted.find((row) => row.key === SETTINGS_KEYS.siteGeneral);
  const portal = upserted.find((row) => row.key === SETTINGS_KEYS.portal);
  assert.ok(general && portal);
  assert.equal(general.value.site_name_ar, "Store");
  assert.ok(!("portal_url" in general.value));
  assert.ok(!("portal_label_ar" in general.value));
  assert.ok(!("portal_label_en" in general.value));
  assert.deepEqual(portal.value, { portal_url: "https://portal.test", portal_label_ar: "بوابة", portal_label_en: "Portal" });

  clearPublicSettingsCache();
  const rows = await loadPublicSettings({
    from: () => ({
      select: () => ({
        in: async () => ({
          data: [{ key: SETTINGS_KEYS.siteGeneral, value: { site_name_ar: "X", portal_url: "https://leak.test", portal_label_ar: "Leak" } }],
          error: null,
        }),
      }),
    }),
  } as unknown as SupabaseClient);
  assert.equal(rows.site.site_name_ar, "X");
  assert.equal(rows.site.portal_url, "");
  assert.equal(rows.site.portal_label_ar, DEFAULT_SITE_GENERAL.portal_label_ar);

  const reader = {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: { key: SETTINGS_KEYS.portal, value: { portal_url: "https://portal.test", portal_label_ar: "بوابة", portal_label_en: "Portal" } },
            error: null,
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient;
  assert.deepEqual(await loadPortalSettings(reader), { portal_url: "https://portal.test", portal_label_ar: "بوابة", portal_label_en: "Portal" });

  t.mock.method(console, "warn", () => {});
  const failing = {
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: null, error: new Error("boom") }) }),
      }),
    }),
  } as unknown as SupabaseClient;
  assert.equal(await loadPortalSettings(failing), null);
});

test("L39 fn_can_write_setting allows site.portal and the policy limits it to the team", () => {
  const fnStart = sql.indexOf("CREATE OR REPLACE FUNCTION public.fn_can_write_setting");
  const fnEnd = sql.indexOf("$function$", sql.indexOf("$function$", fnStart) + 10);
  const fn = sql.slice(fnStart, fnEnd);
  assert.match(fn, /p_key IN \('site\.general', 'settings\.design', 'media', 'site\.portal'\)/);
  assert.match(fn, /public\.has_permission\('settings\.general'\)/);
  assert.ok(!sql.includes("is_public_setting"));
  const policy = sql.slice(sql.indexOf("create policy settings_read_portal_team"));
  assert.match(policy, /key = 'site\.portal'/);
  assert.match(policy, /public\.is_admin\(\)/);
  assert.match(policy, /p\.role = 'staff' and p\.status <> 'blocked'/);
});

test("L39 migration moves portal fields out of site.general without losing other keys", async () => {
  const start = sql.indexOf("insert into public.settings (key, value)");
  const end = sql.indexOf("commit;");
  assert.ok(start > 0 && end > start);
  const db = new PGlite();
  try {
    await db.exec("create table settings (key text primary key, value jsonb not null);");
    await db.exec(`insert into settings (key, value) values ('site.general',
      '{"site_name_ar":"إتسوء","portal_url":"https://portal.test","portal_label_ar":"بوابة","portal_label_en":"Portal"}'::jsonb),
      ('site.social', '{"facebook":"https://fb.test"}'::jsonb)`);
    await db.exec(sql.slice(start, end));
    const result = await db.query<{ key: string; value: Record<string, unknown> }>("select key, value from settings order by key");
    const general = result.rows.find((row) => row.key === "site.general");
    const portal = result.rows.find((row) => row.key === "site.portal");
    assert.ok(general && portal);
    assert.equal(general.value.site_name_ar, "إتسوء");
    assert.ok(!("portal_url" in general.value));
    assert.ok(!("portal_label_ar" in general.value));
    assert.ok(!("portal_label_en" in general.value));
    assert.deepEqual(portal.value, { portal_url: "https://portal.test", portal_label_ar: "بوابة", portal_label_en: "Portal" });
    const social = result.rows.find((row) => row.key === "site.social");
    assert.deepEqual(social?.value, { facebook: "https://fb.test" });
  } finally {
    await db.close();
  }
});
