import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { reserveLoginAttempt } from "../app/lib/auth/login-throttle.server.ts";
import { refundHit, isRateLimited } from "../app/lib/rate-limit.server.ts";
import { checkSignupPhone } from "../app/features/auth/signup-phone.server.ts";
import { requirePanelAccess } from "../app/lib/auth/guards.ts";
import { privateHeaders } from "../app/lib/auth/private-headers.ts";
import { supabaseFetch } from "../app/lib/supabase/fetch.server.ts";
import { sameOriginRequest } from "../app/lib/locale-preference.server.ts";
import reactRouterConfig from "../react-router.config.ts";

test("refundHit gives one hit back", () => {
  const key = `r:${Math.random()}`;
  for (let i = 0; i < 2; i++) reserveLoginAttempt(key, null);
  refundHit("never-used");
  assert.equal(isRateLimited("never-used", 1), false);
});

test("login attempts are reserved before the check finishes: a burst cannot exceed the cap", () => {
  const id = `u${Math.random()}@x.test`;
  const ip = "203.0.113.5";
  const results = Array.from({ length: 15 }, () => reserveLoginAttempt(id, ip).allowed);
  assert.equal(results.filter(Boolean).length, 10);
});

test("a successful sign-in refunds its reserved attempt", () => {
  const id = `ok${Math.random()}@x.test`;
  const ip = "203.0.113.6";
  for (let i = 0; i < 30; i++) {
    const r = reserveLoginAttempt(id, ip);
    assert.equal(r.allowed, true);
    r.refund();
    r.refund(); // double refund is harmless
  }
});

test("another client's failures cannot lock the owner out of the account", () => {
  const id = `victim${Math.random()}@x.test`;
  for (let i = 0; i < 20; i++) reserveLoginAttempt(id, "198.51.100.1");
  assert.equal(reserveLoginAttempt(id, "198.51.100.1").allowed, false);
  assert.equal(reserveLoginAttempt(id, "192.0.2.77").allowed, true);
});

test("account-only cap is much higher and still stops distributed guessing", () => {
  const id = `dist${Math.random()}@x.test`;
  let allowed = 0;
  for (let i = 0; i < 80; i++) if (reserveLoginAttempt(id, `10.1.${i >> 8}.${i & 255}`).allowed) allowed += 1;
  assert.equal(allowed, 50);
});

test("signup phone: no trusted IP skips the per-IP limiter but keeps the per-phone limit", async () => {
  const keys: string[] = [];
  const limit = (key: string) => { keys.push(key); return true; };
  const res = await checkSignupPhone(new Request("http://x/"), "+201000000000", null, limit, () => null);
  assert.equal(res, "unavailable");
  assert.deepEqual(keys, ["signup-phone-number:+201000000000"]);
});

test("panel mutations from another origin are rejected before any lookup", async () => {
  process.env.SITE_URL = "https://etsawaa.com";
  const client = {} as never;
  const bad = new Request("http://etsawaa.com/ar/admin/settings", { method: "POST", headers: { origin: "https://evil.etsawaa.com" } });
  await assert.rejects(requirePanelAccess(client, "ar", "admin", bad), (e) => e instanceof Response && e.status === 403);
  const crossSite = new Request("http://etsawaa.com/ar/admin/settings", { method: "POST", headers: { origin: "https://etsawaa.com", "sec-fetch-site": "cross-site" } });
  await assert.rejects(requirePanelAccess(client, "ar", "admin", crossSite), (e) => e instanceof Response && e.status === 403);
});

test("production setup (https origin behind http proxy) passes sameOriginRequest", () => {
  process.env.SITE_URL = "https://etsawaa.com";
  assert.equal(sameOriginRequest(new Request("http://etsawaa.com/x", { method: "POST", headers: { origin: "https://etsawaa.com" } })), true);
});

test("www is not a trusted action origin", () => {
  assert.deepEqual(reactRouterConfig.allowedActionOrigins, ["etsawaa.com"]);
});

test("a refresh response is shared only while in flight, never replayed after it settles", async () => {
  const realFetch = globalThis.fetch;
  let calls = 0;
  let release!: (response: Response) => void;
  globalThis.fetch = (() => {
    calls += 1;
    if (calls === 1) return new Promise<Response>((resolve) => { release = resolve; });
    return Promise.resolve(new Response("{\"second\":true}", { status: 200 }));
  }) as unknown as typeof fetch;
  try {
    const url = "https://example.supabase.co/auth/v1/token?grant_type=refresh_token";
    const init = { method: "POST", body: JSON.stringify({ refresh_token: `old-${Math.random()}` }) };
    const first = supabaseFetch(url, init);
    const shared = supabaseFetch(url, init);
    release(new Response("{\"first\":true}", { status: 200 }));
    const [a, b] = await Promise.all([first, shared]);
    assert.equal(calls, 1);
    assert.equal(await a.text(), "{\"first\":true}");
    assert.equal(await b.text(), "{\"first\":true}");
    const later = await supabaseFetch(url, init);
    assert.equal(calls, 2);
    assert.equal(await later.text(), "{\"second\":true}");
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("account responses are private and keep the parent headers", () => {
  const headers = privateHeaders({ parentHeaders: new Headers({ "Set-Cookie": "sb=1" }) });
  assert.equal(headers.get("Cache-Control"), "private, no-store");
  assert.equal(headers.get("Set-Cookie"), "sb=1");
});

test("verification GET only shows the confirm button; reset signs other sessions out", () => {
  const verify = readFileSync(new URL("../app/routes/auth/verify.tsx", import.meta.url), "utf8");
  const loader = verify.slice(verify.indexOf("export async function loader"), verify.indexOf("type VerifyActionData"));
  assert.equal(/verifyOtp\(/.test(loader), false);
  assert.ok(verify.includes('"confirm_link"'));
  const forgot = readFileSync(new URL("../app/routes/auth/forgot.tsx", import.meta.url), "utf8");
  assert.ok((forgot.match(/signOut\(\{ scope: "others" \}\)/g) ?? []).length >= 2);
  assert.ok(forgot.includes('process.env.NODE_ENV === "production" ? null'));
});
