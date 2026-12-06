import { test } from "node:test";
import assert from "node:assert/strict";
import { codeDigits, formatCooldown, resendSecondsLeft } from "../app/features/auth/otp.ts";

test("resend cooldown counts down from 60s and never goes negative", () => {
  const start = 1_000_000;
  assert.equal(resendSecondsLeft(start, start), 60);
  assert.equal(resendSecondsLeft(start, start + 1_000), 59);
  assert.equal(resendSecondsLeft(start, start + 59_999), 1);
  assert.equal(resendSecondsLeft(start, start + 60_000), 0);
  assert.equal(resendSecondsLeft(start, start + 600_000), 0);
});

test("cooldown formats as m:ss (design reference countdown style)", () => {
  assert.equal(formatCooldown(0), "0:00");
  assert.equal(formatCooldown(42), "0:42");
  assert.equal(formatCooldown(60), "1:00");
  assert.equal(formatCooldown(75), "1:15");
});

test("OTP input accepts formatted and localized codes and keeps leading zeroes", () => {
  assert.equal(codeDigits(" 0١٢-۳۴5 "), "012345");
  assert.equal(codeDigits(" 01-2 "), "012");
  assert.equal(codeDigits("1234567890"), "123456");
  assert.equal(codeDigits("abc"), "");
});
