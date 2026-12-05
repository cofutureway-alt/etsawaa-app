/**
 * Login cookie names. supabase-js would derive the name from the Supabase URL host; it is pinned
 * here so moving the API address never signs anyone out.
 *
 * NEVER CHANGE AUTH_COOKIE_NAME. Changing it signs every customer, seller and employee out.
 * It was renamed exactly once (2026-12-05, "-v2-") on purpose, to drop the sessions exposed by
 * the cross-user cookie leak fixed in session-cookies.server.ts. tests/session-headers.test.ts
 * fails if it changes again.
 */
export const LEGACY_AUTH_COOKIE_NAME = "sb-suba-auth-token";
export const AUTH_COOKIE_NAME = "sb-suba-auth-v2-token";
