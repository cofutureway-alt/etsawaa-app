import { test } from "node:test";
import assert from "node:assert/strict";
import { adminRoutePerms, visibleAdminNav } from "../app/features/admin/nav";
import { presignGet } from "../app/lib/backups.server";

const cfg = { account: "acc123", bucket: "etsawaa-backups", keyId: "KEYID", secret: "SECRET" };

test("backups page is admin only: staff never see it, even with every listed permission", () => {
  assert.deepEqual([...adminRoutePerms("backups")], ["*"]);
  const all = visibleAdminNav("staff", ["settings.general", "settings.view", "logs.view", "staff.manage", "vendors.switch"])
    .flatMap((g) => g.items.map((i) => i.path));
  assert.ok(!all.includes("backups"));
  const admin = visibleAdminNav("admin", []).flatMap((g) => g.items.map((i) => i.path));
  assert.ok(admin.includes("backups"));
});

test("download link: 5 minutes, signed, only for backup objects", () => {
  const url = new URL(presignGet(cfg, "full/etsawaa-full-20261216-211737.tar.zst.age", 300, new Date("2026-12-16T21:00:00Z")));
  assert.equal(url.host, "acc123.r2.cloudflarestorage.com");
  assert.equal(url.pathname, "/etsawaa-backups/full/etsawaa-full-20261216-211737.tar.zst.age");
  assert.equal(url.searchParams.get("X-Amz-Expires"), "300");
  assert.equal(url.searchParams.get("X-Amz-Credential"), "KEYID/20261216/auto/s3/aws4_request");
  assert.equal(url.searchParams.get("X-Amz-Date"), "20261216T210000Z");
  assert.match(url.searchParams.get("X-Amz-Signature") ?? "", /^[0-9a-f]{64}$/);
  assert.ok(!url.toString().includes("SECRET"));
  assert.throws(() => presignGet(cfg, "../other-bucket/x"));
  assert.throws(() => presignGet(cfg, "full/a/../../b"));
});
