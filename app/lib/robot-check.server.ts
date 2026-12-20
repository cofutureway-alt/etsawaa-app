import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { ROBOT_MAX, sha256Short, type RobotChallenge } from "./robot-check";

/**
 * Server side of the "I'm not a robot" check. The key lives only in this
 * process: after a restart an open page asks for a new check, nothing else.
 */
const KEY = randomBytes(32);
const VALID_MS = 15 * 60_000;
const MAX_USED = 50_000;
const used = new Map<string, number>();

const sign = (salt: string, hash: string) => createHmac("sha256", KEY).update(`${salt}.${hash}`).digest("hex");

export function createRobotChallenge(now = Date.now()): RobotChallenge {
  const salt = `${(now + VALID_MS).toString(36)}-${randomBytes(12).toString("hex")}`;
  const hash = sha256Short(`${salt}.${randomInt(0, ROBOT_MAX + 1)}`);
  return { salt, hash, max: ROBOT_MAX, sig: sign(salt, hash) };
}

/** True once for each solved check that is ours and not expired. */
export function verifyRobotCheck(token: string, now = Date.now()): boolean {
  const m = /^(([a-z0-9]{6,10})-[a-f0-9]{24})\.(\d{1,6})\.([a-f0-9]{64})$/.exec(token);
  if (!m) return false;
  const salt = m[1]!, expires = parseInt(m[2]!, 36);
  if (expires <= now || used.has(salt)) return false;
  const expected = sign(salt, sha256Short(`${salt}.${m[3]!}`));
  if (!timingSafeEqual(Buffer.from(m[4]!), Buffer.from(expected))) return false;
  if (used.size >= MAX_USED) {
    for (const [key, at] of used) if (at <= now) used.delete(key);
    // Still full: refuse rather than forget a used check.
    if (used.size >= MAX_USED) return false;
  }
  used.set(salt, expires);
  return true;
}
