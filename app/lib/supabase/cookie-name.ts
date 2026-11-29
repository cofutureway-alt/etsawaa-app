/**
 * Name of the login cookie. supabase-js derives it from the first label of the
 * Supabase URL host ("sb-<label>-auth-token"). It is pinned here so changing the
 * public API address (suba.fakarli.com -> api.etsawaa.com, 2026-11-29) does not
 * sign every customer out. Never change this value.
 */
export const AUTH_COOKIE_NAME = "sb-suba-auth-token";
