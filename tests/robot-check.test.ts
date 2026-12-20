import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sha256Short, solveRobotChallenge } from "../app/lib/robot-check.ts";
import { createRobotChallenge, verifyRobotCheck } from "../app/lib/robot-check.server.ts";
import { action as forgotAction } from "../app/routes/auth/forgot.tsx";

test("sha256Short matches node for every length it accepts", () => {
  for (let n = 0; n <= 55; n++) {
    const text = "aZ09-.".repeat(10).slice(0, n);
    assert.equal(sha256Short(text), createHash("sha256").update(text).digest("hex"));
  }
  assert.throws(() => sha256Short("x".repeat(56)), RangeError);
});

test("a solved check works once and cannot be altered or used late", async () => {
  const token = (await solveRobotChallenge(createRobotChallenge()))!;
  const [salt, n, sig] = token.split(".") as [string, string, string];
  assert.equal(verifyRobotCheck(`${salt}.${Number(n) + 1}.${sig}`), false);
  assert.equal(verifyRobotCheck(`${salt}.${n}.${"0".repeat(64)}`), false);
  assert.equal(verifyRobotCheck(token, Date.now() + 16 * 60_000), false);
  assert.equal(verifyRobotCheck(token), true);
  assert.equal(verifyRobotCheck(token), false);
  assert.equal(verifyRobotCheck(""), false);
});

test("forgot password sends nothing without a solved check", async (t) => {
  const env = { SUPABASE_URL: "http://127.0.0.1:9", SUPABASE_ANON_KEY: "fixture-anon" };
  for (const [key, value] of Object.entries(env)) {
    const before = process.env[key];
    process.env[key] = value;
    t.after(() => { if (before === undefined) delete process.env[key]; else process.env[key] = before; });
  }
  const fetch = t.mock.method(globalThis, "fetch", () => Promise.resolve(Response.json(null)));
  const url = new URL("http://127.0.0.1/en/auth/forgot");
  const response = await forgotAction({
    request: new Request(url, { method: "POST", headers: { Origin: url.origin }, body: new URLSearchParams({ identifier: "someone@example.invalid" }) }),
    url, pattern: "/:lang/auth/forgot", params: { lang: "en" }, context: {},
  } as never) as { data: { formError?: string }; init?: { status?: number } };
  assert.equal(response.init?.status, 400);
  assert.equal(response.data.formError, "robot");
  assert.equal(fetch.mock.callCount(), 0);
});
