/**
 * LOW-severity hardening for the media upload paths:
 * L6/L11 WebP (stored-as-is image) dimension cap server-side in media-pipeline;
 * L15 bounded multipart parsing before formData;
 * L17 media-library guard restricted to vendor/admin/staff roles.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import crypto from "node:crypto";
import sharp from "sharp";
import { AUTH_COOKIE_NAME } from "../app/lib/supabase/cookie-name.ts";
import { boundedFormData, toWebp, UploadRejected } from "../app/lib/media-pipeline.server.ts";

test("L6/L11 toWebp bounds stored-as-is WebP dimensions and downscales oversized images", async () => {
  const input = await sharp({ create: { width: 400, height: 200, channels: 3, background: "#123456" } }).webp().toBuffer();
  const within = await toWebp(new Uint8Array(input), "image/webp", "webp", 400);
  assert.equal(within.mime, "image/webp");
  assert.equal(within.bytes.length, input.length);
  assert.deepEqual([within.width, within.height], [400, 200]);

  const out = await toWebp(new Uint8Array(input), "image/webp", "webp", 100);
  assert.equal(out.mime, "image/webp");
  assert.equal(out.ext, "webp");
  assert.ok(out.width !== null && out.width <= 100);
  assert.ok(out.height !== null && out.height <= 100);
  assert.notEqual(out.bytes.length, input.length);

  // default cap follows settings.max_dimensions_px (4000)
  const wide = await sharp({ create: { width: 4200, height: 10, channels: 3, background: "#123456" } }).webp().toBuffer();
  const capped = await toWebp(new Uint8Array(wide), "image/webp", "webp");
  assert.equal(capped.width, 4000);

  // undecodable WebP is still refused as a bad image
  await assert.rejects(
    toWebp(new Uint8Array([1, 2, 3]), "image/webp", "webp", 100),
    (e: unknown) => e instanceof UploadRejected && e.reason === "bad_image",
  );
});

test("L15 boundedFormData parses small forms and refuses bodies over the cap before parsing", async () => {
  const form = new FormData();
  form.set("op", "upload");
  form.set("bucket", "media");
  const ok = await boundedFormData(new Request("http://localhost/api/media-library", { method: "POST", body: form }), 4096);
  assert.equal(ok.tooLarge, false);
  assert.equal(ok.form?.get("op"), "upload");
  assert.equal(ok.form?.get("bucket"), "media");

  const big = await boundedFormData(
    new Request("http://localhost/api/media-library", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: `op=upload&name=${"x".repeat(200)}`,
    }),
    64,
  );
  assert.equal(big.tooLarge, true);
  assert.equal(big.form, null);

  const declared = await boundedFormData(
    new Request("http://localhost/api/media-library", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "content-length": "999999" },
      body: "op=upload",
    }),
    64,
  );
  assert.equal(declared.tooLarge, true);
  assert.equal(declared.form, null);

  const empty = await boundedFormData(new Request("http://localhost/api/media-library", { method: "POST" }), 64);
  assert.equal(empty.form, null);
  assert.equal(empty.tooLarge, false);
});

test("L17 media-library rejects customers with 403 and still allows vendor role", async () => {
  const original = globalThis.fetch;
  const before = { url: process.env.SUPABASE_URL, anon: process.env.SUPABASE_ANON_KEY, service: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = "http://127.0.0.1:55463";
  process.env.SUPABASE_ANON_KEY = "dummy";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "audit-placeholder";
  const uid = "00000000-0000-0000-0000-000000000002";
  const user = { id: uid, aud: "authenticated", role: "authenticated", email: "user@audit.invalid", user_metadata: {}, app_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [
    Buffer.from('{"alg":"HS256"}').toString("base64url"),
    Buffer.from(JSON.stringify({ sub: uid, aud: "authenticated", role: "authenticated", exp })).toString("base64url"),
    "local",
  ].join(".");
  const cookie = `${AUTH_COOKIE_NAME}=base64-${Buffer.from(JSON.stringify({ access_token: jwt, refresh_token: "local-refresh", token_type: "bearer", expires_at: exp, expires_in: 3600, user })).toString("base64url")}`;
  let role = "customer";
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/rest/v1/" || url.pathname === "/rest/v1") return json([]);
    if (url.pathname.endsWith("/auth/v1/user")) return json(user);
    if (url.pathname.endsWith("/rpc/fn_viewer_context")) return json({ profile: { id: uid, role, status: "active" }, permissions: [] });
    throw new Error(`Unexpected media-library guard request: ${url.pathname}`);
  };
  try {
    const { action } = await import("../app/routes/api/media-library.ts");
    const args = (request: Request) => ({ request, params: {}, context: {}, url: new URL(request.url), pattern: new URL(request.url).pathname });
    const makeReq = () => new Request("http://localhost/api/media-library", {
      method: "POST",
      headers: { Cookie: cookie, "content-type": "application/x-www-form-urlencoded" },
      body: "op=bad_op",
    });

    const denied = (await action(args(makeReq()) as never)) as { data: unknown; init?: { status?: number } };
    assert.equal(denied.init?.status, 403);
    assert.deepEqual(denied.data, { ok: false, reason: "forbidden" });

    role = "vendor";
    const allowed = (await action(args(makeReq()) as never)) as { data: unknown; init?: { status?: number } };
    assert.equal(allowed.init?.status, 400);
    assert.deepEqual(allowed.data, { ok: false, reason: "bad_op" });
  } finally {
    globalThis.fetch = original;
    if (before.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = before.url;
    if (before.anon === undefined) delete process.env.SUPABASE_ANON_KEY; else process.env.SUPABASE_ANON_KEY = before.anon;
    if (before.service === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = before.service;
  }
});

test("L16 switched sessions cannot upload into the private documents bucket", async () => {
  const original = globalThis.fetch;
  const before = {
    url: process.env.SUPABASE_URL,
    anon: process.env.SUPABASE_ANON_KEY,
    service: process.env.SUPABASE_SERVICE_ROLE_KEY,
    jwt: process.env.SUPABASE_JWT_SECRET,
  };
  process.env.SUPABASE_URL = "http://127.0.0.1:55463";
  process.env.SUPABASE_ANON_KEY = "dummy";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "audit-placeholder";
  process.env.SUPABASE_JWT_SECRET = "low-media-test-secret";
  const staffId = "00000000-0000-0000-0000-000000000010";
  const merchantId = "00000000-0000-0000-0000-000000000011";
  const switchId = "00000000-0000-0000-0000-000000000012";
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    sub: staffId, aud: "authenticated", role: "authenticated", exp, session_id: "staff-session",
  })).toString("base64url");
  const signature = crypto.createHmac("sha256", "low-media-test-secret").update(`${header}.${payload}`).digest("base64url");
  const staffToken = `${header}.${payload}.${signature}`;
  const staff = { id: staffId, aud: "authenticated", role: "authenticated", email: "staff@audit.invalid", user_metadata: {}, app_metadata: {} };
  const cookie = `${AUTH_COOKIE_NAME}=base64-${Buffer.from(JSON.stringify({
    access_token: staffToken, refresh_token: "local-refresh", token_type: "bearer", expires_at: exp, expires_in: 3600, user: staff,
  })).toString("base64url")}`;
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/rest/v1/" || url.pathname === "/rest/v1") return json([]);
    if (url.pathname.endsWith("/auth/v1/user")) return json(staff);
    if (url.pathname.endsWith("/rpc/fn_viewer_context")) {
      return json({ profile: { id: merchantId, role: "vendor", status: "active" }, permissions: [] });
    }
    throw new Error(`Unexpected switched media-library request: ${url.pathname}`);
  };
  try {
    const { action } = await import("../app/routes/api/media-library.ts");
    const { runSwitched } = await import("../app/lib/account-switch.server.ts");
    const form = new FormData();
    form.set("op", "upload");
    form.set("bucket", "documents");
    form.set("file", new File([new Uint8Array([1, 2, 3])], "id.webp", { type: "image/webp" }));
    const request = new Request("http://localhost/api/media-library", {
      method: "POST",
      headers: { Cookie: cookie, Referer: "http://localhost/ar/vendor/media" },
      body: form,
    });
    const args = { request, params: {}, context: {}, url: new URL(request.url), pattern: new URL(request.url).pathname };
    const switched = { id: switchId, staff: staffId, merchant: merchantId, session: "staff-session", name_ar: "متجر", name_en: "Store" };
    const result = (await runSwitched(switched, () => action(args as never))) as { data: unknown; init?: { status?: number } };
    assert.equal(result.init?.status, 403);
    assert.deepEqual(result.data, { ok: false, reason: "switch_blocked" });
  } finally {
    globalThis.fetch = original;
    for (const [key, value] of Object.entries({
      SUPABASE_URL: before.url, SUPABASE_ANON_KEY: before.anon,
      SUPABASE_SERVICE_ROLE_KEY: before.service, SUPABASE_JWT_SECRET: before.jwt,
    })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

test("L19/L20 /api/upload caps the body before parsing and rate-limits each user", async () => {
  const original = globalThis.fetch;
  const before = { url: process.env.SUPABASE_URL, anon: process.env.SUPABASE_ANON_KEY, service: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = "http://127.0.0.1:55463";
  process.env.SUPABASE_ANON_KEY = "dummy";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "audit-placeholder";
  const uid = "00000000-0000-0000-0000-000000000020";
  const user = { id: uid, aud: "authenticated", role: "authenticated", email: "buyer@audit.invalid", user_metadata: {}, app_metadata: {} };
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const jwt = [
    Buffer.from('{"alg":"HS256"}').toString("base64url"),
    Buffer.from(JSON.stringify({ sub: uid, aud: "authenticated", role: "authenticated", exp })).toString("base64url"),
    "local",
  ].join(".");
  const cookie = `${AUTH_COOKIE_NAME}=base64-${Buffer.from(JSON.stringify({
    access_token: jwt, refresh_token: "local-refresh", token_type: "bearer", expires_at: exp, expires_in: 3600, user,
  })).toString("base64url")}`;
  const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
  globalThis.fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname === "/rest/v1/" || url.pathname === "/rest/v1") return json([]);
    if (url.pathname.endsWith("/auth/v1/user")) return json(user);
    if (url.pathname.endsWith("/rpc/fn_viewer_context")) {
      return json({ profile: { id: uid, role: "customer", status: "active" }, permissions: [] });
    }
    throw new Error(`Unexpected upload request: ${url.pathname}`);
  };
  try {
    const { action } = await import("../app/routes/api/upload.ts");
    const args = (request: Request) => ({ request, params: {}, context: {}, url: new URL(request.url), pattern: new URL(request.url).pathname });
    const huge = (await action(args(new Request("http://localhost/api/upload", {
      method: "POST",
      headers: {
        Cookie: cookie,
        "content-type": "application/x-www-form-urlencoded",
        "content-length": "999999999",
      },
      body: "op=bad_op",
    })) as never)) as { data: unknown; init?: { status?: number } };
    assert.equal(huge.init?.status, 413);
    assert.deepEqual(huge.data, { ok: false, reason: "too_large" });

    for (let i = 0; i < 59; i++) {
      const res = (await action(args(new Request("http://localhost/api/upload", {
        method: "POST",
        headers: { Cookie: cookie, "content-type": "application/x-www-form-urlencoded" },
        body: "op=bad_op",
      }))) as never) as { data: unknown; init?: { status?: number } };
      assert.equal(res.init?.status, 400);
    }
    const limited = (await action(args(new Request("http://localhost/api/upload", {
      method: "POST",
      headers: { Cookie: cookie, "content-type": "application/x-www-form-urlencoded" },
      body: "op=bad_op",
    }))) as never) as { data: unknown; init?: { status?: number } };
    assert.equal(limited.init?.status, 429);
    assert.deepEqual(limited.data, { ok: false, reason: "rate_limited" });
  } finally {
    globalThis.fetch = original;
    for (const [key, value] of Object.entries({
      SUPABASE_URL: before.url, SUPABASE_ANON_KEY: before.anon, SUPABASE_SERVICE_ROLE_KEY: before.service,
    })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});
