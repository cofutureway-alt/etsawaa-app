/**
 * Account pages hold one customer's data: shared caches (Cloudflare, Caddy)
 * must never store or replay them (F-89e71ff9db). Re-exported as `headers`
 * from every account route.
 */
export function privateHeaders({ parentHeaders }: { parentHeaders?: Headers } = {}): Headers {
  const response = new Headers(parentHeaders);
  response.set("Cache-Control", "private, no-store");
  return response;
}
