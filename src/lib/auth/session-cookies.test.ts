/** @jest-environment node */

import {
  readSessionAccessToken,
  sessionCookieNames,
  writeSessionCookies,
} from '@/lib/auth/session-cookies';
import { freezeClock, NOW, secondsLeftAfter } from '@/test/server/clock';
import { expiredCookie, fakeCookieStore, sessionCookie } from '@/test/server/cookie-store';
import { saveEnv } from '@/test/server/env';

describe('session cookie names', () => {
  afterEach(saveEnv('AUTH_COOKIE_SECURE'));

  it('carry the __Host- prefix when session cookies are Secure, so no sibling subdomain can plant or shadow them', () => {
    process.env.AUTH_COOKIE_SECURE = 'true';

    expect(sessionCookieNames()).toEqual({
      authToken: '__Host-auth_token',
      accessToken: '__Host-access_token',
      refreshToken: '__Host-refresh_token',
      authTime: '__Host-session_auth_time',
    });
  });

  it('stay plain on local http, where a browser refuses __Host- cookies', () => {
    process.env.AUTH_COOKIE_SECURE = 'false';

    expect(sessionCookieNames()).toEqual({
      authToken: 'auth_token',
      accessToken: 'access_token',
      refreshToken: 'refresh_token',
      authTime: 'session_auth_time',
    });
  });
});

describe('the session’s access token', () => {
  afterEach(saveEnv('AUTH_COOKIE_SECURE'));

  beforeEach(() => {
    process.env.AUTH_COOKIE_SECURE = 'true';
    freezeClock();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('is written to one cookie; the old second copy is expired (ADR-0058, a lighter header)', () => {
    const jar = fakeCookieStore({ '__Host-access_token': 'access-0' });

    writeSessionCookies(jar.store, 'access-1', 'refresh-1', NOW - 60);

    expect(jar.sent('__Host-auth_token')).toEqual(sessionCookie('access-1', secondsLeftAfter(60)));
    expect(jar.sent('__Host-access_token')).toEqual(expiredCookie());
  });

  it('is still read from the second copy alone, which an older image wrote', () => {
    const jar = fakeCookieStore({ '__Host-access_token': 'access-0' });
    expect(readSessionAccessToken(jar.store)).toBe('access-0');
  });

  it('is read from its own cookie first', () => {
    const jar = fakeCookieStore({
      '__Host-auth_token': 'access-1',
      '__Host-access_token': 'access-0',
    });
    expect(readSessionAccessToken(jar.store)).toBe('access-1');
  });
});
