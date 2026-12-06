/**
 * Cross-site request forgery checks of the BFF routes (ADR-0058, "CSRF koruması proxy'yle birlikte
 * gelir"). The page's calls used to carry the token in an `Authorization` header, which no other
 * site can make a browser send. Through `/api/bff` the session cookie authenticates them, and the
 * cookies are `SameSite=Lax`, which a sibling subdomain (same site) gets past. So every call passes
 * three checks (OWASP CSRF Prevention: Fetch Metadata, a custom request header, Origin):
 *
 * 1. `Sec-Fetch-Site` is absent or `same-origin`. `same-site` is refused too: every subdomain of
 *    yildizskylab.com is the same site.
 * 2. `X-Admin-Request: 1` is present. Another origin cannot add it without a CORS preflight, and
 *    the routes answer none (no `Access-Control-Allow-*`, OPTIONS is 405).
 * 3. A method other than GET or HEAD carries an `Origin` equal to the panel's own (as sign-out
 *    checks it, src/app/api/auth/logout/route.ts).
 *
 * The server session (a later PR) adds a session-bound HMAC CSRF token on top.
 */

/** The header the page sends with every call to `/api/bff`, and its only accepted value. */
export const ADMIN_REQUEST_HEADER = 'X-Admin-Request';
export const ADMIN_REQUEST_VALUE = '1';

/** Why a call was refused, for the server log; never shown to the page. */
export type CsrfRefusal = 'fetch_site' | 'admin_header' | 'origin';

type GuardedRequest = { method: string; headers: { get(name: string): string | null } };

/** Why `request` must not reach the API, or `null` when it may; `panelOrigin` is the panel's own. */
export function csrfRefusal(request: GuardedRequest, panelOrigin: string): CsrfRefusal | null {
  const site = request.headers.get('sec-fetch-site');
  if (site !== null && site !== 'same-origin') return 'fetch_site';
  if (request.headers.get(ADMIN_REQUEST_HEADER) !== ADMIN_REQUEST_VALUE) return 'admin_header';
  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD' && request.headers.get('origin') !== panelOrigin) {
    return 'origin';
  }
  return null;
}
