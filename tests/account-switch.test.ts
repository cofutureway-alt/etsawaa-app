/**
 * Switch into a merchant account: the refusal cases of the app server.
 * (The database's own refusals are in supabase/tests/account_switch.sql.)
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createHmac } from "node:crypto";

process.env.SUPABASE_URL = "http://db.test";
process.env.SUPABASE_ANON_KEY = "anon";
process.env.SUPABASE_JWT_SECRET = "test-secret-test-secret-test-secret";

const {
  SWITCH_COOKIE, inSwitchScope, mintMerchantToken, readSwitchCookie, switchBlockedTarget, switchCookie, switchedFetch,
} = await import("../app/lib/account-switch.server");

const value = { id: "switch-1", staff: "staff-1", merchant: "merchant-1", session: "session-1", name_ar: "متجر", name_en: "Store" };
const request = (path: string, init: RequestInit & { cookie?: string; referer?: string } = {}) =>
  new Request(`http://site.test${path}`, {
    ...init,
    headers: { ...(init.cookie ? { Cookie: init.cookie } : {}), ...(init.referer ? { Referer: init.referer } : {}) },
  });
const pair = () => switchCookie(value)!.split(";")[0]!;
const claimsOf = (token: string) => JSON.parse(Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"));
const sign = (claims: object) => {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const body = `${part({ alg: "HS256" })}.${part(claims)}`;
  return `${body}.${createHmac("sha256", process.env.SUPABASE_JWT_SECRET!).update(body).digest("base64url")}`;
};
const staffToken = (sub = value.staff, session = value.session) =>
  sign({ sub, session_id: session, role: "authenticated", aud: "authenticated", exp: Math.floor(Date.now() / 1000) + 600 });

test("the cookie is httpOnly and reads back only when untouched", () => {
  assert.match(switchCookie(value)!, /HttpOnly/i);
  assert.deepEqual(readSwitchCookie(request("/ar", { cookie: pair() })), value);
  const [name, raw] = pair().split("=") as [string, string];
  const [, signature] = decodeURIComponent(raw).split(".") as [string, string];
  const forged = Buffer.from(JSON.stringify({ ...value, merchant: "someone-else" })).toString("base64url");
  assert.equal(readSwitchCookie(request("/ar", { cookie: `${name}=${forged}.${signature}` })), null);
  assert.equal(readSwitchCookie(request("/ar", { cookie: `${SWITCH_COOKIE}=abc` })), null);
});

test("the merchant token carries the staff member and is short lived", () => {
  const c = claimsOf(mintMerchantToken(value, 1000));
  assert.equal(c.sub, "merchant-1");
  assert.equal(c.switch_staff, "staff-1");
  assert.equal(c.switch_id, "switch-1");
  // not a real Auth session, so GoTrue refuses the token
  assert.equal(c.session_id, "switch-1");
  assert.equal(c.exp - c.iat, 60);
});

test("only the vendor panel and its own API calls are switched", () => {
  assert.equal(inSwitchScope(request("/ar/vendor")), true);
  assert.equal(inSwitchScope(request("/ar/vendor.data")), true);
  assert.equal(inSwitchScope(request("/en/vendor/products")), true);
  for (const path of ["/ar", "/ar/admin/vendors", "/ar/account/wallet", "/ar/checkout", "/ar/vendors", "/api/cart", "/api/account-switch", "/ar/legal/accept"]) {
    assert.equal(inSwitchScope(request(path, { referer: "http://site.test/ar/vendor" })), false, path);
  }
  assert.equal(inSwitchScope(request("/api/media-library", { referer: "http://site.test/ar/vendor/media" })), true);
  assert.equal(inSwitchScope(request("/api/media-library", { referer: "http://site.test/ar/admin/media" })), false);
  assert.equal(inSwitchScope(request("/api/media-library")), false);
});

test("money, identity and signature forms are refused while switched", () => {
  for (const page of ["wallet", "ads", "services", "packaging", "packaging/orders/P-1", "agreement"]) {
    assert.equal(switchBlockedTarget(request(`/ar/vendor/${page}.data`, { method: "POST" })), `/ar/vendor/${page.split("/")[0]}?switch=blocked`);
    assert.equal(switchBlockedTarget(request(`/ar/vendor/${page}`)), null, "reading stays allowed");
  }
  assert.equal(switchBlockedTarget(request("/ar/vendor/verification")), "/ar/vendor?switch=blocked");
  assert.equal(switchBlockedTarget(request("/ar/vendor/onboarding", { method: "POST" })), "/ar/vendor?switch=blocked");
  assert.equal(switchBlockedTarget(request("/ar/vendor/products/new", { method: "POST" })), null);
});

test("switched calls use the merchant token and never fall back to the staff one", async () => {
  const sent: string[] = [];
  const f = switchedFetch(value, async (_input, init) => {
    sent.push(new Headers(init?.headers).get("authorization") ?? "");
    return new Response("{}");
  });
  const call = (url: string, token: string, method = "GET") => f(url, { method, headers: { authorization: `Bearer ${token}` } });

  await call("http://db.test/rest/v1/products", staffToken());
  assert.equal(claimsOf(sent[0]!.slice(7)).sub, "merchant-1");

  for (const bad of ["anon", staffToken("another-user"), staffToken(value.staff, "another-session")]) {
    await assert.rejects(call("http://db.test/rest/v1/products", bad), /switch_identity_mismatch/);
  }
  await assert.rejects(call("http://db.test/auth/v1/user", staffToken(), "PUT"), /switch_blocked/);
  assert.equal(sent.length, 1);
});

test("letter case and percent-encoding do not get around the closed pages", () => {
  for (const path of ["/ar/vendor/Ads", "/AR/Vendor/ads", "/ar/vendor/%61ds", "/ar//vendor/ads"]) {
    assert.equal(switchBlockedTarget(request(path, { method: "POST" })), "/ar/vendor/ads?switch=blocked", path);
  }
  assert.equal(inSwitchScope(request("/ar/v%65ndor/wallet")), true);
});

test("the merchant token is only ever sent to the database and storage", async () => {
  const f = switchedFetch(value, async () => new Response("{}"));
  for (const path of ["/functions/v1/x", "/graphql/v1"]) {
    await assert.rejects(f(`http://db.test${path}`, { headers: { authorization: `Bearer ${staffToken()}` } }), /switch_blocked/);
  }
});

test("switched storage requests to the documents bucket are refused", async () => {
  const { isDocumentsStorageRequest } = await import("../app/lib/account-switch.server");
  for (const p of ["/storage/v1/object/documents/u/1.pdf", "/storage/v1/object/sign/documents/u/1.pdf", "/storage/v1/object/sign/documents",
    "/storage/v1/object/authenticated/Documents/x", "/storage/v1/object/list/documents", "/storage/v1/object/upload/sign/documents/x",
    "/storage/v1/object/list-v2/documents", "/storage/v1/render/image/authenticated/documents/x", "/storage/v1/render/image/public/documents/x",
    "/storage/v1/cdn/documents/x", "/storage/v1/bucket/documents", "/storage/v1/object/%64ocuments/x"]) assert.equal(isDocumentsStorageRequest(p), true, p);
  assert.equal(isDocumentsStorageRequest("/storage/v1/object/move", JSON.stringify({ bucketId: "documents" })), true);
  assert.equal(isDocumentsStorageRequest("/storage/v1/object/copy", new URLSearchParams({ destinationBucket: "documents" })), true);
  for (const p of ["/storage/v1/object/vendor-media/documents/x", "/storage/v1/object/sign/product-images/a.png",
    "/storage/v1/render/image/authenticated/vendor-media/documents/x", "/storage/v1/bucket/vendor-media"]) assert.equal(isDocumentsStorageRequest(p), false, p);
  assert.equal(isDocumentsStorageRequest("/storage/v1/object/move", JSON.stringify({ bucketId: "vendor-media" })), false);
});

test("switchedFetch blocks documents storage and keeps the merchant token on other storage", async () => {
  let calls = 0;
  const f = switchedFetch(value, async (_input, init) => {
    calls++;
    const auth = new Headers(init?.headers).get("authorization") ?? "";
    assert.equal(claimsOf(auth.slice(7)).sub, "merchant-1");
    return new Response("{}");
  });
  const headers = { authorization: `Bearer ${staffToken()}` };
  for (const path of ["/storage/v1/object/documents/u/1.pdf", "/storage/v1/object/sign/documents/u/1.pdf",
    "/storage/v1/object/list-v2/documents", "/storage/v1/render/image/authenticated/documents/u/1.pdf",
    "/storage/v1/object/move", "/storage/v1/object/copy"]) {
    const body = path.endsWith("/move") || path.endsWith("/copy")
      ? JSON.stringify({ bucketId: "vendor-media", destinationBucket: "documents" }) : undefined;
    await assert.rejects(f(`http://db.test${path}`, { method: "POST", headers, body }), /switch_blocked/, path);
  }
  assert.equal(calls, 0);
  await f("http://db.test/storage/v1/object/vendor-media/a.png", { headers });
  assert.equal(calls, 1);
});
