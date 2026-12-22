/** @jest-environment node */

import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/auth/logout/route';
import {
  EVERY_SECURE_SESSION_COOKIE,
  expiredCookie,
  fakeCookieStore,
} from '@/test/server/cookie-store';
import { saveEnv } from '@/test/server/env';
import { processProductTokens } from '@/lib/bff/product-tokens';
import { accessToken } from '@/test/server/jwt';

jest.mock('next/headers', () => ({
  cookies: jest.fn(),
}));

const ISSUER = 'https://e.yildizskylab.com/realms/e-skylab';
const LOGOUT_ENDPOINT = `${ISSUER}/protocol/openid-connect/logout`;

/** Stands in for Keycloak's logout endpoint on the network boundary. */
function fakeKeycloak(answer: () => Response | Promise<Response>): jest.Mock {
  const endpoint = jest.fn(async (_url: string, _init?: RequestInit) => answer());
  global.fetch = endpoint as unknown as typeof fetch;
  return endpoint;
}

/** The form fields of the one request Keycloak received. */
function sentForm(endpoint: jest.Mock): Record<string, string> {
  const [, init] = endpoint.mock.calls[0] as [string, RequestInit];
  return Object.fromEntries(new URLSearchParams(String(init.body)));
}

function signOut(origin: string | null = 'https://admin.yildizskylab.com') {
  return POST(
    new NextRequest('https://admin.yildizskylab.com/api/auth/logout', {
      method: 'POST',
      headers: origin ? { origin } : {},
    }),
  );
}

describe('OAuth logout route', () => {
  const realFetch = global.fetch;

  afterEach(
    saveEnv(
      'AUTH_COOKIE_SECURE',
      'OAUTH2_ISSUER',
      'OAUTH2_CLIENT_ID',
      'OAUTH2_CLIENT_SECRET',
      'APP_URL',
      'OAUTH2_REDIRECT_URI',
    ),
  );

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env.OAUTH2_ISSUER = ISSUER;
    process.env.OAUTH2_CLIENT_ID = 'superadmin';
    process.env.OAUTH2_CLIENT_SECRET = 'client-secret';
    delete process.env.APP_URL;
    delete process.env.OAUTH2_REDIRECT_URI;
    fakeKeycloak(() => new Response(null, { status: 204 }));
  });

  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it('forgets the product tokens of the session, once Keycloak has ended it', async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    const session = accessToken(300);
    const steps: string[] = [];
    fakeKeycloak(() => {
      steps.push('keycloak');
      return new Response(null, { status: 204 });
    });
    const drop = jest
      .spyOn(processProductTokens, 'drop')
      .mockImplementation(() => void steps.push('drop'));
    const jar = fakeCookieStore({
      '__Host-auth_token': session,
      '__Host-refresh_token': 'refresh-1',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    expect((await signOut()).status).toBe(200);
    expect(drop.mock.calls).toEqual([[session]]);
    expect(steps).toEqual(['keycloak', 'drop']);
  });

  it('expires the __Host- session cookies and the legacy unprefixed ones', async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    const jar = fakeCookieStore({
      '__Host-auth_token': 'access-1',
      '__Host-refresh_token': 'refresh-1',
      auth_token: 'old-access',
      refresh_token: 'old-refresh',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await signOut();

    expect(response.status).toBe(200);
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
    for (const name of jar.sentNames()) {
      expect(jar.sent(name)).toEqual(expiredCookie());
    }
  });

  it('expires every plain session cookie on local http', async () => {
    process.env.AUTH_COOKIE_SECURE = 'false';
    const jar = fakeCookieStore({ auth_token: 'access-1', refresh_token: 'refresh-1' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await POST(
      new NextRequest('http://localhost:3000/api/auth/logout', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
      }),
    );

    expect(response.status).toBe(200);
    expect(jar.sentNames()).toEqual([
      'access_token',
      'auth_token',
      'refresh_token',
      'session_auth_time',
      'token',
    ]);
    for (const name of jar.sentNames()) {
      expect(jar.sent(name)).toEqual(expiredCookie({ secure: false }));
    }
  });

  it('ends the Keycloak session with the refresh token before it clears the cookies', async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    const jar = fakeCookieStore({
      '__Host-auth_token': 'access-1',
      '__Host-refresh_token': 'refresh-1',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    let clearedBeforeKeycloak: string[] | null = null;
    const endpoint = fakeKeycloak(() => {
      clearedBeforeKeycloak = jar.sentNames();
      return new Response(null, { status: 204 });
    });

    const response = await signOut();

    expect(response.status).toBe(200);
    expect(endpoint).toHaveBeenCalledTimes(1);
    expect(endpoint.mock.calls[0][0]).toBe(LOGOUT_ENDPOINT);
    expect(endpoint.mock.calls[0][1]).toMatchObject({ method: 'POST' });
    expect(sentForm(endpoint)).toEqual({
      client_id: 'superadmin',
      client_secret: 'client-secret',
      refresh_token: 'refresh-1',
    });
    expect(clearedBeforeKeycloak).toEqual([]);
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('leaves out the client secret for a public client', async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    delete process.env.OAUTH2_CLIENT_SECRET;
    const jar = fakeCookieStore({ '__Host-refresh_token': 'refresh-1' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    const endpoint = fakeKeycloak(() => new Response(null, { status: 204 }));

    await signOut();

    expect(sentForm(endpoint)).toEqual({ client_id: 'superadmin', refresh_token: 'refresh-1' });
  });

  it('signs out in the browser without calling Keycloak when there is no refresh token', async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    const jar = fakeCookieStore({ '__Host-auth_token': 'access-1', refresh_token: 'planted' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    const endpoint = fakeKeycloak(() => new Response(null, { status: 204 }));

    const response = await signOut();

    expect(response.status).toBe(200);
    expect(endpoint).not.toHaveBeenCalled();
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
  });

  it('treats a session Keycloak already ended as signed out, without an error', async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    const jar = fakeCookieStore({ '__Host-refresh_token': 'expired-refresh' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    fakeKeycloak(() =>
      Response.json(
        { error: 'invalid_grant', error_description: 'Session not active' },
        { status: 400 },
      ),
    );

    const response = await signOut();

    expect(response.status).toBe(200);
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
    expect(console.error).not.toHaveBeenCalled();
  });

  it('clears the cookies and logs only the status and error code when Keycloak refuses', async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    const jar = fakeCookieStore({ '__Host-refresh_token': 'refresh-1' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    fakeKeycloak(() =>
      Response.json(
        { error: 'unauthorized_client', error_description: 'refresh-1 for ayse@example.com' },
        { status: 401 },
      ),
    );

    const response = await signOut();

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
    expect(console.error).toHaveBeenCalledWith(
      'Logout: Keycloak session not ended:',
      'Keycloak logout failed: 401 unauthorized_client',
    );
    const logged = JSON.stringify((console.error as jest.Mock).mock.calls);
    expect(logged).not.toContain('refresh-1');
    expect(logged).not.toContain('example.com');
  });

  it('clears the cookies when Keycloak cannot be reached', async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    const jar = fakeCookieStore({ '__Host-refresh_token': 'refresh-1' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    fakeKeycloak(() => {
      throw new TypeError('fetch failed');
    });

    const response = await signOut();

    expect(response.status).toBe(200);
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
    expect(console.error).toHaveBeenCalledWith(
      'Logout: Keycloak session not ended:',
      'fetch failed',
    );
  });

  it('clears the cookies without calling Keycloak when the issuer is not configured', async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    delete process.env.OAUTH2_ISSUER;
    const jar = fakeCookieStore({ '__Host-refresh_token': 'refresh-1' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    const endpoint = fakeKeycloak(() => new Response(null, { status: 204 }));

    const response = await signOut();

    expect(response.status).toBe(200);
    expect(endpoint).not.toHaveBeenCalled();
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
  });

  it("accepts the panel's own page behind the proxy, where Next sees 0.0.0.0:3000", async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    process.env.APP_URL = 'https://admin.yildizskylab.com';
    const jar = fakeCookieStore({ '__Host-refresh_token': 'refresh-1' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    const endpoint = fakeKeycloak(() => new Response(null, { status: 204 }));

    const response = await POST(
      new NextRequest('http://0.0.0.0:3000/api/auth/logout', {
        method: 'POST',
        headers: { origin: 'https://admin.yildizskylab.com' },
      }),
    );

    expect(response.status).toBe(200);
    expect(endpoint).toHaveBeenCalledTimes(1);
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
  });

  it("takes the panel's address from OAUTH2_REDIRECT_URI without APP_URL", async () => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    delete process.env.APP_URL;
    process.env.OAUTH2_REDIRECT_URI = 'https://admin.yildizskylab.com/api/auth/callback';
    const jar = fakeCookieStore({ '__Host-refresh_token': 'refresh-1' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    fakeKeycloak(() => new Response(null, { status: 204 }));
    const fromProxy = (origin: string) =>
      POST(
        new NextRequest('http://0.0.0.0:3000/api/auth/logout', {
          method: 'POST',
          headers: { origin },
        }),
      );

    expect((await fromProxy('https://admin.yildizskylab.com')).status).toBe(200);
    expect((await fromProxy('http://0.0.0.0:3000')).status).toBe(403);
    expect((await fromProxy('https://evil.example')).status).toBe(403);
  });

  it.each([
    ['another site', 'https://evil.example'],
    ['a sibling subdomain', 'https://place.yildizskylab.com'],
    ['no Origin header', null],
  ])('refuses a sign-out from %s and changes nothing', async (_name, origin) => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    const jar = fakeCookieStore({ '__Host-refresh_token': 'refresh-1' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    const endpoint = fakeKeycloak(() => new Response(null, { status: 204 }));

    const response = await signOut(origin);

    expect(response.status).toBe(403);
    expect(endpoint).not.toHaveBeenCalled();
    expect(jar.sentNames()).toEqual([]);
  });
});
