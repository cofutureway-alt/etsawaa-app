import { isRateLimited, recordHit, refundHit } from "~/lib/rate-limit.server";

/** Hard cap per account + client IP (the owner's own device is never locked out by others). */
export const LOGIN_MAX_PER_ACCOUNT_IP = 10;
/** Much looser cap per account alone: only stops distributed guessing. */
export const LOGIN_MAX_PER_ACCOUNT = 50;
export const LOGIN_MAX_PER_IP = 50;
export const LOGIN_WINDOW_MS = 15 * 60_000;

export interface LoginReservation {
  allowed: boolean;
  /** Give the reserved attempt back (successful sign-in). */
  refund(): void;
}

/**
 * Reserve one login attempt BEFORE the password is checked. Checking and
 * counting happen synchronously with no await in between, so concurrent
 * requests cannot all pass the check before a failure is recorded. The caller
 * refunds the hit when the sign-in succeeds, so only failures stay counted.
 */
export function reserveLoginAttempt(account: string, ip: string | null): LoginReservation {
  const id = account.toLowerCase();
  const caps: Array<[string, number]> = [[`login:acct:${id}`, LOGIN_MAX_PER_ACCOUNT]];
  if (ip) {
    caps.push([`login:acct-ip:${id}:${ip}`, LOGIN_MAX_PER_ACCOUNT_IP], [`login:ip:${ip}`, LOGIN_MAX_PER_IP]);
  }
  if (caps.some(([key, max]) => isRateLimited(key, max))) return { allowed: false, refund() {} };
  for (const [key] of caps) recordHit(key, LOGIN_WINDOW_MS);
  let refunded = false;
  return {
    allowed: true,
    refund() {
      if (refunded) return;
      refunded = true;
      for (const [key] of caps) refundHit(key);
    },
  };
}
