/** @jest-environment node */

import { cookies } from 'next/headers';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/auth/callback/route';
import { freezeClock, NOW, PAST_THE_LIMIT, secondsLeftAfter } from '@/test/server/clock';
import { expiredCookie, fakeCookieStore, sessionCookie } from '@/test/server/cookie-store';
import { saveEnv } from '@/test/server/env';
import { idToken } from '@/test/server/jwt';

jest.mock('next/headers', () => ({
  cookies: jest.fn(),
}));

/** The login transaction /api/auth/login left behind, under its __Host- names. */
const SIGNING_IN = {
  '__Host-oauth_state': 'state-1',
  '__Host-oauth_code_verifier': 'verifier-1',
};

/** The admin signed in at Keycloak ten minutes ago (an SSO session Keycloak reused). */
const SIGNED_IN_SECONDS_AGO = 600;
const SESSION_SECONDS_LEFT = secondsLeftAfter(SIGNED_IN_SECONDS_AGO);

/**
 * Stands in for Keycloak's token endpoint on the network boundary: its ID token is the panel's,
 * signed in ten minutes ago, with `idTokenClaims` changed; `null` leaves the ID token out.
 */
function fakeKeycloak(idTokenClaims: Record<string, unknown> | null = {}) {
  global.fetch = jest.fn(async () =>
    Response.json({
      access_token: 'access-1',
      refresh_token: 'refresh-1',
      ...(idTokenClaims && { id_token: idToken(NOW - SIGNED_IN_SECONDS_AGO, idTokenClaims) }),
    }),
  ) as typeof fetch;
}

function callback(query: string) {
  return GET(new NextRequest(`https://admin.yildizskylab.com/api/auth/callback?${query}`));
}

describe('GET /api/auth/callback', () => {
  const realFetch = global.fetch;

  afterEach(
    saveEnv('AUTH_COOKIE_SECURE', 'OAUTH2_ISSUER', 'OAUTH2_CLIENT_ID', 'OAUTH2_REDIRECT_URI'),
  );

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env.AUTH_COOKIE_SECURE = 'true';
    process.env.OAUTH2_ISSUER = 'https://e.yildizskylab.com/realms/e-skylab';
    process.env.OAUTH2_CLIENT_ID = 'superadmin';
    process.env.OAUTH2_REDIRECT_URI = 'https://admin.yildizskylab.com/api/auth/callback';
    freezeClock();
    fakeKeycloak();
  });

  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it('keeps the new session in __Host- cookies that only this host can set', async () => {
    const jar = fakeCookieStore(SIGNING_IN);
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await callback('code=code-1&state=state-1');

    expect(new URL(response.headers.get('location')!).pathname).toBe('/dashboard');
    expect(jar.sent('__Host-auth_token')).toEqual(sessionCookie('access-1', SESSION_SECONDS_LEFT));
    // One copy of the access token: the old second cookie is expired (ADR-0058)
    expect(jar.sent('__Host-access_token')).toEqual(expiredCookie());
    expect(jar.sent('__Host-refresh_token')).toEqual(
      sessionCookie('refresh-1', SESSION_SECONDS_LEFT),
    );
  });

  it.each([
    ['/events/e-1/door', '/events/e-1/door'],
    ['/events?view=week&page=2', '/events?view=week&page=2'],
    ['//evil.example', '/dashboard'],
    ['/\\evil.example', '/dashboard'],
    ['https://evil.example/', '/dashboard'],
    ['/api/auth/login', '/dashboard'],
    ['/login', '/dashboard'],
  ])(
    'opens the page the login was started from, checked again: a cookie of %s opens %s',
    async (kept, opened) => {
      const jar = fakeCookieStore({
        ...SIGNING_IN,
        '__Host-oauth_return_to': encodeURIComponent(kept),
      });
      (cookies as jest.Mock).mockResolvedValue(jar.store);

      const response = await callback('code=code-1&state=state-1');

      expect(response.headers.get('location')).toBe(`https://admin.yildizskylab.com${opened}`);
      expect(jar.sent('__Host-oauth_return_to')).toEqual(expiredCookie());
    },
  );

  it('ignores a page to come back to that the callback address or an unprefixed cookie names', async () => {
    const jar = fakeCookieStore({ ...SIGNING_IN, oauth_return_to: '/users' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await callback('code=code-1&state=state-1&returnTo=/events');

    expect(response.headers.get('location')).toBe('https://admin.yildizskylab.com/dashboard');
  });

  it('keeps the way back when the login fails, so signing in again still opens the page', async () => {
    const jar = fakeCookieStore({
      ...SIGNING_IN,
      '__Host-oauth_return_to': encodeURIComponent('/events/e-1'),
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await callback('error=temporarily_unavailable&state=state-1');

    expect(response.headers.get('location')).toBe(
      'https://admin.yildizskylab.com/login?error=temporarily_unavailable&returnTo=%2Fevents%2Fe-1',
    );
  });

  it("keeps the ID token's sign-in time, so the session ends 12 hours after the sign-in at Keycloak", async () => {
    const jar = fakeCookieStore(SIGNING_IN);
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    await callback('code=code-1&state=state-1');

    expect(jar.sent('__Host-session_auth_time')).toEqual(
      sessionCookie(String(NOW - SIGNED_IN_SECONDS_AGO), SESSION_SECONDS_LEFT),
    );
  });

  it.each([
    ['carries no auth_time', { auth_time: undefined }],
    ['carries a sign-in older than 12 hours', { auth_time: NOW - PAST_THE_LIMIT }],
    ['was issued to another client', { aud: 'frontend-main', azp: 'frontend-main' }],
    ['names another client as its azp', { azp: 'frontend-main' }],
    ['comes from another issuer', { iss: 'https://e.yildizskylab.com/realms/e-skylab-sandbox' }],
    ['has expired', { exp: NOW - 3600 }],
  ])('refuses the login and starts no session when the ID token %s', async (_name, claims) => {
    fakeKeycloak(claims);
    const jar = fakeCookieStore(SIGNING_IN);
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await callback('code=code-1&state=state-1');

    expect(response.headers.get('location')).toBe(
      'https://admin.yildizskylab.com/login?error=stale_authentication',
    );
    expect(jar.sent('__Host-auth_token')).toBeUndefined();
    expect(jar.sent('__Host-refresh_token')).toBeUndefined();
    expect(jar.sent('__Host-session_auth_time')).toBeUndefined();
  });

  it('refuses the login when Keycloak returns no ID token', async () => {
    fakeKeycloak(null);
    const jar = fakeCookieStore(SIGNING_IN);
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await callback('code=code-1&state=state-1');

    expect(response.headers.get('location')).toBe(
      'https://admin.yildizskylab.com/login?error=stale_authentication',
    );
    expect(jar.sent('__Host-auth_token')).toBeUndefined();
  });

  it("sends a refused exchange to the login page with the page's code alone, the detail to the server log", async () => {
    global.fetch = jest.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: 'invalid_grant',
            error_description: 'Code not valid for ali@std.yildiz.edu.tr',
          }),
          { status: 400 },
        ),
    ) as typeof fetch;
    const jar = fakeCookieStore(SIGNING_IN);
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await callback('code=code-1&state=state-1');

    expect(response.headers.get('location')).toBe(
      'https://admin.yildizskylab.com/login?error=token_exchange_failed',
    );
    expect(console.error).toHaveBeenCalledWith(
      'OAuth callback: token exchange failed:',
      'status 400, invalid_grant',
    );
    expect(console.error).toHaveBeenCalledWith('Token exchange failed:', {
      status: 400,
      error: 'invalid_grant',
    });
    expect(JSON.stringify((console.error as jest.Mock).mock.calls)).not.toMatch(
      /Code not valid|ali@|code-1/,
    );
  });

  it("passes Keycloak's error on by the page's own code, and any other text as an unknown one", async () => {
    const jar = fakeCookieStore(SIGNING_IN);
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const timedOut = await callback(
      'error=temporarily_unavailable&error_description=authentication_expired&state=state-1',
    );
    expect(timedOut.headers.get('location')).toBe(
      'https://admin.yildizskylab.com/login?error=temporarily_unavailable',
    );

    const planted = await callback(
      'error=' + encodeURIComponent('<b>Ali Veli</b>') + '&state=state-1',
    );
    expect(planted.headers.get('location')).toBe(
      'https://admin.yildizskylab.com/login?error=login_failed',
    );
    expect(JSON.stringify((console.error as jest.Mock).mock.calls)).not.toMatch(/Ali Veli/);
  });

  it('refuses a login whose state and verifier arrive only under the legacy unprefixed names', async () => {
    const jar = fakeCookieStore({ oauth_state: 'planted', oauth_code_verifier: 'planted' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await callback('code=attacker-code&state=planted');

    expect(response.headers.get('location')).toBe(
      'https://admin.yildizskylab.com/login?error=invalid_state',
    );
    expect(global.fetch).not.toHaveBeenCalled();
    expect(jar.sent('__Host-auth_token')).toBeUndefined();
  });

  it('ends the login transaction: expires the __Host- state and verifier, and the legacy ones at their old path', async () => {
    const jar = fakeCookieStore({
      ...SIGNING_IN,
      oauth_state: 'old-state',
      oauth_code_verifier: 'old-verifier',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    await callback('code=code-1&state=state-1');

    expect(jar.sent('__Host-oauth_state')).toEqual(expiredCookie());
    expect(jar.sent('__Host-oauth_code_verifier')).toEqual(expiredCookie());
    expect(jar.sent('oauth_state')).toEqual(expiredCookie({ path: '/api/auth' }));
    expect(jar.sent('oauth_code_verifier')).toEqual(expiredCookie({ path: '/api/auth' }));
  });

  it('expires the legacy unprefixed session cookies when an admin signs in again', async () => {
    const jar = fakeCookieStore({
      ...SIGNING_IN,
      auth_token: 'old-access',
      refresh_token: 'old-refresh',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    await callback('code=code-1&state=state-1');

    for (const name of ['auth_token', 'access_token', 'refresh_token', 'token']) {
      expect(jar.sent(name)).toEqual(expiredCookie());
    }
  });

  it('keeps the plain session it just wrote on local http, where the old and new names are the same', async () => {
    process.env.AUTH_COOKIE_SECURE = 'false';
    const jar = fakeCookieStore({ oauth_state: 'state-1', oauth_code_verifier: 'verifier-1' });
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    await callback('code=code-1&state=state-1');

    expect(jar.sent('auth_token')).toEqual(sessionCookie('access-1', SESSION_SECONDS_LEFT, false));
    expect(jar.sent('access_token')).toEqual(expiredCookie({ secure: false }));
    expect(jar.sent('refresh_token')).toEqual(
      sessionCookie('refresh-1', SESSION_SECONDS_LEFT, false),
    );
    expect(jar.sent('session_auth_time')).toEqual(
      sessionCookie(String(NOW - SIGNED_IN_SECONDS_AGO), SESSION_SECONDS_LEFT, false),
    );
  });
});
