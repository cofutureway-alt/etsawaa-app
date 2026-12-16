import type { AuthChangeEvent } from "@supabase/supabase-js";
import {
  createServerClient,
  parseCookieHeader,
  serializeCookieHeader,
  type CookieOptionsWithName,
} from "@supabase/ssr";
import { getSupabaseEnv } from "~/lib/env.server";
import { AUTH_COOKIE_NAME } from "./cookie-name";
import { supabaseFetch } from "./fetch.server";
import { currentSessionCookies, rememberSessionCookie, sessionCookieOptions } from "./session-cookies.server";
import { forgetScope, forgetSettled, isReadRequest, markClientShared, markClientSwitched } from "./request-scope";
import { currentSwitch, switchedFetch } from "~/lib/account-switch.server";

export interface SupabaseServer {
  /** Null when SUPABASE_URL/ANON_KEY are not configured — callers must surface
   * the "database not connected" state, never substitute mock data. */
  client: ReturnType<typeof createServerClient> | null;
  /** Set-Cookie headers produced during the call (session refresh etc.).
   * Forward them with `data(..., { headers })`. */
  headers: Headers;
}

// Boot-time connection warm-up: prime DNS+TCP+TLS to the Supabase REST host so
// the first SSR request's TTFB does not pay connection setup (~300 ms). This
// sends one harmless REST probe; settings are still read fresh on every
// request (F-02: DB edits restyle the very next render).
let warmed = false;
function warmConnection(): void {
  if (warmed) return;
  warmed = true;
  const env = getSupabaseEnv();
  if (!env) return;
  void fetch(`${env.url}/rest/v1/`, { headers: { apikey: env.anonKey } }).catch(() => {
    /* unreachable host — every request surfaces its own error honestly */
  });
}
warmConnection();

/**
 * Request-scoped Supabase client for React Router 7 loaders/actions.
 * Auth cookies are read from the request and written to the returned headers.
 */
const perRequest = new WeakMap<Request, SupabaseServer>();
export { isSharedClient } from "./request-scope";

/**
 * ONE client per request: root, layout and page loaders of the same request
 * receive the same Request object, so they now share a single client (and,
 * through it, a single session check — see getViewerContext).
 */
export function createSupabaseServerClient(request: Request): SupabaseServer {
  const existing = perRequest.get(request);
  if (existing) return existing;
  const created = buildServerClient(request);
  perRequest.set(request, created);
  if (created.client) {
    markClientShared(created.client, isReadRequest(request));
    // a sign-in / sign-out inside this request invalidates what was resolved before it
    created.client.auth.onAuthStateChange((event: AuthChangeEvent) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        forgetScope(created.client!);
        forgetSettled(created.client!);
      }
    });
  }
  return created;
}

/**
 * A client that is always the signed-in person themself, whatever switch is
 * open. Not shared with the request's loaders.
 */
export function createOwnSupabaseClient(request: Request): SupabaseServer {
  return buildServerClient(request, false);
}

function buildServerClient(request: Request, allowSwitch = true): SupabaseServer {
  const env = getSupabaseEnv();
  const headers = new Headers();
  if (!env) return { client: null, headers };

  const cookieHeader = request.headers.get("Cookie") ?? "";
  const switched = allowSwitch ? currentSwitch() : null;
  const client = createServerClient(env.url, env.anonKey, {
    global: { fetch: switched ? switchedFetch(switched, supabaseFetch) : supabaseFetch },
    // @supabase/ssr defaults to httpOnly:false + no Secure + 400 days.
    // The session cookie is read by our own server client (getAll parses the
    // raw Cookie header), so httpOnly costs us nothing and removes XSS token
    // theft. `secure` stays on in production only — HTTP localhost can't set it.
    cookieOptions: { name: AUTH_COOKIE_NAME, ...sessionCookieOptions },
    cookies: {
      getAll() {
        const merged = new Map<string, string>();
        for (const { name, value } of parseCookieHeader(cookieHeader)) {
          if (typeof value === "string") merged.set(name, value);
        }
        for (const c of currentSessionCookies()) {
          if (c.value) merged.set(c.name, c.value);
          else merged.delete(c.name);
        }
        return [...merged].map(([name, value]) => ({ name, value }));
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptionsWithName }>) {
        for (const { name, value, options } of cookiesToSet) {
          const serialized = serializeCookieHeader(name, value, {
            ...options,
            ...sessionCookieOptions,
          });
          headers.append("Set-Cookie", serialized);
          rememberSessionCookie({ name, value, serialized });
        }
      },
    },
  });
  if (switched) markClientSwitched(client, switched);
  return { client, headers };
}
