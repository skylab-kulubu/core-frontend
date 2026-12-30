/** @jest-environment node */

import { cookies } from 'next/headers';
import { GET } from '@/app/api/auth/me/route';
import {
  EVERY_SECURE_SESSION_COOKIE,
  expiredCookie,
  fakeCookieStore,
  sessionCookie,
} from '@/test/server/cookie-store';
import {
  freezeClock,
  NOW,
  PAST_THE_LIMIT,
  secondsLeftAfter,
  signedInAgo,
} from '@/test/server/clock';
import { saveEnv } from '@/test/server/env';
import { accessToken, accessTokenWithoutUser, idToken } from '@/test/server/jwt';

jest.mock('next/headers', () => ({
  cookies: jest.fn(),
}));

/** Stands in for Keycloak's token endpoint on the network boundary. */
function fakeKeycloak(answer: () => Response | Promise<Response>) {
  global.fetch = jest.fn(async () => answer()) as typeof fetch;
}

describe('GET /api/auth/me', () => {
  const realFetch = global.fetch;

  afterEach(saveEnv('AUTH_COOKIE_SECURE', 'OAUTH2_ISSUER', 'OAUTH2_CLIENT_ID'));

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => {});
    process.env.AUTH_COOKIE_SECURE = 'true';
    process.env.OAUTH2_ISSUER = 'https://e.yildizskylab.com/realms/e-skylab';
    process.env.OAUTH2_CLIENT_ID = 'superadmin';
    freezeClock();
  });

  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it('expires the session cookies, current and legacy, when Keycloak rejects the refresh token', async () => {
    const jar = fakeCookieStore({
      '__Host-session_auth_time': signedInAgo(3600),
      '__Host-auth_token': accessToken(-60),
      '__Host-refresh_token': 'revoked-refresh',
      auth_token: 'old-access',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    fakeKeycloak(() =>
      Response.json(
        { error: 'invalid_grant', error_description: 'Token is not active' },
        { status: 400 },
      ),
    );

    const response = await GET();

    expect(response.status).toBe(401);
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
    for (const name of jar.sentNames()) {
      expect(jar.sent(name)).toEqual(expiredCookie());
    }
  });

  it.each([
    ['is unreachable', () => Promise.reject(new TypeError('fetch failed'))],
    ['answers 502', () => new Response('<html>Bad gateway</html>', { status: 502 })],
  ])(
    'answers 503 and keeps the session cookies when Keycloak %s, since the refresh token may still be valid',
    async (_name, keycloakAnswer) => {
      const jar = fakeCookieStore({
        '__Host-session_auth_time': signedInAgo(3600),
        '__Host-auth_token': accessToken(-60),
        '__Host-refresh_token': 'refresh-1',
      });
      (cookies as jest.Mock).mockResolvedValue(jar.store);
      fakeKeycloak(keycloakAnswer as () => Promise<Response>);

      const response = await GET();

      expect(response.status).toBe(503);
      expect(jar.sentNames()).toEqual([]);
    },
  );

  it('expires the session cookies, current and legacy, when the session names no user', async () => {
    const jar = fakeCookieStore({
      '__Host-session_auth_time': signedInAgo(3600),
      '__Host-auth_token': accessTokenWithoutUser(),
      '__Host-refresh_token': 'refresh-1',
      auth_token: 'old-access',
      refresh_token: 'old-refresh',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);

    const response = await GET();

    expect(response.status).toBe(401);
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
    // A __Host- cookie is only replaced by a Set-Cookie that is itself Secure with Path=/.
    for (const name of jar.sentNames()) {
      expect(jar.sent(name)).toEqual(expiredCookie());
    }
  });

  it('answers the signed-in user with the role line the sidebar shows', async () => {
    const jar = fakeCookieStore({
      '__Host-session_auth_time': signedInAgo(3600),
      '__Host-auth_token': accessToken(300, {
        given_name: 'Elif',
        family_name: 'Yıldırım',
        email: 'elif@example.com',
        groups: ['/SKYLAB/WEBLAB'],
      }),
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    fakeKeycloak(() => Response.json({}));

    const response = await GET();

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      authenticated: true,
      user: { firstName: 'Elif', lastName: 'Yıldırım', email: 'elif@example.com' },
      roleLabel: 'WEBLAB',
    });
  });

  it("adds the caller's picture from core, preferring the small card size", async () => {
    const jar = fakeCookieStore({
      '__Host-session_auth_time': signedInAgo(3600),
      '__Host-auth_token': accessToken(600),
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    global.fetch = jest.fn(async () =>
      Response.json({
        profilePictureUrl: 'https://cdn.example.com/images/p',
        profilePictureSizes: { card: { url: 'https://cdn.example.com/images/p/card.jpg' } },
      }),
    ) as typeof fetch;

    const body = await (await GET()).json();

    expect(body.authenticated).toBe(true);
    expect(body.user.profilePictureUrl).toBe('https://cdn.example.com/images/p');
    expect(body.user.profilePictureSizes.card.url).toBe(
      'https://cdn.example.com/images/p/card.jpg',
    );
  });

  it('signs the caller in without a picture when core cannot answer', async () => {
    const jar = fakeCookieStore({
      '__Host-session_auth_time': signedInAgo(3600),
      '__Host-auth_token': accessToken(600),
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    global.fetch = jest.fn(async () => new Response('', { status: 503 })) as typeof fetch;

    const body = await (await GET()).json();

    expect(body.authenticated).toBe(true);
    expect(body.user.profilePictureUrl).toBeUndefined();
  });

  it('ends a session signed in more than 12 hours ago, without refreshing it', async () => {
    const jar = fakeCookieStore({
      '__Host-session_auth_time': signedInAgo(PAST_THE_LIMIT),
      '__Host-auth_token': accessToken(-60),
      '__Host-refresh_token': 'refresh-1',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    fakeKeycloak(() => Response.json({ access_token: accessToken(), refresh_token: 'refresh-2' }));

    const response = await GET();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ authenticated: false });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
  });

  it("refreshes an expired session and keeps Keycloak's sign-in time, not the cookie's", async () => {
    const jar = fakeCookieStore({
      '__Host-session_auth_time': signedInAgo(60),
      '__Host-auth_token': accessToken(-60),
      '__Host-refresh_token': 'refresh-1',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    global.fetch = jest.fn(async (input: RequestInfo | URL) =>
      String(input).endsWith('/protocol/openid-connect/token')
        ? Response.json({
            access_token: accessToken(),
            refresh_token: 'refresh-2',
            id_token: idToken(NOW - 2 * 3600),
          })
        : Response.json({}),
    ) as typeof fetch;

    const response = await GET();

    expect(response.status).toBe(200);
    expect(jar.sent('__Host-session_auth_time')).toEqual(
      sessionCookie(String(NOW - 2 * 3600), secondsLeftAfter(2 * 3600)),
    );
  });

  it('ends a session whose sign-in-time cookie was moved to "now" once Keycloak says the sign-in is 13 hours old', async () => {
    const jar = fakeCookieStore({
      '__Host-session_auth_time': signedInAgo(0), // forged
      '__Host-auth_token': accessToken(-60),
      '__Host-refresh_token': 'refresh-1',
    });
    (cookies as jest.Mock).mockResolvedValue(jar.store);
    fakeKeycloak(() =>
      Response.json({
        access_token: accessToken(),
        refresh_token: 'refresh-2',
        id_token: idToken(NOW - 13 * 3600),
      }),
    );

    const response = await GET();

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ authenticated: false });
    expect(jar.sentNames()).toEqual(EVERY_SECURE_SESSION_COOKIE);
  });
});
