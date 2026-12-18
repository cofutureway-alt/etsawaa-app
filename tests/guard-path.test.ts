import assert from "node:assert/strict";
import test from "node:test";
import { normalizeGuardPath } from "../app/lib/auth/guards";
import { adminRoutePerms } from "../app/features/admin/nav";

test("admin gate path ignores case, %-escapes and doubled slashes", () => {
  assert.equal(normalizeGuardPath("/ar/ADMIN/Roles"), "/ar/admin/roles");
  assert.equal(normalizeGuardPath("/en/%61dmin/roles"), "/en/admin/roles");
  assert.equal(normalizeGuardPath("/en/admin//roles"), "/en/admin/roles");
  assert.equal(normalizeGuardPath("/en/admin/%E0%A4%A"), "/en/admin/%e0%a4%a");
  const sub = normalizeGuardPath("/ar/AdMiN/Backups").slice("/ar/admin".length);
  assert.deepEqual(adminRoutePerms(sub), ["*"]);
});
