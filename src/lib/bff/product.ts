import {
  activityTimeout,
  bffProblem,
  forward,
  UPSTREAM_TIMEOUT_MS,
  type ForwardedRequest,
} from '@/lib/bff/forward';
import { processProductTokens, type ProductTokens } from '@/lib/bff/product-tokens';
import type { ProductApi } from '@/lib/bff/upstreams';

/**
 * Passes a module's call on to its product (forward.ts) with the token meant for that product alone
 * (product-tokens.ts), never the panel's own.
 *
 * The product cannot be reached now (Keycloak trades no token, or the product gives no answer): the
 * page gets 502, 503 or 504 with the code MODULE_UNREACHABLE. It says nothing about the session, so
 * the page does not leave for the login, and core's and Forms' calls do not come here at all.
 */
export const MODULE_UNREACHABLE = 'module_unreachable';

/** The largest body passed on to a product: SkyNotify's own limit (Fiber's default), JSON only. */
export const MAX_PRODUCT_BODY_BYTES = 4 * 1024 * 1024;

/** Answer headers the products' lists need beside the common ones. */
const PRODUCT_RESPONSE_HEADERS = ['x-total-count'] as const;

/**
 * The call's body, read whole: a call the product refused with 401 goes out a second time, which a
 * stream cannot. Null without one; a refusal for a body that is too large, malformed or stuck.
 */
async function wholeBody(
  request: ForwardedRequest,
  timeoutMs: number,
): Promise<Uint8Array<ArrayBuffer> | null | { refused: 400 | 413 | 502 | 504 }> {
  const declared = request.headers.get('content-length');
  const method = request.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || !request.body || declared === '0') return null;
  if (declared !== null) {
    if (!/^\d{1,12}$/.test(declared)) return { refused: 400 };
    if (Number(declared) > MAX_PRODUCT_BODY_BYTES) return { refused: 413 };
  }

  const reader = request.body.getReader();
  const activity = activityTimeout(timeoutMs);
  const giveUp = () => void reader.cancel().catch(() => undefined);
  activity.signal.addEventListener('abort', giveUp, { once: true });
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (activity.signal.aborted) return { refused: 504 };
      if (done) break;
      activity.touch();
      size += value.byteLength;
      if (size > MAX_PRODUCT_BODY_BYTES) {
        giveUp();
        return { refused: 413 };
      }
      chunks.push(value);
    }
  } catch {
    // The page went away in the middle of its body
    return { refused: 502 };
  } finally {
    activity.stop();
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/**
 * Sends `request` to the product and answers as forward() does, with the product's `X-Total-Count`
 * and the tag of the panel's own token: the page reads a new tag as a renewed session. A 401 means
 * the product no longer takes the token; the call goes out once more with a new one, and what the
 * product says then is the answer. A product checks the token before anything else, so nothing was
 * done the first time. When it refuses the new token as well, the session's next calls go out once
 * and no token is asked for until the refusal has stood a while.
 */
export async function forwardToProduct(
  request: ForwardedRequest,
  upstream: { api: ProductApi; url: string },
  sessionToken: string,
  tokens: ProductTokens = processProductTokens,
  fetchImpl: typeof globalThis.fetch = globalThis.fetch,
  timeoutMs: number = UPSTREAM_TIMEOUT_MS,
): Promise<Response> {
  const unreachable = () => bffProblem(503, undefined, MODULE_UNREACHABLE);

  // Before the body: Keycloak checks the token here, so no one without a session fills the memory
  const token = await tokens.get(upstream.api, sessionToken);
  if (!token) return unreachable();

  const body = await wholeBody(request, timeoutMs);
  if (body && 'refused' in body) {
    console.warn('BFF: body not taken:', { api: upstream.api, status: body.refused });
    return bffProblem(body.refused);
  }

  const headers = new Headers(request.headers);
  if (body) headers.set('content-length', String(body.byteLength));
  const send = (withToken: string) =>
    forward(
      {
        method: request.method,
        headers,
        body: body && new Blob([body]).stream(),
        signal: request.signal,
      },
      upstream,
      withToken,
      fetchImpl,
      timeoutMs,
      {
        tagged: sessionToken,
        alsoPass: PRODUCT_RESPONSE_HEADERS,
        unreachableCode: MODULE_UNREACHABLE,
      },
    );

  const first = await send(token);
  if (first.status !== 401) return first;
  const renewed = await tokens.renew(upstream.api, sessionToken, token);
  // The product refused a fresh token moments ago: it is the person it refuses
  if (renewed === token) return first;
  await first.body?.cancel().catch(() => undefined);
  if (!renewed) return unreachable();
  const second = await send(renewed);
  if (second.status === 401) tokens.standRefused(upstream.api, sessionToken, renewed);
  return second;
}
