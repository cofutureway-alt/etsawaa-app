/**
 * LOW-severity hardening for the public contact form:
 * L32/L34 no shared contact:anon bucket when clientKey is null;
 * L33 bounded body + attachments JSON before parsing;
 * L35 bounded phone/email storage;
 * L93 per normalized recipient + template contact_ack quota.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

let contactAction: (args: unknown) => Promise<unknown>;
let originalFetch: typeof globalThis.fetch;
const saved: Record<string, string | undefined> = {};
const ENV_KEYS = [
  "SUPABASE_URL", "SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY",
  "SMTP_SUPPORT_USER", "SMTP_SUPPORT_PASS", "SMTP_NOTIFY_USER", "SMTP_NOTIFY_PASS", "TRUSTED_PROXY_HOPS",
];

before(async () => {
  for (const key of ENV_KEYS) saved[key] = process.env[key];
  process.env.SUPABASE_URL = "http://127.0.0.1:55463";
  process.env.SUPABASE_ANON_KEY = "dummy";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "audit-placeholder";
  delete process.env.SMTP_SUPPORT_USER;
  delete process.env.SMTP_SUPPORT_PASS;
  delete process.env.SMTP_NOTIFY_USER;
  delete process.env.SMTP_NOTIFY_PASS;
  delete process.env.TRUSTED_PROXY_HOPS;
  originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("[]", { headers: { "content-type": "application/json" } });
  contactAction = (await import("../app/routes/contact.tsx")).action as typeof contactAction;
});

after(() => {
  globalThis.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

const BASE = {
  kind: "customer",
  name: "Local Buyer",
  email: "buyer@audit.invalid",
  phone: "",
  topic: "other",
  subject: "Local subject",
  message: "A local contact message",
  attachments: "[]",
};

function request(fields: Record<string, string>, headers: Record<string, string> = {}) {
  const form = new FormData();
  for (const [key, value] of Object.entries({ ...BASE, ...fields })) form.set(key, value);
  return new Request("http://localhost/en/contact", { method: "POST", headers, body: form });
}

type ActionResult = { data?: { ok: boolean; reason?: string }; ok?: boolean; reason?: string };
const bodyOf = (result: unknown) => ((result as ActionResult).data ?? result) as { ok: boolean; reason?: string };

function json(value: unknown) {
  return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
}

/** Mock the admin/DB calls a valid contact submission makes; counts contact_ack log attempts. */
function mockContactBackend() {
  const counts = { ackLogs: 0 };
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    if (url.pathname === "/rest/v1/" || url.pathname === "/rest/v1") return json([]);
    if (url.pathname.endsWith("/settings")) return json([]);
    if (url.pathname.endsWith("/profiles")) return json(null);
    if (url.pathname.endsWith("/contact_messages")) {
      return json(method === "POST" ? { id: "00000000-0000-0000-0000-000000000061" } : {});
    }
    if (url.pathname.endsWith("/email_logs")) {
      if (method === "POST") {
        const row = JSON.parse(String(init?.body ?? "{}")) as { template?: string };
        if (row.template === "contact_ack") counts.ackLogs += 1;
      }
      return json({});
    }
    if (url.pathname.endsWith("/email_templates")) return json(null);
    throw new Error(`Unexpected contact request: ${method} ${url.pathname}`);
  };
  return counts;
}

const args = (req: Request) => ({ request: req, params: { lang: "en" }, context: {}, url: new URL(req.url), pattern: new URL(req.url).pathname });

test("L35 email and phone length are bounded server-side", async () => {
  globalThis.fetch = async () => json([]);
  const longEmail = await contactAction(args(request({ email: `${"a".repeat(250)}@x.co` })));
  assert.deepEqual(bodyOf(longEmail), { ok: false, reason: "email" });
  // valid Egyptian mobile once spaces are stripped, but the raw field is over 20 chars
  const longPhone = await contactAction(args(request({ phone: "0101      2345      678" })));
  assert.deepEqual(bodyOf(longPhone), { ok: false, reason: "phone" });
});

test("L33 oversized attachments JSON and oversized bodies are refused before use", async () => {
  globalThis.fetch = async () => json([]);
  const hugeAttachments = await contactAction(args(request({ attachments: `[${" ".repeat(9000)}]` })));
  assert.deepEqual(bodyOf(hugeAttachments), { ok: false, reason: "files" });
  const hugeBody = await contactAction(args(request({ message: "x".repeat(70_000) })));
  assert.deepEqual(bodyOf(hugeBody), { ok: false, reason: "files" });
});

test("L32/L34 no IP uses the shared guest ceiling instead of a 6-hit contact:anon bucket", async () => {
  mockContactBackend();
  for (let i = 0; i < 7; i++) {
    const res = await contactAction(args(request({ email: `guest${i}@audit.invalid` })));
    assert.deepEqual(bodyOf(res), { ok: true });
  }
});

test("L93 contact_ack is capped per normalized recipient and template", async () => {
  const counts = mockContactBackend();
  const before = counts.ackLogs;
  for (let i = 0; i < 6; i++) {
    const res = await contactAction(args(request({ email: "Quota@Audit.invalid", subject: `Quota subject ${i}` })));
    assert.deepEqual(bodyOf(res), { ok: true });
  }
  // first five acknowledgements were attempted; the sixth was skipped
  assert.equal(counts.ackLogs - before, 5);
});
