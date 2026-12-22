/** @jest-environment node */

import { tokenTag, type ForwardedRequest } from '@/lib/bff/forward';
import { forwardToProduct, MAX_PRODUCT_BODY_BYTES } from '@/lib/bff/product';
import { createProductTokens, type ProductTokens } from '@/lib/bff/product-tokens';
import { saveEnv } from '@/test/server/env';
import { accessToken } from '@/test/server/jwt';

const UPSTREAM = { api: 'skynotify' as const, url: 'https://notify.test/v1/mail_tasks' };
const SESSION = 'panel.token.sig';

function incoming(
  method: string,
  headers: Record<string, string> = {},
  body: BodyInit | null = null,
): ForwardedRequest {
  const request = new Request('https://admin.test/api/bff/skynotify/v1/mail_tasks', {
    method,
    headers,
    body,
    ...(body !== null ? { duplex: 'half' } : {}),
  } as RequestInit);
  return { method, headers: request.headers, body: request.body, signal: request.signal };
}

function tokens(first: string | null, renewed: string | null = null) {
  return {
    get: jest.fn(async () => first),
    renew: jest.fn(async () => renewed),
    standRefused: jest.fn(),
    drop: jest.fn(),
    clear: jest.fn(),
    size: jest.fn(() => 0),
  } satisfies ProductTokens;
}

type Seen = { authorization: string | null; body: string; length: string | null };

/** The product: one answer after another, the last one repeated. */
function product(...answers: (() => Response | Promise<Response>)[]) {
  const seen: Seen[] = [];
  const fetchImpl = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    seen.push({
      authorization: headers.get('authorization'),
      body: init?.body ? await new Response(init.body).text() : '',
      length: headers.get('content-length'),
    });
    return answers[Math.min(seen.length, answers.length) - 1]();
  }) as unknown as typeof fetch;
  return { seen, fetchImpl };
}

const unauthorized = () => Response.json({ code: 'server.unauthorized' }, { status: 401 });

describe('forwardToProduct', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('calls the product with its own token, and the page sees neither token', async () => {
    const { seen, fetchImpl } = product(() =>
      Response.json([{ id: 't1' }], {
        headers: {
          'X-Total-Count': '42',
          'Set-Cookie': 'notify=1',
          'WWW-Authenticate': 'Bearer',
          'X-Internal': 'x',
        },
      }),
    );
    const response = await forwardToProduct(
      incoming('GET', { Authorization: 'Bearer from-the-page', Cookie: 'a=1' }),
      UPSTREAM,
      SESSION,
      tokens('product.token'),
      fetchImpl,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ id: 't1' }]);
    expect(seen).toEqual([{ authorization: 'Bearer product.token', body: '', length: null }]);
    expect(response.headers.get('x-total-count')).toBe('42');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('www-authenticate')).toBeNull();
    expect(response.headers.get('x-internal')).toBeNull();
    // The panel token's tag, so that a new product token does not look like a renewed session
    expect(response.headers.get('x-admin-token-tag')).toBe(tokenTag(SESSION));
    expect(JSON.stringify([...response.headers])).not.toMatch(/product\.token|panel\.token/);
  });

  it('answers 503 with its own code when Keycloak gives no token, and calls nothing', async () => {
    const { seen, fetchImpl } = product(() => Response.json({}));
    const response = await forwardToProduct(
      incoming('POST', {}, '{}'),
      UPSTREAM,
      SESSION,
      tokens(null),
      fetchImpl,
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      type: 'about:blank',
      title: 'Service Unavailable',
      status: 503,
      code: 'module_unreachable',
    });
    expect(seen).toEqual([]);
  });

  it('sends a refused call once more, its body with it, with a new token', async () => {
    const { seen, fetchImpl } = product(unauthorized, () =>
      Response.json({ id: 't1' }, { status: 201 }),
    );
    const held = tokens('old.token', 'new.token');
    const response = await forwardToProduct(
      incoming('POST', { 'Content-Type': 'application/json' }, '{"ad":"ş"}'),
      UPSTREAM,
      SESSION,
      held,
      fetchImpl,
    );
    expect(response.status).toBe(201);
    expect(seen).toEqual([
      { authorization: 'Bearer old.token', body: '{"ad":"ş"}', length: '11' },
      { authorization: 'Bearer new.token', body: '{"ad":"ş"}', length: '11' },
    ]);
    expect(held.renew.mock.calls).toEqual([['skynotify', SESSION, 'old.token']]);
  });

  it('passes a second refusal on, with the tag: not the end of the panel’s session', async () => {
    const { seen, fetchImpl } = product(unauthorized);
    const response = await forwardToProduct(
      incoming('GET'),
      UPSTREAM,
      SESSION,
      tokens('old.token', 'new.token'),
      fetchImpl,
    );
    expect(response.status).toBe(401);
    expect(response.headers.get('x-admin-token-tag')).toBe(tokenTag(SESSION));
    expect(seen).toHaveLength(2);
  });

  it('calls once and trades nothing while a lasting refusal stands', async () => {
    const restore = saveEnv('OAUTH2_CLIENT_ID');
    process.env.OAUTH2_CLIENT_ID = 'admin';
    let made = 0;
    const exchange = jest.fn(async () => {
      made += 1;
      const claims = { aud: 'skynotify', azp: 'admin', jti: `p${made}` };
      return { accessToken: accessToken(300, claims), expiresIn: 300 };
    });
    const held = createProductTokens(exchange);
    const session = accessToken(300);
    const { seen, fetchImpl } = product(unauthorized);
    const ask = () => forwardToProduct(incoming('GET'), UPSTREAM, session, held, fetchImpl);

    expect((await ask()).status).toBe(401);
    expect([seen.length, made]).toEqual([2, 2]);
    for (let i = 0; i < 3; i += 1) {
      const response = await ask();
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ code: 'server.unauthorized' });
    }
    expect([seen.length, made]).toEqual([5, 2]);
    restore();
  });

  it('answers 503 when Keycloak gives no second token', async () => {
    const { seen, fetchImpl } = product(unauthorized);
    const response = await forwardToProduct(
      incoming('GET'),
      UPSTREAM,
      SESSION,
      tokens('old.token', null),
      fetchImpl,
    );
    expect(response.status).toBe(503);
    expect(seen).toHaveLength(1);
  });

  it.each([403, 409, 503])('passes the product’s own %s on without a new token', async (status) => {
    const { fetchImpl } = product(() => Response.json({ code: 'x.y' }, { status }));
    const held = tokens('product.token');
    const response = await forwardToProduct(incoming('GET'), UPSTREAM, SESSION, held, fetchImpl);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ code: 'x.y' });
    expect(held.renew).not.toHaveBeenCalled();
  });

  it('names a product that does not answer unreachable, with nothing of the error', async () => {
    const { fetchImpl } = product(() => Promise.reject(new TypeError('ECONNREFUSED 10.0.0.5')));
    const response = await forwardToProduct(
      incoming('GET'),
      UPSTREAM,
      SESSION,
      tokens('product.token'),
      fetchImpl,
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ code: 'module_unreachable' });
    const logged = JSON.stringify(jest.mocked(console.warn).mock.calls);
    expect(logged).not.toMatch(/10\.0\.0\.5|product\.token|panel\.token|notify\.test/);
  });

  it.each([
    ['declared too large', { 'Content-Length': String(MAX_PRODUCT_BODY_BYTES + 1) }, 'x', 413],
    ['with a malformed length', { 'Content-Length': '1e3' }, 'x', 400],
    ['running past the limit', {}, new Uint8Array(MAX_PRODUCT_BODY_BYTES + 1), 413],
  ])('refuses a body %s before calling the product', async (_, headers, body, status) => {
    const { seen, fetchImpl } = product(() => Response.json({}));
    const response = await forwardToProduct(
      incoming('POST', headers as Record<string, string>, body),
      UPSTREAM,
      SESSION,
      tokens('product.token'),
      fetchImpl,
    );
    expect(response.status).toBe(status);
    expect(seen).toEqual([]);
  });

  it('gives up on a body that stops arriving', async () => {
    const { seen, fetchImpl } = product(() => Response.json({}));
    const stuck = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(new Uint8Array(8)),
    });
    const response = await forwardToProduct(
      { ...incoming('POST'), body: stuck },
      UPSTREAM,
      SESSION,
      tokens('product.token'),
      fetchImpl,
      20,
    );
    expect(response.status).toBe(504);
    expect(seen).toEqual([]);
  });

  it('streams a large answer instead of holding it', async () => {
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(new Uint8Array(64 * 1024));
      },
    });
    const { fetchImpl } = product(() => new Response(endless));
    const response = await forwardToProduct(
      incoming('GET'),
      UPSTREAM,
      SESSION,
      tokens('product.token'),
      fetchImpl,
    );
    const reader = response.body!.getReader();
    expect((await reader.read()).value?.byteLength).toBe(64 * 1024);
    expect(sent).toBeLessThan(10);
    await reader.cancel();
  });
});
