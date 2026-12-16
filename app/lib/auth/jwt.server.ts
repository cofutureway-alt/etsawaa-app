import crypto from "node:crypto";
import { getSupabaseEnv } from "~/lib/env.server";

/**
 * Local verification of a Supabase access token (HS256, signed with the
 * project's JWT secret) — the same check PostgREST performs on every request,
 * and what supabase-js `getClaims()` does for asymmetric keys. It replaces the
 * GoTrue `/auth/v1/user` network round-trip (150–200 ms on this server) that
 * every request used to pay just to learn the caller's id.
 *
 * Semantics match PostgREST: a token is accepted until it expires (≤1 h);
 * sign-out clears the cookies, and a blocked profile is still refused by the
 * profile status check in requirePanelAccess. Returns null on ANY doubt
 * (secret not configured, other algorithm, bad signature, expired, wrong
 * audience) so the caller falls back to the network check.
 *
 * Env: SUPABASE_JWT_SECRET (server .env only — never sent to the browser).
 */
export interface AccessClaims {
  sub: string;
  email?: string;
  phone?: string;
  role?: string;
  aud?: string | string[];
  exp: number;
  app_metadata?: Record<string, unknown>;
  user_metadata?: Record<string, unknown>;
  session_id?: string;
}

let keyBytes: Buffer | null | undefined;
function secretKey(): Buffer | null {
  if (keyBytes !== undefined) return keyBytes;
  const secret = process.env.SUPABASE_JWT_SECRET;
  keyBytes = secret ? Buffer.from(secret, "utf8") : null;
  return keyBytes;
}

function checkClaims(p: string): AccessClaims | null {
  const claims = JSON.parse(Buffer.from(p, "base64url").toString("utf8")) as AccessClaims;
  if (typeof claims.sub !== "string" || typeof claims.exp !== "number") return null;
  if (claims.exp <= Math.floor(Date.now() / 1000)) return null;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes("authenticated")) return null;
  if (claims.role !== "authenticated") return null;
  return claims;
}

export function verifyAccessToken(token: string | null | undefined): AccessClaims | null {
  const key = secretKey();
  if (!key || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts as [string, string, string];
  try {
    const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as { alg?: string };
    if (header.alg !== "HS256") return null;
    const expected = crypto.createHmac("sha256", key).update(`${h}.${p}`).digest();
    const given = Buffer.from(sig, "base64url");
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
    return checkClaims(p);
  } catch {
    return null;
  }
}

/**
 * Auth signs user tokens with an ES256 key (GOTRUE_JWT_KEYS); the HS256
 * secret only signs server-made tokens. The public keys come from Auth's own
 * JWKS endpoint and are kept for 10 minutes; an unknown key id refetches at
 * most once a minute. Any doubt → null.
 */
type Jwks = { at: number; keys: Map<string, crypto.KeyObject> };
let jwks: Jwks | null = null;
let jwksInflight: Promise<Jwks | null> | null = null;

async function fetchJwks(): Promise<Jwks | null> {
  const env = getSupabaseEnv();
  if (!env) return null;
  try {
    const res = await fetch(new URL("/auth/v1/.well-known/jwks.json", env.url), {
      headers: { apikey: env.anonKey },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { keys?: Array<Record<string, unknown>> };
    const keys = new Map<string, crypto.KeyObject>();
    for (const k of body.keys ?? []) {
      if (k.kty !== "EC" || k.crv !== "P-256" || typeof k.kid !== "string") continue;
      const { x, y, kty, crv } = k as { x: string; y: string; kty: string; crv: string };
      keys.set(k.kid, crypto.createPublicKey({ key: { kty, crv, x, y }, format: "jwk" }));
    }
    return { at: Date.now(), keys };
  } catch {
    return null;
  }
}

async function publicKey(kid: string): Promise<crypto.KeyObject | null> {
  const fresh = jwks && Date.now() - jwks.at < 10 * 60_000;
  const hit = jwks?.keys.get(kid);
  if (hit && fresh) return hit;
  if (!hit && jwks && Date.now() - jwks.at < 60_000) return null;
  jwksInflight ??= fetchJwks().finally(() => { jwksInflight = null; });
  const next = await jwksInflight;
  if (next) jwks = next;
  return jwks?.keys.get(kid) ?? null;
}

/** Like verifyAccessToken, and also accepts Auth's ES256 user tokens. */
export async function verifyUserToken(token: string | null | undefined): Promise<AccessClaims | null> {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [h, p, sig] = parts as [string, string, string];
  try {
    const header = JSON.parse(Buffer.from(h, "base64url").toString("utf8")) as { alg?: string; kid?: string };
    if (header.alg === "HS256") return verifyAccessToken(token);
    if (header.alg !== "ES256" || typeof header.kid !== "string") return null;
    const key = await publicKey(header.kid);
    if (!key) return null;
    const ok = crypto.verify("sha256", Buffer.from(`${h}.${p}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
    return ok ? checkClaims(p) : null;
  } catch {
    return null;
  }
}

/** Test hook. */
export function setJwksForTest(keys: Map<string, crypto.KeyObject> | null): void {
  jwks = keys ? { at: Date.now(), keys } : null;
}
