import type { NextRequest } from 'next/server';
import { panelOrigin } from '@/lib/auth/oauth2';
import { serverSession } from '@/lib/auth/server-access-token';
import { bffProblem, forward } from '@/lib/bff/forward';
import { forwardToProduct, MODULE_UNREACHABLE } from '@/lib/bff/product';
import { csrfRefusal } from '@/lib/bff/request-guard';
import { BFF_METHODS, upstreamFor } from '@/lib/bff/upstreams';

/**
 * The panel's calls to core and Forms, on its own origin (ADR-0058): `/api/bff/core/v1/…` and
 * `/api/bff/forms/api/…`. The page never holds a token; this route reads the session from its
 * httpOnly cookies (refreshing it at Keycloak when the access token has expired), puts the access
 * token on the call and streams the answer back. A product whose screens the panel shows as a module
 * (`/api/bff/skynotify/v1/…`) is called the same way, with a token meant for it alone (product.ts).
 *
 * In this order, each step before the session is read: the CSRF checks (request-guard.ts, 403),
 * the known APIs and paths (upstreams.ts, 404/405/400), then the session (401 without one, after
 * which the page goes to the login; 503 when Keycloak could not refresh it, and the page stays). The
 * proxy (src/proxy.ts) leaves these paths alone, so it neither buffers a body nor answers a call
 * with a redirect to the login.
 */
export const dynamic = 'force-dynamic';

async function handle(request: NextRequest): Promise<Response> {
  const refusal = csrfRefusal(request, panelOrigin() ?? request.nextUrl.origin);
  if (refusal) {
    console.warn('BFF: request refused:', refusal);
    return bffProblem(403);
  }
  const upstream = upstreamFor(request.method, request.nextUrl.pathname, request.nextUrl.search);
  if ('refused' in upstream) {
    if (upstream.refused === 503) {
      // The setting's name, never its value: an address may carry a password
      console.error('BFF: a setting holds no usable address:', upstream.broken);
      return bffProblem(503, undefined, MODULE_UNREACHABLE);
    }
    return bffProblem(upstream.refused, upstream.refused === 405 ? upstream.allow : undefined);
  }

  const session = await serverSession();
  if ('refused' in session) return bffProblem(session.refused);
  if (upstream.api === 'core' || upstream.api === 'forms') {
    return forward(request, upstream, session.token);
  }
  return forwardToProduct(request, { api: upstream.api, url: upstream.url }, session.token);
}

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;

/** No CORS: a preflight from another origin gets no Access-Control-Allow-* and stops there. */
export function OPTIONS(): Response {
  return bffProblem(405, BFF_METHODS);
}
