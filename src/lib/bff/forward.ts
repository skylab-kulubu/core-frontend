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
 * How long a call may go without a byte moving (YARP's ActivityTimeout, 100 s as there and as
 * Cloudflare waits for an answer): uploading the page's body, waiting for the API's answer to
 * start, or streaming it back. A long upload or export that keeps moving is never cut; an API that
 * stops answering, before or in the middle of its body, is. The page going away cancels at once.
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
  429: 'Too Many Requests',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
};

/**
 * An answer of the BFF itself, as problem+json (RFC 9457), never the API's or Keycloak's words.
 * `code` names the reason where the page has to tell it from the API's own answer of that status.
 */
export function bffProblem(status: number, allow?: readonly string[], code?: string): Response {
  const headers = dataHeaders();
  if (allow) headers.set('Allow', allow.join(', '));
  headers.set('Content-Type', 'application/problem+json');
  const title = TITLES[status] ?? 'Error';
  return new Response(JSON.stringify({ type: 'about:blank', title, status, code }), {
    status,
    headers,
  });
}

/**
 * A short, one-way name of `accessToken` (16 characters of its SHA-256): it changes when the token
 * is renewed, which the page needs to know (session-renewal.ts), and tells nothing of the token.
 */
export function tokenTag(accessToken: string): string {
  return createHash('sha256').update(accessToken).digest('base64url').slice(0, 16);
}

/**
 * An abort signal that fires once `timeoutMs` pass without `touch()` (UPSTREAM_TIMEOUT_MS);
 * `stop()` ends the watch when the call is over.
 */
export function activityTimeout(timeoutMs: number) {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => clearTimeout(timer);
  const touch = () => {
    stop();
    timer = setTimeout(
      () => controller.abort(new DOMException('No byte moved in time', 'TimeoutError')),
      timeoutMs,
    );
    // A watch alone never keeps the server process up
    (timer as { unref?: () => void }).unref?.();
  };
  touch();
  return { signal: controller.signal, touch, stop };
}

/**
 * `body` passed through until more than `limit` bytes went by; `over()` then says so. `onChunk`
 * runs for every piece that passes (the activity timeout).
 */
function capped(body: ReadableStream<Uint8Array>, limit: number, onChunk: () => void) {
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
        onChunk();
        controller.enqueue(chunk);
      },
    }),
  );
  return { stream, over: () => over };
}

/** The API's answer body, keeping the activity timeout alive while it moves and ending it after. */
function watched(body: ReadableStream<Uint8Array>, activity: ReturnType<typeof activityTimeout>) {
  return body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        activity.touch();
        controller.enqueue(chunk);
      },
      flush() {
        activity.stop();
      },
    }),
  );
}

export type ForwardedRequest = {
  method: string;
  headers: Headers;
  body: ReadableStream<Uint8Array> | null;
  signal: AbortSignal;
};

export type ForwardOptions = {
  /** The token the answer's tag names, when it is not the one that goes out (product.ts). */
  tagged?: string;
  /** Answer headers that pass beside RESPONSE_HEADERS. */
  alsoPass?: readonly string[];
  /** The code of the problem when the API gives no answer (502, 504). */
  unreachableCode?: string;
};

/**
 * Sends `request` to `upstream` as the signed-in admin and streams the answer back: its status and
 * body as the API gave them, with RESPONSE_HEADERS and the token's tag. A redirect is not followed
 * (502: no API the page calls answers one); no answer is 502, or 504 when nothing moved for
 * `timeoutMs` before it started (UPSTREAM_TIMEOUT_MS). Its own failures go to the server log by the
 * API's name, the method and the status, never the address or the token.
 */
export async function forward(
  request: ForwardedRequest,
  upstream: Upstream,
  accessToken: string,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
  timeoutMs: number = UPSTREAM_TIMEOUT_MS,
  { tagged = accessToken, alsoPass = [], unreachableCode }: ForwardOptions = {},
): Promise<Response> {
  const method = request.method.toUpperCase();
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  headers.set('Authorization', `Bearer ${accessToken}`);

  const failed = (status: number, error?: unknown) => {
    const name = error instanceof Error ? error.name : undefined;
    console.warn('BFF: call failed:', { api: upstream.api, method, status, error: name });
    return bffProblem(status, undefined, status >= 500 ? unreachableCode : undefined);
  };

  const declared = request.headers.get('content-length');
  const sendsBody = method !== 'GET' && method !== 'HEAD' && request.body && declared !== '0';
  if (sendsBody && declared !== null) {
    if (!/^\d{1,12}$/.test(declared)) return failed(400);
    if (Number(declared) > MAX_BODY_BYTES) return failed(413);
    headers.set('Content-Length', declared);
  }

  const activity = activityTimeout(timeoutMs);
  // The page going away ends the watch too: nothing is left to time
  request.signal.addEventListener('abort', activity.stop, { once: true });
  const body =
    sendsBody && request.body ? capped(request.body, MAX_BODY_BYTES, activity.touch) : null;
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
      signal: AbortSignal.any([request.signal, activity.signal]),
    } as RequestInit & { duplex?: 'half' });
  } catch (error) {
    activity.stop();
    if (body?.over()) return failed(413, error);
    if (request.signal.aborted) return bffProblem(502);
    return failed(activity.signal.aborted ? 504 : 502, error);
  }
  activity.touch();

  if (response.status >= 300 && response.status < 400 && response.status !== 304) {
    activity.stop();
    await response.body?.cancel().catch(() => undefined);
    return failed(502);
  }

  const out = dataHeaders();
  for (const name of [...RESPONSE_HEADERS, ...alsoPass]) {
    const value = response.headers.get(name);
    if (value !== null) out.set(name, value);
  }
  out.set(TOKEN_TAG_HEADER, tokenTag(tagged));
  // Statuses that carry no body (a Response with one would throw), and HEAD
  const empty = method === 'HEAD' || [204, 205, 304].includes(response.status);
  if (empty || !response.body) {
    activity.stop();
    await response.body?.cancel().catch(() => undefined);
    return new Response(null, { status: response.status, headers: out });
  }
  return new Response(watched(response.body, activity), { status: response.status, headers: out });
}
