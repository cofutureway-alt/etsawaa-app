import { AsyncLocalStorage } from "node:async_hooks";
import { parseCookieHeader, serializeCookieHeader, type CookieOptions } from "@supabase/ssr";
import { LEGACY_AUTH_COOKIE_NAME } from "./cookie-name";

interface StoredCookie {
  name: string;
  value: string;
  serialized: string;
}

// React Router can create separate Request objects for actions and loaders.
// Each HTTP response and all of its handlers share one asynchronous scope.
const sessionCookies = new AsyncLocalStorage<Map<string, StoredCookie>>();

export const sessionCookieOptions: CookieOptions = {
  httpOnly: true,
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
};

export function rememberSessionCookie(cookie: StoredCookie): void {
  sessionCookies.getStore()?.set(cookie.name, cookie);
}

export function currentSessionCookies(): Iterable<StoredCookie> {
  return sessionCookies.getStore()?.values() ?? [];
}

function retiredCookie(name: string): boolean {
  return name === LEGACY_AUTH_COOKIE_NAME ||
    name.startsWith(`${LEGACY_AUTH_COOKIE_NAME}.`) ||
    name === `${LEGACY_AUTH_COOKIE_NAME}-code-verifier` ||
    name.startsWith(`${LEGACY_AUTH_COOKIE_NAME}-code-verifier.`);
}

export async function sessionCookieMiddleware(
  { request }: { request: Request },
  next: () => Promise<Response>,
): Promise<Response> {
  const pending = new Map<string, StoredCookie>();
  const response = await sessionCookies.run(pending, next);
  const retired = parseCookieHeader(request.headers.get("Cookie") ?? "").filter(({ name }) => retiredCookie(name));
  if (!pending.size && !retired.length) return response;

  const headers = new Headers(response.headers);
  // Use the final write for each session cookie, including writes already
  // forwarded by the route. Keep cookies unrelated to authentication.
  const otherCookies = headers.getSetCookie().filter((line) => !pending.has(line.slice(0, line.indexOf("="))));
  headers.delete("Set-Cookie");
  for (const cookie of otherCookies) headers.append("Set-Cookie", cookie);
  for (const { serialized } of pending.values()) headers.append("Set-Cookie", serialized);
  for (const { name } of retired) {
    headers.append("Set-Cookie", serializeCookieHeader(name, "", {
      ...sessionCookieOptions,
      maxAge: 0,
      expires: new Date(0),
    }));
  }
  headers.set("Cache-Control", "private, no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
