import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { BodyTooLargeError, readBodyLimited } from "../app/lib/body-limit.server";
import { isSingleMailbox } from "../app/lib/email/server";
import { validateContent } from "../app/lib/email/content";
import { EMAIL_CATALOG } from "../app/lib/email/catalog";

const req = (body: BodyInit | null, headers: Record<string, string> = {}) => new Request("http://x/", { method: "POST", body, headers });

test("bounded reader returns small bodies and refuses big ones", async () => {
  assert.equal(await readBodyLimited(req("hello")), "hello");
  await assert.rejects(readBodyLimited(req("x".repeat(200)), 100), BodyTooLargeError);
  await assert.rejects(readBodyLimited(req("x", { "content-length": "999999" }), 100), BodyTooLargeError);
  // no usable Content-Length: the stream itself is cut off
  const stream = new ReadableStream({ start(c) { for (let i = 0; i < 10; i++) c.enqueue(new Uint8Array(50)); c.close(); } });
  await assert.rejects(readBodyLimited(new Request("http://x/", { method: "POST", body: stream, duplex: "half" } as RequestInit), 120), BodyTooLargeError);
});

test("webhook routes read through the bounded reader", () => {
  for (const f of ["kashier", "rasvio", "auth-email"]) {
    const src = readFileSync(`app/routes/api/webhooks/${f}.ts`, "utf8");
    assert.match(src, /readBodyLimited\(request\)/, f);
    assert.doesNotMatch(src, /request\.text\(\)/, f);
  }
});

test("only a single short mailbox is sent to Nodemailer", () => {
  assert.ok(isSingleMailbox("a@b.com"));
  assert.ok(isSingleMailbox("Etsawaa Support <support@etsawaa.com>"));
  assert.ok(!isSingleMailbox("a@b.com,c@d.com"));
  assert.ok(!isSingleMailbox("a@b.com;c@d.com"));
  assert.ok(!isSingleMailbox(`${"a".repeat(250)}@b.com`));
  assert.ok(!isSingleMailbox("a,".repeat(5000)));
  assert.ok(!isSingleMailbox(""));
});

test("auth templates may only link to the exact confirmation url", () => {
  const t = EMAIL_CATALOG.find((x) => x.key === "auth:recovery")!;
  assert.equal(validateContent(t.content, t.variables, t.key).ok, true);
  const bad = { ...t.content, en: { ...t.content.en, buttonUrl: "https://evil.example/?u={{confirmation_url}}" } };
  assert.equal(validateContent(bad, t.variables, t.key).ok, false);
  assert.equal(validateContent(bad, t.variables).ok, true);
  for (const a of EMAIL_CATALOG.filter((x) => x.key.startsWith("auth:"))) assert.equal(validateContent(a.content, a.variables, a.key).ok, true, a.key);
});

test("migration guards auth template links", () => {
  const sql = readFileSync("supabase/migrations/20261218000030_webhooks_email_hardening.sql", "utf8");
  assert.match(sql, /confirmation_url/);
  assert.match(sql, /fn_admin_edit_email_template/);
});
