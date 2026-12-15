import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isSafePersonName } from "../app/lib/person-name.ts";
import { registerSchema } from "../app/features/auth/schemas.ts";

describe("isSafePersonName", () => {
  it("accepts real names", () => {
    for (const n of ["محمد أحمد", "Anne-Marie O'Neil", "Jr. (Sam)", "عبد الله، الثاني", "Ali 2"]) assert.equal(isSafePersonName(n), true, n);
  });
  it("refuses markup, links and hidden characters", () => {
    for (const n of [
      `'"><script src=https://xss.report/c/x></script>`, "a<b", "{{7*7}}", "x onerror=1",
      "javascript:alert(1)", "http://evil.test", "name\u202Eabc", "a/b", "＜script＞",
    ]) assert.equal(isSafePersonName(n), false, n);
  });
  it("is enforced by the signup schema", () => {
    const r = registerSchema.safeParse({ firstName: "<img src=x>", lastName: "Ali", email: "a@b.co", phone: "01012345678", password: "abc12345678", confirmPassword: "abc12345678", terms: true });
    assert.equal(r.success, false);
    if (!r.success) assert.ok(r.error.issues.some((i) => i.message === "name:invalid"));
  });
});
