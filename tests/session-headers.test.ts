/**
 * Static guard for the session-cookie bug this phase fixed: a loader/action
 * that mints cookies via @supabase/ssr MUST forward `headers` on its
 * redirect/data response, or the refresh token rotates and is lost (random
 * sign-outs).
 *
 * The test scans auth routes — the ones that call getUser/verifyOtp/
 * exchangeCodeForSession — and fails if a destructure drops `headers`.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { AUTH_COOKIE_NAME, LEGACY_AUTH_COOKIE_NAME } from "../app/lib/supabase/cookie-name";
import { currentSessionCookies, rememberSessionCookie, sessionCookieMiddleware } from "../app/lib/supabase/session-cookies.server";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const AUTH_DIR = join(ROOT, "app/routes/auth");
const NL = String.fromCharCode(10);

function files(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const p = join(dir, entry);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(p);
  }
  return out;
}

function sessionMinting(): string[] {
  return files(AUTH_DIR).filter((f) =>
    /verifyOtp|exchangeCodeForSession|signInWithPassword|signInWithOAuth/.test(readFileSync(f, "utf8")),
  );
}

test("auth routes that mint sessions destructure headers", () => {
  const offenders: string[] = [];
  for (const file of sessionMinting()) {
    for (const line of readFileSync(file, "utf8").split(NL)) {
      if (!line.includes("createSupabaseServerClient(")) continue;
      const destructure = line.match(/\{([^}]*)\}\s*=\s*createSupabaseServerClient/);
      if (destructure && !(destructure[1] ?? "").includes("headers")) {
        offenders.push(relative(ROOT, file) + ": " + line.trim());
      }
    }
  }
  assert.deepEqual(offenders, [], "these session-minting routes drop Set-Cookie headers:" + NL + offenders.join(NL));
});

test("auth redirects forward headers", () => {
  const offenders: string[] = [];
  for (const file of sessionMinting()) {
    const src = readFileSync(file, "utf8");
    let i = src.indexOf("redirect(");
    while (i !== -1) {
      // Walk to the matching close paren so template `${...}` nested parens
      // don't truncate the call.
      let depth = 0;
      let j = i + "redirect".length;
      for (; j < src.length; j += 1) {
        if (src[j] === "(") depth += 1;
        else if (src[j] === ")") {
          depth -= 1;
          if (depth === 0) break;
        }
      }
      const text = src.slice(i, j + 1);
      const isSessionTarget = /\/auth\/(complete|account|callback)/.test(text);
      if (isSessionTarget && !text.includes("headers")) {
        offenders.push(relative(ROOT, file) + ": " + (text.split(NL)[0] ?? "").trim());
      }
      i = src.indexOf("redirect(", j);
    }
  }
  assert.deepEqual(offenders, [], "auth redirects missing { headers }:" + NL + offenders.join(NL));
});

function sessionRequest(cookie: string, handler: () => Promise<Response>) {
  const request = new Request("https://etsawaa.test/ar", { headers: { Cookie: cookie } });
  return sessionCookieMiddleware({ request }, handler);
}

test("concurrent requests with the same preferences keep session writes private", async () => {
  const preference = "etsawaa_locale=ar";
  const name = AUTH_COOKIE_NAME;
  let finish!: () => void;
  const continueSignIn = new Promise<void>((resolve) => { finish = resolve; });

  const signIn = sessionRequest(preference, async () => {
    rememberSessionCookie({ name, value: "session-a", serialized: `${name}=session-a; Path=/` });
    await continueSignIn;
    assert.deepEqual([...currentSessionCookies()].map(({ value }) => value), ["session-a"]);
    return Response.redirect("https://etsawaa.test/ar/account", 302);
  });

  try {
    const visitor = await sessionRequest(preference, async () => {
      assert.deepEqual([...currentSessionCookies()], []);
      return new Response("public");
    });
    assert.deepEqual(visitor.headers.getSetCookie(), []);
  } finally {
    finish();
  }

  const response = await signIn;
  assert.equal(response.status, 302);
  assert.deepEqual(response.headers.getSetCookie(), [`${name}=session-a; Path=/`]);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual([...currentSessionCookies()], []);
});

test("retired cookie chunks and OAuth verifier expire without deleting a new session", async () => {
  const retired = [LEGACY_AUTH_COOKIE_NAME, `${LEGACY_AUTH_COOKIE_NAME}.0`, `${LEGACY_AUTH_COOKIE_NAME}-code-verifier`];
  const newCookie = `${AUTH_COOKIE_NAME}=new; Path=/`;
  const locale = "etsawaa_locale=ar; Path=/";
  const response = await sessionRequest(retired.map((name) => `${name}=old`).join("; "), async () => {
    rememberSessionCookie({ name: AUTH_COOKIE_NAME, value: "new", serialized: newCookie });
    return new Response(null, {
      headers: [["Set-Cookie", `${AUTH_COOKIE_NAME}=intermediate`], ["Set-Cookie", locale]],
    });
  });
  const cookies = response.headers.getSetCookie();
  assert.deepEqual(cookies.slice(0, 2), [locale, newCookie]);
  assert.deepEqual(cookies.slice(2).map((cookie) => cookie.split("=")[0]), retired);
  assert.ok(cookies.slice(2).every((cookie) => cookie.includes("Max-Age=0") && cookie.includes("HttpOnly")));
});

test("the login cookie name is pinned so a release never signs users out", () => {
  // Changing this signs everyone out. Do not update this test to make a rename pass.
  assert.equal(AUTH_COOKIE_NAME, "sb-suba-auth-v2-token");
});
