/**
 * Switch into a merchant account (server only).
 *
 * The staff member keeps their own session cookie. A second httpOnly cookie,
 * signed here, names the open switch. On vendor-panel requests — and nowhere
 * else — database and storage calls are sent with a 60 second token for the
 * merchant, minted per call and never sent to the browser. The database
 * (migration 20261216000001) re-checks the switch on every one of them.
 */
import crypto from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { parseCookieHeader, serializeCookieHeader } from "@supabase/ssr";
import { verifyUserToken } from "~/lib/auth/jwt.server";
import { getSupabaseEnv } from "~/lib/env.server";
import type { AccountSwitch } from "~/lib/supabase/request-scope";

export const SWITCH_COOKIE = "etsw-account-switch";
const TOKEN_SECONDS = 60;
/** No time limit on a switch (owner 2026-12-16): this only keeps the cookie alive. */
const COOKIE_SECONDS = 400 * 24 * 60 * 60;

const active = new AsyncLocalStorage<AccountSwitch>();
export const currentSwitch = (): AccountSwitch | null => active.getStore() ?? null;
export const runSwitched = <T>(value: AccountSwitch, fn: () => T): T => active.run(value, fn);

function secret(): string | null {
  getSupabaseEnv(); // loads .env on entry points that did not
  return process.env.SUPABASE_JWT_SECRET || null;
}

const hmac = (key: crypto.BinaryLike, value: string) => crypto.createHmac("sha256", key).update(value).digest("base64url");
const cookieKey = (s: string) => hmac(s, "account-switch-cookie");

const options = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;

export function switchCookie(value: AccountSwitch): string | null {
  const s = secret();
  if (!s) return null;
  const body = Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
  return serializeCookieHeader(SWITCH_COOKIE, `${body}.${hmac(cookieKey(s), body)}`, { ...options, maxAge: COOKIE_SECONDS });
}

export const clearSwitchCookie = (): string =>
  serializeCookieHeader(SWITCH_COOKIE, "", { ...options, maxAge: 0, expires: new Date(0) });

export function readSwitchCookie(request: Request): AccountSwitch | null {
  const raw = parseCookieHeader(request.headers.get("Cookie") ?? "").find((c) => c.name === SWITCH_COOKIE)?.value;
  const s = secret();
  if (!raw || !s) return null;
  const [body, signature, extra] = raw.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = Buffer.from(hmac(cookieKey(s), body));
  const given = Buffer.from(signature);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const v = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AccountSwitch;
    return v.id && v.staff && v.merchant && v.session ? v : null;
  } catch {
    return null;
  }
}

/**
 * The merchant token. `session_id` is the switch id, which is not an Auth
 * session: GoTrue refuses the token, so it can never change the merchant's
 * password, email or identities.
 */
export function mintMerchantToken(value: AccountSwitch, nowSeconds = Math.floor(Date.now() / 1000)): string {
  const s = secret();
  if (!s) throw new Error("switch_unavailable");
  const part = (o: object) => Buffer.from(JSON.stringify(o), "utf8").toString("base64url");
  const body = `${part({ alg: "HS256", typ: "JWT" })}.${part({
    aud: "authenticated",
    role: "authenticated",
    sub: value.merchant,
    session_id: value.id,
    switch_id: value.id,
    switch_staff: value.staff,
    iat: nowSeconds,
    exp: nowSeconds + TOKEN_SECONDS,
  })}`;
  return `${body}.${hmac(s, body)}`;
}

function bodyText(body: unknown): string {
  if (typeof body === "string") return body;
  if (body instanceof URLSearchParams) return body.toString();
  if (body instanceof Uint8Array) return new TextDecoder().decode(body);
  return "";
}

/** True for a Storage request that touches the documents bucket (identity documents stay hidden while switched). */
export function isDocumentsStorageRequest(path: string, body?: unknown): boolean {
  let p = path;
  for (let i = 0; i < 2; i++) {
    try { const decoded = decodeURIComponent(p); if (decoded === p) break; p = decoded; } catch { break; }
  }
  const marker = "/storage/v1/";
  const lower = p.toLowerCase();
  const at = lower.indexOf(marker);
  if (at < 0) return false;
  const segments = lower.slice(at + marker.length).split("/").filter(Boolean);
  const first = segments[0];
  if (first === "render" && segments[1] === "image") return segments[3] === "documents"; // render/image/<public|authenticated|sign>/<bucket>/...
  if (first === "object") {
    const third = ["sign", "authenticated", "public", "info", "list", "list-v2"].includes(segments[1] ?? "");
    if (segments[1] === "upload" && segments[2] === "sign") return segments[3] === "documents";
    if (third) return segments[2] === "documents";
    if (segments[1] === "move" || segments[1] === "copy") return /documents/i.test(bodyText(body));
    return segments[1] === "documents";
  }
  if (first === "bucket" || first === "cdn") return segments[1] === "documents";
  // unknown Storage route: fail closed when it names the documents bucket or mentions it in the body
  return segments.includes("documents") || /documents/i.test(bodyText(body));
}

/** fetch for a switched client. Fails closed: never falls back to the staff identity. */
export function switchedFetch(value: AccountSwitch, base: typeof fetch): typeof fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
    const path = new URL(url).pathname;
    if (path.includes("/auth/v1/")) {
      if (method !== "GET" && !/\/auth\/v1\/(token|logout)$/.test(path)) throw new Error("switch_blocked");
      return base(input, init);
    }
    if (!/\/(rest|storage)\/v1\//.test(path)) throw new Error("switch_blocked");
    if (path.toLowerCase().includes("/storage/v1/") && isDocumentsStorageRequest(path, init?.body)) throw new Error("switch_blocked");
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const claims = await verifyUserToken(headers.get("authorization")?.replace(/^Bearer\s+/i, ""));
    if (!claims || claims.sub !== value.staff || claims.session_id !== value.session) {
      throw new Error("switch_identity_mismatch");
    }
    headers.set("authorization", `Bearer ${mintMerchantToken(value)}`);
    return base(input, { ...init, headers });
  };
}

const PANEL = /^\/(ar|en)\/vendor(\/|\.data$|$)/;
const PANEL_APIS = /^\/api\/(media-library|upload|document|panel-product-suggest)(\.data)?$/;

/** The path as the router matches it: it decodes and ignores letter case, so must we. */
function routedPath(url: string): string {
  let path = new URL(url).pathname;
  try { path = decodeURIComponent(path); } catch { /* keep the raw form */ }
  return path.toLowerCase().replace(/\/{2,}/g, "/");
}

/** Only the vendor panel, and the APIs when the vendor panel calls them. */
export function inSwitchScope(request: Request): boolean {
  const pathname = routedPath(request.url);
  if (PANEL.test(pathname)) return true;
  if (!PANEL_APIS.test(pathname)) return false;
  try {
    return PANEL.test(routedPath(request.headers.get("referer") ?? ""));
  } catch {
    return false;
  }
}

/** Vendor pages whose forms stay closed while switched: money, identity, signatures. */
const NO_WRITES = /^\/(ar|en)\/vendor\/(wallet|ads|services|packaging|verification|agreement|onboarding)(\/|$)/;

/** Where to send a switched request the panel does not allow, or null. */
export function switchBlockedTarget(request: Request): string | null {
  const pathname = routedPath(request.url);
  const path = pathname.replace(/\.data$/, "");
  const lang = PANEL.exec(pathname)?.[1];
  if (!lang) return null;
  // identity pages are not shown at all: the documents are hidden from a switched
  // session, so these would claim nothing was uploaded
  if (/\/vendor\/(onboarding|verification)$/.test(path)) return `/${lang}/vendor?switch=blocked`;
  const read = request.method === "GET" || request.method === "HEAD";
  const section = NO_WRITES.exec(path)?.[2];
  return !read && section ? `/${lang}/vendor/${section}?switch=blocked` : null;
}
