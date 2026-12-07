import { createHash } from 'node:crypto';
import { TOKEN_TAG_HEADER } from '@/lib/auth/session-renewal';
import type { Upstream } from '@/lib/bff/upstreams';

/**
 * Passes one of the page's calls on to core or Forms with the session's access token, and its answer
 * back (ADR-0058). Only what the call needs crosses in either direction: the browser's cookies and
 * any `Authorization` it sent stay here, the API's cookies and transport headers stay there. Bodies
 * stream both ways, so a media upload is never held in memory.
 */

/** Request headers the APIs read; everything else the browser sent stays here. */
const REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'content-type',
  'if-match',
  'if-none-match',
  'idempotency-key',
] as const;

/**
 * Answer headers the page reads. Never `set-cookie`; never `content-encoding` or `content-length`:
 * Node's fetch has already decoded the body, so they would describe bytes the browser does not get.
 */
const RESPONSE_HEADERS = [
  'content-type',
  'content-disposition',
  'etag',
  'last-modified',
  'retry-after',
  'idempotent-replayed',
] as const;

/** The largest body passed on: core's own limit (media.MaxUploadBytes 50 MiB, plus 1 MiB). */
export const MAX_BODY_BYTES = 51 * 1024 * 1024;

/**
 * How long the API may take to answer (its status and headers): Cloudflare cuts a proxied request
 * whose answer has not started in 100 s, so the page would not get a later one anyway. The body
 * that follows streams for as long as the page reads it (an export, a file), as through Cloudflare;
 * the page going away still cancels it.
 */
export const UPSTREAM_TIMEOUT_MS = 100_000;

/** The policy of an answer that is data, not a page (SkyMail's /api/mail answers carry the same). */
const DATA_POLICY = "default-src 'none'; frame-ancestors 'none'; sandbox";

/** Headers on every answer of the BFF routes: personal data, never cached, never a page. */
function dataHeaders(): Headers {
  return new Headers({
    'Cache-Control': 'private, no-store',
    'Content-Security-Policy': DATA_POLICY,
    'X-Content-Type-Options': 'nosniff',
  });
}

const TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  413: 'Content Too Large',
  502: 'Bad Gateway',
  504: 'Gateway Timeout',
};

/** An answer of the BFF itself, as problem+json (RFC 9457), never the API's or Keycloak's words. */
export function bffProblem(status: number): Response {
  const headers = dataHeaders();
  headers.set('Content-Type', 'application/problem+json');
  const title = TITLES[status] ?? 'Error';
  return new Response(JSON.stringify({ type: 'about:blank', title, status }), { status, headers });
}

/**
 * A short, one-way name of `accessToken` (16 characters of its SHA-256): it changes when the token
 * is renewed, which the page needs to know (session-renewal.ts), and tells nothing of the token.
 */
export function tokenTag(accessToken: string): string {
  return createHash('sha256').update(accessToken).digest('base64url').slice(0, 16);
}

/** `body` passed through until more than `limit` bytes went by; `over()` then says so. */
function capped(body: ReadableStream<Uint8Array>, limit: number) {
  let seen = 0;
  let over = false;
  const stream = body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        seen += chunk.byteLength;
        if (seen > limit) {
          over = true;
          controller.error(new Error('request body over the limit'));
          return;
        }
        controller.enqueue(chunk);
      },
    }),
  );
  return { stream, over: () => over };
}

export type ForwardedRequest = {
  method: string;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
  signal: AbortSignal;
};

/**
 * Sends `request` to `upstream` as the signed-in admin and streams the answer back: its status and
 * body as the API gave them, with RESPONSE_HEADERS and the token's tag. A redirect is not followed
 * (502: no API the page calls answers one); no answer is 502, or 504 when it has not started within
 * `timeoutMs`.
 */
export async function forward(
  request: ForwardedRequest,
  upstream: Upstream,
  accessToken: string,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
  timeoutMs: number = UPSTREAM_TIMEOUT_MS,
): Promise<Response> {
  const method = request.method.toUpperCase();
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  headers.set('Authorization', `Bearer ${accessToken}`);

  let body: ReturnType<typeof capped> | null = null;
  const declared = request.headers.get('content-length');
  if (method !== 'GET' && method !== 'HEAD' && request.body && declared !== '0') {
    if (declared !== null) {
      if (!/^\d{1,12}$/.test(declared)) return bffProblem(400);
      if (Number(declared) > MAX_BODY_BYTES) return bffProblem(413);
      headers.set('Content-Length', declared);
    }
    body = capped(request.body, MAX_BODY_BYTES);
  }

  // Until the answer starts only: aborting later would cut its body (UPSTREAM_TIMEOUT_MS)
  const deadline = new AbortController();
  const timer = setTimeout(
    () => deadline.abort(new DOMException('The API did not answer in time', 'TimeoutError')),
    timeoutMs,
  );
  let response: Response;
  try {
    response = await fetchImpl(upstream.url, {
      method,
      headers,
      body: body?.stream,
      // Node's fetch streams a request body only half-duplex
      ...(body ? { duplex: 'half' } : {}),
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.any([request.signal, deadline.signal]),
    } as RequestInit & { duplex?: 'half' });
  } catch {
    if (body?.over()) return bffProblem(413);
    return bffProblem(deadline.signal.aborted ? 504 : 502);
  } finally {
    clearTimeout(timer);
  }

  if (response.status >= 300 && response.status < 400 && response.status !== 304) {
    await response.body?.cancel().catch(() => undefined);
    return bffProblem(502);
  }

  const out = dataHeaders();
  for (const name of RESPONSE_HEADERS) {
    const value = response.headers.get(name);
    if (value !== null) out.set(name, value);
  }
  out.set(TOKEN_TAG_HEADER, tokenTag(accessToken));
  const empty = method === 'HEAD' || response.status === 204 || response.status === 304;
  if (empty) await response.body?.cancel().catch(() => undefined);
  return new Response(empty ? null : response.body, { status: response.status, headers: out });
}
