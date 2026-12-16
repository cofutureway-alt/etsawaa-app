import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";

process.env.SUPABASE_JWT_SECRET = "test-secret-for-unit-tests-only-0123456789";
const { verifyAccessToken } = await import("../app/lib/auth/jwt.server.ts");

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function sign(payload: Record<string, unknown>, opts: { alg?: string; secret?: string } = {}) {
  const head = b64({ alg: opts.alg ?? "HS256", typ: "JWT" });
  const body = b64(payload);
  const sig = crypto.createHmac("sha256", opts.secret ?? process.env.SUPABASE_JWT_SECRET!).update(`${head}.${body}`).digest("base64url");
  return `${head}.${body}.${sig}`;
}
const now = () => Math.floor(Date.now() / 1000);
const good = { sub: "11111111-1111-1111-1111-111111111111", email: "a@b.c", role: "authenticated", aud: "authenticated", exp: now() + 600 };

test("a valid HS256 access token is accepted with its claims", () => {
  const c = verifyAccessToken(sign(good));
  assert.equal(c?.sub, good.sub);
  assert.equal(c?.email, "a@b.c");
});

test("tampered payload, wrong secret, other algorithm, expired, wrong audience/role → null", () => {
  const t = sign(good);
  const [h, , s] = t.split(".");
  assert.equal(verifyAccessToken(`${h}.${b64({ ...good, sub: "evil" })}.${s}`), null);
  assert.equal(verifyAccessToken(sign(good, { secret: "another-secret" })), null);
  assert.equal(verifyAccessToken(sign(good, { alg: "none" })), null);
  assert.equal(verifyAccessToken(sign({ ...good, exp: now() - 1 })), null);
  assert.equal(verifyAccessToken(sign({ ...good, aud: "other" })), null);
  assert.equal(verifyAccessToken(sign({ ...good, role: "anon" })), null);
  assert.equal(verifyAccessToken("not.a.jwt"), null);
  assert.equal(verifyAccessToken(""), null);
});

test("verifyUserToken accepts Auth's ES256 tokens and refuses forgeries", async () => {
  const { verifyUserToken, setJwksForTest } = await import("../app/lib/auth/jwt.server.ts");
  const { generateKeyPairSync, sign: ecSign } = await import("node:crypto");
  const pair = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
  setJwksForTest(new Map([["k1", pair.publicKey]]));
  const es = (claims: object, key = pair.privateKey, kid = "k1") => {
    const h = b64({ alg: "ES256", typ: "JWT", kid });
    const p = b64(claims);
    const s = ecSign("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }).toString("base64url");
    return `${h}.${p}.${s}`;
  };
  assert.equal((await verifyUserToken(es(good)))?.sub, good.sub);
  assert.equal(await verifyUserToken(es(good, other.privateKey)), null);
  assert.equal(await verifyUserToken(es({ ...good, exp: now() - 1 })), null);
  assert.equal(await verifyUserToken(es({ ...good, role: "anon" })), null);
  assert.equal((await verifyUserToken(sign(good)))?.sub, good.sub);
  setJwksForTest(null);
});
