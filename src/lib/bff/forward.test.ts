/** @jest-environment node */

import { createHash } from 'node:crypto';
import {
  bffProblem,
  forward,
  MAX_BODY_BYTES,
  tokenTag,
  type ForwardedRequest,
} from '@/lib/bff/forward';

const UPSTREAM = { api: 'core' as const, url: 'https://api.test/v1/events?x=1' };
const TOKEN = 'header.payload.signature';

type Seen = { url: string; init: RequestInit & { duplex?: string } };

function upstream(answer: () => Response | Promise<Response>) {
  const seen: Seen[] = [];
  const fetchImpl = jest.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
    seen.push({ url: String(url), init: init ?? {} });
    return answer();
  }) as unknown as typeof fetch;
  return { seen, fetchImpl };
}

function incoming(
  method: string,
  headers: Record<string, string> = {},
  body: string | Uint8Array | null = null,
): ForwardedRequest {
  const request = new Request('https://admin.test/api/bff/core/v1/events?x=1', {
    method,
    headers,
    body,
    // Node's Request needs this for a body
    ...(body !== null ? { duplex: 'half' } : {}),
  } as RequestInit);
  return { method, headers: request.headers, body: request.body, signal: request.signal };
}

async function sentBody(init: RequestInit): Promise<string> {
  return new Response(init.body as BodyInit).text();
}

describe('forward', () => {
  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('puts the session’s token on the call and passes only the headers the API reads', async () => {
    const { seen, fetchImpl } = upstream(() => Response.json([]));
    await forward(
      incoming('GET', {
        Accept: 'application/json',
        'Accept-Language': 'tr',
        'If-None-Match': '"3"',
        Cookie: '__Host-auth_token=browser; __Host-refresh_token=r',
        Authorization: 'Bearer from-the-page',
        'X-Admin-Request': '1',
        'X-Forwarded-Host': 'evil.test',
        Origin: 'https://admin.test',
        Referer: 'https://admin.test/events',
      }),
      UPSTREAM,
      TOKEN,
      fetchImpl,
    );
    expect(seen).toHaveLength(1);
    expect(seen[0].url).toBe(UPSTREAM.url);
    const headers = new Headers(seen[0].init.headers);
    expect(Object.fromEntries(headers)).toEqual({
      accept: 'application/json',
      'accept-language': 'tr',
      'if-none-match': '"3"',
      authorization: `Bearer ${TOKEN}`,
    });
    expect(seen[0].init.redirect).toBe('manual');
    expect(seen[0].init.body).toBeUndefined();
  });

  it('passes a write’s body, its type, If-Match and Idempotency-Key on', async () => {
    const { seen, fetchImpl } = upstream(() => Response.json({ ok: true }, { status: 201 }));
    const body = JSON.stringify({ title: 'Atölye' });
    const response = await forward(
      incoming(
        'PATCH',
        {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
          'If-Match': '"4"',
          'Idempotency-Key': 'k-1',
        },
        body,
      ),
      UPSTREAM,
      TOKEN,
      fetchImpl,
    );
    expect(response.status).toBe(201);
    const headers = new Headers(seen[0].init.headers);
    expect(headers.get('content-type')).toBe('application/json');
    expect(headers.get('content-length')).toBe(String(Buffer.byteLength(body)));
    expect(headers.get('if-match')).toBe('"4"');
    expect(headers.get('idempotency-key')).toBe('k-1');
    expect(seen[0].init.duplex).toBe('half');
    expect(await sentBody(seen[0].init)).toBe(body);
  });

  it('refuses a body declared larger than core accepts before calling it', async () => {
    const { seen, fetchImpl } = upstream(() => Response.json({}));
    const response = await forward(
      incoming('POST', { 'Content-Length': String(MAX_BODY_BYTES + 1) }, 'x'),
      UPSTREAM,
      TOKEN,
      fetchImpl,
    );
    expect(response.status).toBe(413);
    expect(seen).toHaveLength(0);
  });

  it('refuses a malformed Content-Length before calling the API', async () => {
    const { seen, fetchImpl } = upstream(() => Response.json({}));
    const response = await forward(
      incoming('POST', { 'Content-Length': '-1' }, 'x'),
      UPSTREAM,
      TOKEN,
      fetchImpl,
    );
    expect(response.status).toBe(400);
    expect(seen).toHaveLength(0);
  });

  it('cuts a body that runs past the limit without declaring its length (413)', async () => {
    const fetchImpl = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      // Reading the body the way the API would: the stream fails past the limit
      await new Response(init?.body as BodyInit).arrayBuffer();
      return Response.json({});
    }) as unknown as typeof fetch;
    const big = new Uint8Array(MAX_BODY_BYTES + 1);
    const request = incoming('POST', {}, big);
    const response = await forward(
      { ...request, headers: new Headers() },
      UPSTREAM,
      TOKEN,
      fetchImpl,
    );
    expect(response.status).toBe(413);
  });

  it('answers with the API’s status, body and the headers the page reads, never its cookies', async () => {
    const { fetchImpl } = upstream(
      () =>
        new Response(
          '{"title":"Precondition Failed","status":412,"code":"news_version_conflict"}',
          {
            status: 412,
            headers: {
              'Content-Type': 'application/problem+json',
              ETag: '"5"',
              'Retry-After': '3',
              'Set-Cookie': 'core=1; Path=/',
              'Content-Encoding': 'gzip',
              'Access-Control-Allow-Origin': '*',
              Server: 'fiber',
            },
          },
        ),
    );
    const response = await forward(incoming('GET'), UPSTREAM, TOKEN, fetchImpl);
    expect(response.status).toBe(412);
    expect(await response.json()).toEqual({
      title: 'Precondition Failed',
      status: 412,
      code: 'news_version_conflict',
    });
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    expect(response.headers.get('etag')).toBe('"5"');
    expect(response.headers.get('retry-after')).toBe('3');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('content-encoding')).toBeNull();
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('server')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
  });

  it('passes a file’s name on (exports)', async () => {
    const { fetchImpl } = upstream(
      () =>
        new Response('a;b\n', {
          headers: {
            'Content-Type': 'text/csv',
            'Content-Disposition': 'attachment; filename="katilimcilar.csv"',
          },
        }),
    );
    const response = await forward(incoming('GET'), UPSTREAM, TOKEN, fetchImpl);
    expect(response.headers.get('content-disposition')).toBe(
      'attachment; filename="katilimcilar.csv"',
    );
    expect(await response.text()).toBe('a;b\n');
  });

  it('names the token it used by a short hash, never the token', async () => {
    const { fetchImpl } = upstream(() => Response.json({}));
    const response = await forward(incoming('GET'), UPSTREAM, TOKEN, fetchImpl);
    const tag = response.headers.get('x-admin-token-tag');
    expect(tag).toBe(createHash('sha256').update(TOKEN).digest('base64url').slice(0, 16));
    expect(tag).toBe(tokenTag(TOKEN));
    expect(tokenTag('another')).not.toBe(tag);
    const everything = JSON.stringify([...response.headers]);
    expect(everything).not.toContain(TOKEN);
  });

  it('does not follow a redirect (502): no API the page calls answers one', async () => {
    const { fetchImpl } = upstream(
      () => new Response(null, { status: 302, headers: { Location: 'https://evil.test/' } }),
    );
    const response = await forward(incoming('GET'), UPSTREAM, TOKEN, fetchImpl);
    expect(response.status).toBe(502);
    expect(response.headers.get('location')).toBeNull();
  });

  it('answers 502 when the API cannot be reached, with nothing of the error', async () => {
    const { fetchImpl } = upstream(() =>
      Promise.reject(new TypeError('connect ECONNREFUSED 10.0.0.5')),
    );
    const response = await forward(incoming('GET'), UPSTREAM, TOKEN, fetchImpl);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('10.0.0.5');
  });

  it('answers a HEAD and a 204 without a body', async () => {
    const head = await forward(
      incoming('HEAD'),
      UPSTREAM,
      TOKEN,
      upstream(() => new Response(null, { status: 200 })).fetchImpl,
    );
    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    const deleted = await forward(
      incoming('DELETE'),
      UPSTREAM,
      TOKEN,
      upstream(() => new Response(null, { status: 204 })).fetchImpl,
    );
    expect(deleted.status).toBe(204);
    expect(deleted.body).toBeNull();
  });

  it('answers 504 when the API has not started its answer in time', async () => {
    let signal: AbortSignal | undefined;
    const fetchImpl = jest.fn(
      (_url: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init?.signal ?? undefined;
          signal?.addEventListener('abort', () => reject(signal?.reason));
        }),
    ) as unknown as typeof fetch;
    const response = await forward(incoming('GET'), UPSTREAM, TOKEN, fetchImpl, 20);
    expect(response.status).toBe(504);
    expect(signal?.aborted).toBe(true);
  });

  it('keeps an answer that takes longer than the timeout while it keeps moving (an export)', async () => {
    const encoder = new TextEncoder();
    const fetchImpl = jest.fn(async () => {
      let sent = 0;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          const next = () => {
            controller.enqueue(encoder.encode(`${sent};`));
            sent += 1;
            if (sent === 20) controller.close();
            else setTimeout(next, 10);
          };
          next();
        },
      });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/csv' } });
    }) as unknown as typeof fetch;
    const started = Date.now();
    const response = await forward(incoming('GET'), UPSTREAM, TOKEN, fetchImpl, 80);
    const text = await response.text();
    expect(Date.now() - started).toBeGreaterThan(80);
    expect(text.split(';').filter(Boolean)).toHaveLength(20);
  });

  it('cuts an answer that stops moving in the middle of its body', async () => {
    let signal: AbortSignal | undefined;
    const fetchImpl = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('a;b\n'));
          signal?.addEventListener('abort', () => controller.error(signal?.reason));
        },
      });
      return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/csv' } });
    }) as unknown as typeof fetch;
    const response = await forward(incoming('GET'), UPSTREAM, TOKEN, fetchImpl, 20);
    expect(response.status).toBe(200);
    await expect(response.text()).rejects.toThrow();
    expect(signal?.aborted).toBe(true);
  });

  it('keeps an upload that takes longer than the timeout while it keeps moving', async () => {
    let sent = 0;
    const upload = new ReadableStream<Uint8Array>({
      start(controller) {
        const next = () => {
          controller.enqueue(new Uint8Array(1024));
          sent += 1;
          if (sent === 20) controller.close();
          else setTimeout(next, 10);
        };
        next();
      },
    });
    let received = 0;
    const fetchImpl = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      received = (await new Response(init?.body as BodyInit).arrayBuffer()).byteLength;
      return Response.json({ id: 'm1' }, { status: 201 });
    }) as unknown as typeof fetch;
    const request = incoming('POST', { 'Content-Type': 'application/octet-stream' });
    const response = await forward({ ...request, body: upload }, UPSTREAM, TOKEN, fetchImpl, 80);
    expect(response.status).toBe(201);
    expect(received).toBe(20 * 1024);
  });

  it('logs its own failures by API, method and status, never the address or the token', async () => {
    const warn = jest.mocked(console.warn);
    const { fetchImpl } = upstream(() =>
      Promise.reject(new TypeError('connect ECONNREFUSED 10.0.0.5')),
    );
    await forward(incoming('GET'), UPSTREAM, TOKEN, fetchImpl);
    expect(warn).toHaveBeenCalledWith('BFF: call failed:', {
      api: 'core',
      method: 'GET',
      status: 502,
      error: 'TypeError',
    });
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).not.toContain(TOKEN);
    expect(logged).not.toContain('api.test');
    expect(logged).not.toContain('10.0.0.5');
  });

  it('gives up with the page: the call is cancelled when the browser goes away', async () => {
    const controller = new AbortController();
    let signal: AbortSignal | undefined;
    const fetchImpl = jest.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      signal = init?.signal ?? undefined;
      controller.abort();
      throw new DOMException('aborted', 'AbortError');
    }) as unknown as typeof fetch;
    const response = await forward(
      { ...incoming('GET'), signal: controller.signal },
      UPSTREAM,
      TOKEN,
      fetchImpl,
    );
    expect(signal?.aborted).toBe(true);
    expect(response.status).toBe(502);
  });
});

describe('bffProblem', () => {
  it('answers problem+json with the status alone', async () => {
    const response = bffProblem(401);
    expect(response.status).toBe(401);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    expect(await response.json()).toEqual({
      type: 'about:blank',
      title: 'Unauthorized',
      status: 401,
    });
  });
});
