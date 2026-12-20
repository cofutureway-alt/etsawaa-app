import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { acceptanceEvidence } from "../app/features/legal/legal.server.ts";
import { MAX_CHART_ROWS, parseChart } from "../app/features/products/size-chart.ts";
import { action as forgotAction } from "../app/routes/auth/forgot.tsx";
import { action as loginAction } from "../app/routes/auth/login.tsx";
import { action as registerAction } from "../app/routes/auth/register.tsx";
import { action as verifyAction } from "../app/routes/auth/verify.tsx";
import { createRobotChallenge } from "../app/lib/robot-check.server.ts";
import { solveRobotChallenge } from "../app/lib/robot-check.ts";
import { forgetRasvioSecrets } from "../app/lib/messaging/rasvio.server.ts";

const ENV = {
  SUPABASE_URL: "http://127.0.0.1:9",
  SUPABASE_ANON_KEY: "fixture-anon",
  SUPABASE_SERVICE_ROLE_KEY: "fixture-service",
  SUPABASE_INTERNAL_URL: "",
  RASVIO_API_KEY: "",
  RASVIO_WEBHOOK_SECRET: "",
};

function setEnv(t: { after(fn: () => void): void }, values: Record<string, string | undefined>) {
  for (const [key, value] of Object.entries(values)) {
    const before = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
    t.after(() => {
      if (before === undefined) delete process.env[key];
      else process.env[key] = before;
    });
  }
}

function uniqueEmail(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@example.invalid`;
}

function uniquePhone() {
  return `+2010${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
}

function readSource(path: string) {
  return readFileSync(new URL(path, import.meta.url), "utf8");
}

test("L5: legal acceptance evidence ignores forged X-Forwarded-For without a trusted proxy", (t) => {
  setEnv(t, { TRUSTED_PROXY_HOPS: undefined });
  const forged = new Request("http://x/", { headers: { "x-forwarded-for": "1.2.3.4", "x-real-ip": "9.9.9.9" } });
  assert.equal(acceptanceEvidence(forged).ip, null);
  t.after(() => { delete process.env.TRUSTED_PROXY_HOPS; });
  process.env.TRUSTED_PROXY_HOPS = "1";
  const proxied = new Request("http://x/", { headers: { "x-forwarded-for": "1.2.3.4, 203.0.113.7" } });
  assert.equal(acceptanceEvidence(proxied).ip, "203.0.113.7");
});

test("L8: parseChart caps rows before scanning attacker-sized charts", () => {
  const backing = Array.from({ length: 100_000 }, () => ({ size: "M", values: {} }));
  const rows = new Proxy(backing, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && /^(0|[1-9]\d*)$/.test(prop) && Number(prop) >= MAX_CHART_ROWS) {
        throw new Error("scanned past the row cap");
      }
      return Reflect.get(target, prop, receiver);
    },
  });
  const chart = parseChart({ garment: "top", rows });
  assert.equal(chart?.rows.length, MAX_CHART_ROWS);
});

test("L7/L8/L12/L22/L28: snapshot, save cap, re-auth limiter, complete oracle and Google unlink guards", () => {
  const wizard = readSource("../app/features/products/components/product-wizard.tsx");
  assert.ok(wizard.includes("const snapKey = (uid: string) => `etsawaa:product-wizard:v3:${uid}`"));
  assert.ok(wizard.includes("if (snap.uid !== uid) return null;"));
  assert.ok(wizard.includes("MAX_CHART_ROWS"));
  const profile = readSource("../app/routes/account/profile.tsx");
  assert.ok(profile.includes("rateLimit(`profile-pw:${viewer.user.id}`, 5, 15 * 60_000)"));
  assert.ok(profile.includes('export { privateHeaders as headers } from "~/lib/auth/private-headers"'));
  const complete = readSource("../app/routes/auth/complete.tsx");
  assert.ok(complete.includes("rateLimit(`complete-profile:${viewer.user.id}`, 10, 15 * 60_000)"));
  assert.equal(/fieldErrors: \{ phone: "phone:taken" \}/.test(complete), false);
  const google = readSource("../app/routes/auth/google-callback.tsx");
  const linkStart = google.indexOf('url.searchParams.get("link") === "1"');
  const linkBranch = google.slice(linkStart, google.indexOf("// User canceled", linkStart));
  assert.ok(linkBranch.includes("if (!code) return redirect"));
  assert.ok(linkBranch.indexOf("if (!code)") < linkBranch.indexOf("unlinkIdentity"));
});

test("L23/L25/L26: reset-code attempts share one account budget across email/phone and ignore IP-less anon buckets", async (t) => {
  setEnv(t, { ...ENV, TRUSTED_PROXY_HOPS: undefined, SITE_URL: undefined });
  forgetRasvioSecrets();
  t.after(forgetRasvioSecrets);
  const account = uniqueEmail("reset-code");
  const phone = uniquePhone();
  let verifyCalls = 0;
  let lookups = 0;
  const verifiedEmails: string[] = [];
  t.mock.method(globalThis, "fetch", (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.endsWith("/fn_resolve_email_from_phone")) {
      lookups += 1;
      return Promise.resolve(Response.json(account));
    }
    if (url.pathname === "/auth/v1/verify") {
      verifyCalls += 1;
      const body = JSON.parse(String(init?.body ?? "{}")) as { email?: string };
      if (body.email) verifiedEmails.push(body.email.toLowerCase());
      return Promise.resolve(Response.json({ code: 400, error_code: "invalid_grant", msg: "Token has expired or is invalid" }, { status: 400 }));
    }
    return Promise.resolve(Response.json(null));
  });
  const url = new URL("http://127.0.0.1/en/auth/forgot");
  const post = (identifier: string) => forgotAction({
    request: new Request(url, {
      method: "POST",
      headers: { Origin: url.origin },
      body: new URLSearchParams({
        intent: "reset_code", identifier, token: "000000",
        password: "Test1234", confirmPassword: "Test1234",
      }),
    }),
    url, pattern: "/:lang/auth/forgot", params: { lang: "en" }, context: {},
  } as never);
  for (let i = 0; i < 6; i++) {
    const response = await post(account.toUpperCase());
    assert.equal((response as { data: { formError?: string } }).data.formError, "bad_code");
  }
  for (let i = 0; i < 4; i++) {
    const response = await post(phone);
    assert.equal((response as { data: { formError?: string } }).data.formError, "bad_code");
  }
  const blocked = await post(phone) as { data: { formError?: string }; init?: { status?: number } };
  assert.equal(blocked.init?.status, 429);
  assert.equal(blocked.data.formError, "code_tries");
  assert.equal(verifyCalls, 10);
  assert.equal(lookups, 5); // the 11th phone attempt resolves the account before the account cap rejects it
  assert.ok(verifiedEmails.every((email) => email === account.toLowerCase()));
});

test("L24/L25: reset-send per-account quota is soft and shared across phone/email aliases", async (t) => {
  setEnv(t, { ...ENV, TRUSTED_PROXY_HOPS: undefined, SITE_URL: undefined });
  forgetRasvioSecrets();
  t.after(forgetRasvioSecrets);
  const account = uniqueEmail("reset-send");
  const phone = uniquePhone();
  let lookups = 0;
  let emails = 0;
  t.mock.method(globalThis, "fetch", (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.endsWith("/fn_resolve_email_from_phone")) {
      lookups += 1;
      return Promise.resolve(Response.json(account));
    }
    if (url.pathname === "/auth/v1/recover") {
      emails += 1;
      return Promise.resolve(Response.json({}));
    }
    return Promise.resolve(Response.json(null));
  });
  const url = new URL("http://127.0.0.1/en/auth/forgot");
  const send = async (identifier: string) => forgotAction({
    request: new Request(url, {
      method: "POST",
      headers: { Origin: url.origin },
      body: new URLSearchParams({ identifier, robot: (await solveRobotChallenge(createRobotChallenge())) ?? "" }),
    }),
    url, pattern: "/:lang/auth/forgot", params: { lang: "en" }, context: {},
  } as never);
  const expected = { ok: true, identifier: phone, via: "email" };
  for (let i = 0; i < 4; i++) {
    assert.deepEqual((await send(phone) as { data: unknown }).data, expected);
  }
  assert.equal(emails, 3);
  assert.equal(lookups, 3); // 4th request is suppressed before the account lookup
  const viaEmail = await send(account) as { data: unknown };
  assert.deepEqual(viaEmail.data, { ok: true, identifier: account, via: "email" });
  assert.equal(emails, 3); // shared account quota is used up
});

test("L29: login failure budget is keyed on the resolved account email across email/phone aliases", async (t) => {
  setEnv(t, { ...ENV, TRUSTED_PROXY_HOPS: "1", SITE_URL: undefined });
  forgetRasvioSecrets();
  t.after(forgetRasvioSecrets);
  const account = uniqueEmail("login-alias");
  const phone = uniquePhone();
  const ip = "203.0.113.71";
  let signIns = 0;
  let lookups = 0;
  t.mock.method(globalThis, "fetch", (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname.endsWith("/fn_resolve_email_from_phone")) {
      lookups += 1;
      return Promise.resolve(Response.json(account));
    }
    if (url.pathname === "/auth/v1/token") {
      signIns += 1;
      return Promise.resolve(Response.json({ code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }, { status: 400 }));
    }
    return Promise.resolve(Response.json(null));
  });
  const url = new URL("http://127.0.0.1/en/auth/login");
  const login = (identifier: string) => loginAction({
    request: new Request(url, {
      method: "POST",
      headers: { Origin: url.origin, "x-forwarded-for": ip },
      body: new URLSearchParams({ identifier, password: "Wrong1234" }),
    }),
    url, pattern: "/:lang/auth/login", params: { lang: "en" }, context: {},
  } as never);
  for (let i = 0; i < 10; i++) {
    const response = await login(account) as { data: { ok?: boolean; formError?: string } };
    assert.equal(response.data.ok, false);
    assert.equal(response.data.formError, "invalid");
  }
  const blocked = await login(phone) as { data: { formError?: string }; init?: { status?: number } };
  assert.equal(blocked.init?.status, 429);
  assert.equal(blocked.data.formError, "rate_limited");
  assert.equal(signIns, 10);
  assert.equal(lookups, 1);
});

test("L96: Email-not-confirmed login resend shares the verify resend caps", async (t) => {
  setEnv(t, { ...ENV, TRUSTED_PROXY_HOPS: "1", SITE_URL: undefined });
  forgetRasvioSecrets();
  t.after(forgetRasvioSecrets);
  const email = uniqueEmail("unconfirmed");
  const ip = "203.0.113.72";
  let signIns = 0;
  let resends = 0;
  t.mock.method(globalThis, "fetch", (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname === "/auth/v1/token") {
      signIns += 1;
      return Promise.resolve(Response.json({ code: 400, error_code: "email_not_confirmed", msg: "Email not confirmed" }, { status: 400 }));
    }
    if (url.pathname === "/auth/v1/resend") {
      resends += 1;
      return Promise.resolve(Response.json({}));
    }
    return Promise.resolve(Response.json(null));
  });
  const url = new URL("http://127.0.0.1/en/auth/login");
  const login = () => loginAction({
    request: new Request(url, {
      method: "POST",
      headers: { Origin: url.origin, "x-forwarded-for": ip },
      body: new URLSearchParams({ identifier: email, password: "Test1234" }),
    }),
    url, pattern: "/:lang/auth/login", params: { lang: "en" }, context: {},
  } as never);
  for (let i = 0; i < 3; i++) {
    await assert.rejects(login, (response) => response instanceof Response && response.status === 302);
  }
  const limited = await login() as { data: { formError?: string }; init?: { status?: number } };
  assert.equal(limited.init?.status, 429);
  assert.equal(limited.data.formError, "resend_limited");
  assert.equal(signIns, 4);
  assert.equal(resends, 3);
});

test("L97: verify resend replies uniformly and keeps the app resend cap", async (t) => {
  setEnv(t, { ...ENV, TRUSTED_PROXY_HOPS: undefined, SITE_URL: undefined });
  forgetRasvioSecrets();
  t.after(forgetRasvioSecrets);
  const email = uniqueEmail("verify-resend");
  let resends = 0;
  t.mock.method(globalThis, "fetch", (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname === "/auth/v1/resend") {
      resends += 1;
      // First call fails like GoTrue does for an unknown address; the public reply must not differ.
      return Promise.resolve(resends === 1
        ? Response.json({ code: 400, error_code: "user_not_found", msg: "User not found" }, { status: 400 })
        : Response.json({}));
    }
    return Promise.resolve(Response.json(null));
  });
  const url = new URL("http://127.0.0.1/en/auth/verify");
  const resend = () => verifyAction({
    request: new Request(url, {
      method: "POST",
      headers: { Origin: url.origin },
      body: new URLSearchParams({ intent: "resend", email }),
    }),
    url, pattern: "/:lang/auth/verify", params: { lang: "en" }, context: {},
  } as never);
  const first = await resend() as { data: unknown };
  const second = await resend() as { data: unknown };
  assert.deepEqual(first.data, { ok: true });
  assert.deepEqual(second.data, { ok: true });
  await resend();
  const limited = await resend() as { data: unknown };
  assert.deepEqual(limited.data, { ok: false, reason: "rate_limited" });
  assert.equal(resends, 3);
});

test("L30/L31: register returns the same public response for existing and unused emails", async (t) => {
  setEnv(t, { ...ENV, TRUSTED_PROXY_HOPS: undefined, SITE_URL: undefined });
  forgetRasvioSecrets();
  t.after(forgetRasvioSecrets);
  const terms = {
    id: "terms-1", kind: "terms", version: "v1", title_ar: "الشروط", title_en: "Terms",
    body: "body", content_hash: "hash", effective_at: "2026-01-01T00:00:00Z", is_current: true, notes: null,
  };
  let mode: "new" | "error" | "empty" = "new";
  t.mock.method(globalThis, "fetch", (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.pathname === "/rest/v1/legal_documents") return Promise.resolve(Response.json(terms));
    if (url.pathname.endsWith("/rpc/fn_signup_phone_taken")) return Promise.resolve(Response.json(false));
    if (url.pathname === "/auth/v1/signup") {
      if (mode === "error") {
        return Promise.resolve(Response.json({ code: 422, error_code: "user_already_exists", msg: "User already registered" }, { status: 422 }));
      }
      const identities = mode === "empty" ? [] : [{ id: "ident-1", provider: "email", user_id: "user-1" }];
      return Promise.resolve(Response.json({
        user: { id: "00000000-0000-4000-8000-000000000001", email: "x@example.invalid", identities, app_metadata: {}, user_metadata: {} },
        session: null,
      }));
    }
    return Promise.resolve(Response.json(null));
  });
  const url = new URL("http://127.0.0.1/en/auth/register");
  const register = async (prefix: string) => {
    const email = uniqueEmail(prefix);
    const raw = await registerAction({
      request: new Request(url, {
        method: "POST",
        headers: { Origin: url.origin },
        body: new URLSearchParams({
          firstName: "Ahmed", lastName: "Ali", email, phone: uniquePhone(),
          password: "Test1234", confirmPassword: "Test1234", terms: "on", terms_version: "v1",
        }),
      }),
      url, pattern: "/:lang/auth/register", params: { lang: "en" }, context: {},
    } as never);
    const payload = (raw as { data?: { ok?: boolean; redirectTo?: string; formError?: string } }).data
      ?? (raw as { ok?: boolean; redirectTo?: string; formError?: string });
    const result = { data: payload };
    return { email, result };
  };
  mode = "new";
  const fresh = await register("reg-new");
  const normalize = (redirect?: string) => (redirect ?? "").replace(/sent=\d+/, "sent=T");
  assert.equal(fresh.result.data.ok, true);
  mode = "error";
  const failed = await register("reg-existing");
  assert.equal(failed.result.data.ok, true);
  assert.equal(normalize(failed.result.data.redirectTo), normalize(fresh.result.data.redirectTo).replace(fresh.email, failed.email).replace(encodeURIComponent(fresh.email), encodeURIComponent(failed.email)));
  mode = "empty";
  const empty = await register("reg-empty");
  assert.equal(empty.result.data.ok, true);
  assert.ok((empty.result.data.redirectTo ?? "").includes(`/auth/verify?email=${encodeURIComponent(empty.email)}&sent=`));
});
