import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AD_EVENT_BODY_LIMIT, recordAdRequest } from "../app/features/ads/ad-event.server";
import { safeAdLink } from "../app/features/ads/AdView.tsx";
import { PHOTON_RESPONSE_LIMIT, readJsonLimited } from "../app/components/checkout/MapPin.tsx";
import { renderText } from "../app/lib/messaging/text";
import { BodyTooLargeError } from "../app/lib/body-limit.server";
import { claimReminderSend, REMINDER_ACTOR_LIMIT } from "../app/features/admin/vendor-stores.server";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const uuid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;

test("L1/L2 vendor reminders: per recipient+template dedupe and per-actor cumulative cap", () => {
  const actor = `test-actor-${Date.now()}-${Math.random()}`;
  const recipient = `recipient-${Date.now()}-${Math.random()}`;
  assert.equal(claimReminderSend(actor, recipient, "vendor.reminder_completion"), true);
  assert.equal(claimReminderSend(actor, recipient, "vendor.reminder_completion"), false);
  assert.equal(claimReminderSend(actor, recipient, "vendor.reminder_verification"), true);
  const actor2 = `test-actor-${Date.now()}-${Math.random()}`;
  let allowed = 0;
  for (let i = 0; i < REMINDER_ACTOR_LIMIT; i++) {
    if (claimReminderSend(actor2, `bulk-${actor2}-${i}`, "vendor.reminder_completion")) allowed++;
  }
  assert.equal(allowed, REMINDER_ACTOR_LIMIT);
  assert.equal(claimReminderSend(actor2, `over-${actor2}`, "vendor.reminder_completion"), false);
  const vendorStores = source("../app/features/admin/vendor-stores.server.ts");
  assert.match(vendorStores, /claimReminderSend\(viewer\.user\.id/);
  assert.match(vendorStores, /error: "rate_limited"/);
  assert.doesNotMatch(vendorStores, /force:\s*true/);
});

test("L9/L14 sections action enforces settings.sections and rate limits test emails", () => {
  const sections = source("../app/routes/admin/sections.tsx");
  assert.match(sections, /requirePermission\(viewer, "settings\.sections"\)/);
  assert.match(sections, /rateLimit\(`sections-test-email:\$\{viewer\.user\.id\}`, 5, 60_000\)/);
  const guards = source("../app/lib/auth/guards.ts");
  assert.match(guards, /normalizeGuardPath\(new URL\(request\.url\)\.pathname\)/);
});

test("L10 notify worker no longer forces paused event email templates", () => {
  const worker = source("../app/lib/email/notify-worker.server.ts");
  assert.doesNotMatch(worker, /force:\s*true/);
  assert.match(worker, /sendEmail\(admin, \{ to: person\.email, templateKey: key, locale, variables \}\)/);
});

test("L92 SMS/WhatsApp variables cannot inject new lines; template line breaks stay", () => {
  assert.equal(renderText("أهلاً {{name}}\n{{link}}", { name: "Evil\r\nClick https://x.test", link: "/p/1" }),
    "أهلاً Evil Click https://x.test\n/p/1");
  assert.equal(renderText("a\n{{v}}\nb", { v: "one\ntwo\r\nthree" }), "a\none two three\nb");
  assert.equal(renderText("a\n\n\n\nb", {}), "a\n\nb");
});

test("L86 ad links allow only http(s) or single-slash root-relative paths", () => {
  for (const ok of ["https://etsawaa.com/store/x", "http://example.test", "/ar/store/abc", "/product/x?y=1#z", "/"]) {
    assert.equal(safeAdLink(ok), ok);
  }
  for (const bad of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "vbscript:msgbox(1)", "mailto:a@b.test",
    "//evil.test", "/\\evil.test", "relative/path", "https://exa mple.test", "  ", ""]) {
    assert.equal(safeAdLink(bad), null, bad);
  }
  assert.equal(safeAdLink("  /ar/store/abc  "), "/ar/store/abc");
  const carousel = source("../app/components/catalog/ProductAdCarousel.tsx");
  const adView = source("../app/features/ads/AdView.tsx");
  const vendorAds = source("../app/routes/vendor/ads.tsx");
  assert.match(carousel, /safeAdLink\(b\.link_url\)/);
  assert.match(adView, /href=\{safeAdLink\(href\) \?\? undefined\}/);
  assert.match(vendorAds, /reason: "bad_link"/);
});

test("L87 Photon JSON reader caps streamed and declared response bytes", async () => {
  assert.deepEqual(await readJsonLimited(new Response(JSON.stringify({ features: [{ properties: { street: "x" } }] }))),
    { features: [{ properties: { street: "x" } }] });
  await assert.rejects(readJsonLimited(new Response("x".repeat(PHOTON_RESPONSE_LIMIT + 1))), /response_too_large/);
  const huge = new Response("{}");
  huge.headers.set("content-length", String(PHOTON_RESPONSE_LIMIT + 1));
  await assert.rejects(readJsonLimited(huge), /response_too_large/);
  const mapPin = source("../app/components/checkout/MapPin.tsx");
  assert.match(mapPin, /await readJsonLimited\(res\)/);
});

test("L88/L89 ad-event body is capped before JSON parsing and route returns 413", async () => {
  const recorded: Record<string, unknown>[] = [];
  const admin = {
    from() {
      return { select() { return this; }, eq() { return this; }, maybeSingle: async () => ({ data: null, error: null }) };
    },
    async rpc(_name: string, args: Record<string, unknown>) { recorded.push(args); return { error: null }; },
  } as unknown as SupabaseClient;
  const deps = { admin, client: null, salt: "test-salt", ip: () => "192.0.2.10", limit: () => true };
  const request = (body: string) => new Request("https://example.test/api/ad-event", {
    method: "POST", headers: { "user-agent": "Mozilla/5.0 Chrome/130", origin: "https://example.test" }, body,
  });
  const oversized = JSON.stringify({ id: uuid(30), kind: "view", placement: "home_section", pad: "x".repeat(AD_EVENT_BODY_LIMIT) });
  await assert.rejects(recordAdRequest(request(oversized), deps), (error: unknown) => error instanceof BodyTooLargeError);
  assert.equal(recorded.length, 0);
  const route = source("../app/routes/api/ad-event.ts");
  assert.match(route, /error instanceof BodyTooLargeError\) return tooLarge\(/);
});
