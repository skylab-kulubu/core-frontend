/** @jest-environment node */

import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { DELETE, GET, OPTIONS, POST } from '@/app/api/bff/[api]/[...path]/route';
import { freezeClock, NOW, PAST_THE_LIMIT, signedInAgo } from '@/test/server/clock';
import {
  EVERY_SECURE_SESSION_COOKIE,
  expiredCookie,
  fakeCookieStore,
} from '@/test/server/cookie-store';
import { saveEnv } from '@/test/server/env';
import { REFRESH_TIMEOUT_MS } from '@/lib/auth/oauth2';
import { processProductTokens } from '@/lib/bff/product-tokens';
import { accessToken, idToken } from '@/test/server/jwt';

jest.mock('next/headers', () => ({
  cookies: jest.fn(),
}));

const PANEL = 'https://admin.yildizskylab.com';
const ISSUER = 'https://e.yildizskylab.com/realms/e-skylab';
const TOKEN_ENDPOINT = `${ISSUER}/protocol/openid-connect/token`;
const CORE = 'http://localhost:8080';

/** What the panel's own page sends with every call (core.ts bffFetch). */
const OWN_PAGE = { 'Sec-Fetch-Site': 'same-origin', 'X-Admin-Request': '1' };

function call(method: string, path: string, headers: Record<string, string> = {}, body?: string) {
  return new NextRequest(`${PANEL}${path}`, {
    method,
    headers: { ...OWN_PAGE, ...(method === 'GET' ? {} : { Origin: PANEL }), ...headers },
    body: method === 'GET' || method === 'HEAD' ? undefined : body,
  });
}

type Seen = { url: string; authorization: string | null; method: string };

/** Stands in for core (and Forms under its host) and Keycloak's token endpoint. */
function network(keycloak: () => Response | Promise<Response> = () => Response.json({})) {
  const upstream: Seen[] = [];
  const refreshes: string[] = [];
  global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === TOKEN_ENDPOINT) {
      refreshes.push(String(init?.body ?? ''));
      return keycloak();
    }
    upstream.push({
      url,
      method: init?.method ?? 'GET',
      authorization: new Headers(init?.headers).get('authorization'),
    });
    return Response.json([{ id: 'e1' }]);
  }) as typeof fetch;
  return { upstream, refreshes };
}

function signedIn(sessionCookies: Record<string, string>) {
  const jar = fakeCookieStore(sessionCookies);
  (cookies as jest.Mock).mockResolvedValue(jar.store);
  return jar;
}

describe('/api/bff/{core|forms}', () => {
  const realFetch = global.fetch;

  afterEach(
    saveEnv(
      'AUTH_COOKIE_SECURE',
      'OAUTH2_ISSUER',
      'OAUTH2_CLIENT_ID',
      'APP_URL',
      'OAUTH2_REDIRECT_URI',
    ),
  );

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    process.env.AUTH_COOKIE_SECURE = 'true';
    process.env.OAUTH2_ISSUER = ISSUER;
    process.env.OAUTH2_CLIENT_ID = 'admin';
    process.env.APP_URL = PANEL;
    delete process.env.OAUTH2_REDIRECT_URI;
    freezeClock();
  });

  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it('calls core with the session’s token from the httpOnly cookie, never handing it to the page', async () => {
    const token = accessToken(300);
    signedIn({ '__Host-auth_token': token, '__Host-session_auth_time': signedInAgo(3600) });
    const { upstream, refreshes } = network();

    const response = await GET(call('GET', '/api/bff/core/v1/events?status=draft'));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ id: 'e1' }]);
    expect(upstream).toEqual([
      { url: `${CORE}/v1/events?status=draft`, method: 'GET', authorization: `Bearer ${token}` },
    ]);
    expect(refreshes).toHaveLength(0);
    expect(JSON.stringify([...response.headers])).not.toContain(token);
    expect(response.headers.get('x-admin-token-tag')).toMatch(/^[A-Za-z0-9_-]{16}$/);
  });

  it('calls Forms under core’s host with the same token', async () => {
    const token = accessToken(300);
    signedIn({ '__Host-auth_token': token, '__Host-session_auth_time': signedInAgo(60) });
    const { upstream } = network();

    const response = await GET(call('GET', '/api/bff/forms/api/admin/forms', {}, undefined));
    expect(response.status).toBe(200);
    expect(upstream[0]).toEqual({
      url: `${CORE}/api/admin/forms/`,
      method: 'GET',
      authorization: `Bearer ${token}`,
    });
  });

  describe('refuses a call from another site before reading the session', () => {
    it.each([
      ['from a sibling subdomain (same site)', 'GET', { 'Sec-Fetch-Site': 'same-site' }],
      ['from another site', 'GET', { 'Sec-Fetch-Site': 'cross-site' }],
      ['without X-Admin-Request (a form or a plain link)', 'POST', { 'X-Admin-Request': '' }],
      ['that writes from another origin', 'POST', { Origin: 'https://evil.yildizskylab.com' }],
    ])('%s', async (_, method, headers) => {
      signedIn({
        '__Host-auth_token': accessToken(300),
        '__Host-session_auth_time': signedInAgo(60),
      });
      const { upstream } = network();
      const handler = method === 'GET' ? GET : POST;

      const response = await handler(call(method, '/api/bff/core/v1/urls', headers, '{}'));

      expect(response.status).toBe(403);
      expect(upstream).toHaveLength(0);
      expect(cookies).not.toHaveBeenCalled();
      expect(response.headers.get('access-control-allow-origin')).toBeNull();
    });
  });

  it.each([
    ['an unknown API', '/api/bff/keycloak/admin/realms', 404],
    ['core’s internal metrics', '/api/bff/core/v1/metrics', 404],
    ['a path with an encoded slash', '/api/bff/core/v1/events/a%2F..%2Fmetrics', 400],
  ])('refuses %s without reading the session', async (_, path, status) => {
    signedIn({
      '__Host-auth_token': accessToken(300),
      '__Host-session_auth_time': signedInAgo(60),
    });
    const { upstream } = network();

    const response = await GET(call('GET', path));

    expect(response.status).toBe(status);
    expect(upstream).toHaveLength(0);
    expect(cookies).not.toHaveBeenCalled();
  });

  it('refuses a Forms method the panel never sends (405)', async () => {
    signedIn({
      '__Host-auth_token': accessToken(300),
      '__Host-session_auth_time': signedInAgo(60),
    });
    const { upstream } = network();
    const response = await DELETE(call('DELETE', '/api/bff/forms/api/admin/forms/f1'));
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD, PUT');
    expect(upstream).toHaveLength(0);
  });

  it('answers 401 without a session, and calls nothing', async () => {
    signedIn({});
    const { upstream, refreshes } = network();

    const response = await GET(call('GET', '/api/bff/core/v1/events'));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      type: 'about:blank',
      title: 'Unauthorized',
      status: 401,
    });
    // No token's tag: that is how the page tells the server's own 401 (go sign in) from core's
    expect(response.headers.get('x-admin-token-tag')).toBeNull();
    expect(upstream).toHaveLength(0);
    expect(refreshes).toHaveLength(0);
  });

  it('passes core’s own 401 on with the token’s tag, so the page does not leave for the login', async () => {
    const token = accessToken(300);
    signedIn({ '__Host-auth_token': token, '__Host-session_auth_time': signedInAgo(60) });
    global.fetch = jest.fn(async () =>
      Response.json({ status: 401, code: 'ticket_qr_invalid' }, { status: 401 }),
    ) as typeof fetch;

    const response = await POST(
      call('POST', '/api/bff/core/v1/door/scan', {}, JSON.stringify({ qr: 'x' })),
    );

    expect(response.status).toBe(401);
    expect(response.headers.get('x-admin-token-tag')).toMatch(/^[\w-]{16}$/);
  });

  it('ignores a legacy unprefixed cookie a sibling subdomain could have planted', async () => {
    signedIn({ auth_token: accessToken(300), session_auth_time: signedInAgo(60) });
    const { upstream } = network();
    const response = await GET(call('GET', '/api/bff/core/v1/events'));
    expect(response.status).toBe(401);
    expect(upstream).toHaveLength(0);
  });

  it('ends a session past the panel’s sign-in limit without refreshing it', async () => {
    const jar = signedIn({
      '__Host-auth_token': accessToken(300),
      '__Host-refresh_token': 'refresh-1',
      '__Host-session_auth_time': signedInAgo(PAST_THE_LIMIT),
    });
    const { upstream, refreshes } = network();

    const response = await GET(call('GET', '/api/bff/core/v1/events'));

    expect(response.status).toBe(401);
    expect(upstream).toHaveLength(0);
    expect(refreshes).toHaveLength(0);
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
  });

  it('refreshes an expired token once for the calls a page starts together, on the server', async () => {
    const authTime = NOW - 3600;
    const jar = signedIn({
      '__Host-auth_token': accessToken(-60),
      '__Host-refresh_token': 'refresh-1',
      '__Host-session_auth_time': String(authTime),
    });
    const fresh = accessToken(300, { jti: 'fresh' });
    const { upstream, refreshes } = network(() =>
      Response.json({
        access_token: fresh,
        refresh_token: 'refresh-2',
        id_token: idToken(authTime),
      }),
    );

    const responses = await Promise.all(
      [
        '/v1/events',
        '/v1/seasons',
        '/v1/teams',
        '/v1/users/me/capabilities',
        '/v1/door/events',
      ].map((path) => GET(call('GET', `/api/bff/core${path}`))),
    );

    expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200, 200]);
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0]).toContain('grant_type=refresh_token');
    expect(upstream.map((seen) => seen.authorization)).toEqual(Array(5).fill(`Bearer ${fresh}`));
    // The new tokens go to the httpOnly cookies, never into an answer the page reads
    expect(jar.sent('__Host-auth_token')?.value).toBe(fresh);
    expect(jar.sent('__Host-auth_token')?.httpOnly).toBe(true);
    expect(jar.sent('__Host-refresh_token')?.value).toBe('refresh-2');
    for (const response of responses) {
      expect(JSON.stringify([...response.headers])).not.toContain(fresh);
    }
  });

  it('ends the session when Keycloak refuses the refresh token', async () => {
    const jar = signedIn({
      '__Host-auth_token': accessToken(-60),
      '__Host-refresh_token': 'revoked',
      '__Host-session_auth_time': signedInAgo(3600),
    });
    const { upstream } = network(() =>
      Response.json(
        { error: 'invalid_grant', error_description: 'Session not active' },
        { status: 400 },
      ),
    );

    const response = await GET(call('GET', '/api/bff/core/v1/events'));

    expect(response.status).toBe(401);
    expect(upstream).toHaveLength(0);
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
    for (const name of jar.sentNames()) expect(jar.sent(name)).toEqual(expiredCookie());
  });

  it('keeps the session when Keycloak cannot be reached, since the refresh token may still be good (503, not 401)', async () => {
    const jar = signedIn({
      '__Host-auth_token': accessToken(-60),
      '__Host-refresh_token': 'refresh-1',
      '__Host-session_auth_time': signedInAgo(3600),
    });
    network(() => Promise.reject(new TypeError('fetch failed')));

    const response = await GET(call('GET', '/api/bff/core/v1/events'));

    // Not 401: the page leaves for the login only when the session is over
    expect(response.status).toBe(503);
    expect(response.headers.get('content-type')).toBe('application/problem+json');
    expect(jar.sentNames()).toEqual([]);
    // The log names the kind of failure, nothing of the token
    expect(console.warn).toHaveBeenCalledWith('Session: the token could not be refreshed now:', {
      error: 'TypeError',
    });
    expect(JSON.stringify(jest.mocked(console.warn).mock.calls)).not.toContain('refresh-1');
  });

  it('keeps the session when Keycloak does not answer the refresh in time', async () => {
    const jar = signedIn({
      '__Host-auth_token': accessToken(-60),
      '__Host-refresh_token': 'refresh-1',
      '__Host-session_auth_time': signedInAgo(3600),
    });
    const deadlines: number[] = [];
    jest.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      deadlines.push(ms);
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), 10);
      return controller.signal;
    });
    global.fetch = jest.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(init.signal?.reason));
        }),
    ) as typeof fetch;

    const response = await GET(call('GET', '/api/bff/core/v1/events'));

    expect(deadlines).toEqual([REFRESH_TIMEOUT_MS]);
    expect(response.status).toBe(503);
    expect(jar.sentNames()).toEqual([]);
  });

  describe('skynotify', () => {
    const NOTIFY = 'https://notify.test';
    const ACCESS = '/api/bff/skynotify/v1/me/access';
    let restore: () => void;

    /** Stands in for Keycloak's token endpoint (`exchange`), SkyNotify and core. */
    function products(exchange: (form: URLSearchParams) => Response) {
      const forms: Record<string, string>[] = [];
      const upstream: Seen[] = [];
      global.fetch = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === TOKEN_ENDPOINT) {
          const form = new URLSearchParams(String(init?.body));
          forms.push(Object.fromEntries(form));
          return exchange(form);
        }
        upstream.push({
          url,
          method: init?.method ?? 'GET',
          authorization: new Headers(init?.headers).get('authorization'),
        });
        return Response.json({ entry: 'roles' });
      }) as typeof fetch;
      return { forms, upstream };
    }

    const notifyToken = () => accessToken(300, { aud: 'skynotify', azp: 'admin', jti: 'n1' });
    const traded = (token: string) =>
      Response.json({ access_token: token, expires_in: 300, id_token: 'the.id.token' });
    const noScopeYet = () => Response.json({ error: 'invalid_request' }, { status: 400 });

    beforeEach(() => {
      restore = saveEnv('SKYNOTIFY_API_URL', 'OAUTH2_CLIENT_SECRET');
      process.env.SKYNOTIFY_API_URL = NOTIFY;
      process.env.OAUTH2_CLIENT_SECRET = 'client-secret';
      processProductTokens.clear();
    });

    afterEach(() => restore());

    it('calls SkyNotify with a token traded for it, once for the calls a page starts together', async () => {
      const token = accessToken(300);
      signedIn({ '__Host-auth_token': token, '__Host-session_auth_time': signedInAgo(60) });
      const forNotify = notifyToken();
      const { forms, upstream } = products(() => traded(forNotify));

      const responses = await Promise.all([1, 2, 3, 4].map(() => GET(call('GET', ACCESS))));

      expect(responses.map((response) => response.status)).toEqual([200, 200, 200, 200]);
      expect(forms).toEqual([
        {
          grant_type: 'urn:ietf:params:oauth:grant-type:token-exchange',
          subject_token: token,
          subject_token_type: 'urn:ietf:params:oauth:token-type:access_token',
          audience: 'skynotify',
          scope: 'openid profile email admin-panel-skynotify-audience admin-panel-skynotify-roles',
          client_id: 'admin',
          client_secret: 'client-secret',
        },
      ]);
      expect(upstream).toEqual(
        Array(4).fill({
          url: `${NOTIFY}/v1/me/access`,
          method: 'GET',
          authorization: `Bearer ${forNotify}`,
        }),
      );
      for (const response of responses) {
        const seen = JSON.stringify([...response.headers]) + (await response.text());
        for (const secret of [token, forNotify, 'the.id.token', 'client-secret']) {
          expect(seen).not.toContain(secret);
        }
      }
    });

    it('says the module cannot be reached when Keycloak trades no token; core stays as it is', async () => {
      const token = accessToken(300);
      const jar = signedIn({
        '__Host-auth_token': token,
        '__Host-session_auth_time': signedInAgo(60),
      });
      const { upstream } = products(noScopeYet);

      const [notify, core] = await Promise.all([
        GET(call('GET', ACCESS)),
        GET(call('GET', '/api/bff/core/v1/events')),
      ]);

      expect(notify.status).toBe(503);
      expect(await notify.json()).toMatchObject({ code: 'module_unreachable' });
      expect(core.status).toBe(200);
      // The session's own token goes to core alone, never to SkyNotify
      expect(upstream).toEqual([
        { url: `${CORE}/v1/events`, method: 'GET', authorization: `Bearer ${token}` },
      ]);
      expect(jar.sentNames()).toEqual([]);
      expect(JSON.stringify(jest.mocked(console.warn).mock.calls)).not.toContain(token);
    });

    it('says so in the log when SkyNotify’s address is broken, without the address', async () => {
      process.env.SKYNOTIFY_API_URL = 'https://u:gizli@notify.test';
      signedIn({
        '__Host-auth_token': accessToken(300),
        '__Host-session_auth_time': signedInAgo(60),
      });
      const { forms, upstream } = products(() => traded(notifyToken()));

      const response = await GET(call('GET', ACCESS));

      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ code: 'module_unreachable' });
      expect(jest.mocked(console.error).mock.calls).toEqual([
        ['BFF: a setting holds no usable address:', 'SKYNOTIFY_API_URL'],
      ]);
      expect([...forms, ...upstream]).toEqual([]);
    });

    it('trades nothing without a session, past the sign-in limit, or for another site', async () => {
      const { forms, upstream } = products(() => traded(notifyToken()));
      signedIn({});
      expect((await GET(call('GET', ACCESS))).status).toBe(401);
      signedIn({
        '__Host-auth_token': accessToken(300),
        '__Host-session_auth_time': signedInAgo(PAST_THE_LIMIT),
      });
      expect((await GET(call('GET', ACCESS))).status).toBe(401);
      signedIn({
        '__Host-auth_token': accessToken(300),
        '__Host-session_auth_time': signedInAgo(60),
      });
      const sibling = { 'Sec-Fetch-Site': 'same-site' };
      expect((await GET(call('GET', ACCESS, sibling))).status).toBe(403);
      const evil = { Origin: 'https://evil.yildizskylab.com' };
      const write = call('POST', '/api/bff/skynotify/v1/mail_tasks', evil, '{}');
      expect((await POST(write)).status).toBe(403);
      expect((await GET(call('GET', '/api/bff/skynotify/v1/me/inbox'))).status).toBe(404);
      expect(forms).toEqual([]);
      expect(upstream).toEqual([]);
    });
  });

  it('answers a preflight with 405 and no CORS headers', () => {
    const response = OPTIONS();
    expect(response.status).toBe(405);
    expect(response.headers.get('allow')).toBe('GET, HEAD, POST, PUT, PATCH, DELETE');
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    expect(response.headers.get('access-control-allow-headers')).toBeNull();
  });
});
