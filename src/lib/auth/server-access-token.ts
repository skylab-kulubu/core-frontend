import { cookies } from 'next/headers';
import { isJwtExpired } from '@/lib/auth/jwt-expiry';
import { RefreshTokenRejectedError } from '@/lib/auth/oauth2';
import { refreshSession } from '@/lib/auth/refresh-session';
import {
  clearSessionCookies,
  freshSessionAuthTime,
  readSessionAccessToken,
  readSessionRefreshToken,
} from '@/lib/auth/session-cookies';

/**
 * The signed-in admin's session on the server (route handlers only: it may rotate the httpOnly
 * session cookies): its access token, or why there is none. The token never leaves the server: the
 * BFF routes (`/api/bff`, ADR-0058) and the handoff routes put it on their own calls.
 *
 * Refreshes an expired token at Keycloak (one refresh shared by the requests that need it at once,
 * refresh-store.ts) and ends a session past the panel's sign-in limit.
 * - 401: there is no usable session. A refresh token Keycloak refused (`invalid_grant`: expired,
 *   revoked, its session ended or idle too long) ends the session here too, so no later request
 *   tries it again.
 * - 503: the token needs a refresh and Keycloak could not be asked (unreachable, too slow, a 5xx).
 *   The cookies stay, since the refresh token may still be good; the page must not take this for
 *   a session that ended.
 */
export type ServerSession = { token: string } | { refused: 401 | 503 };

export async function serverSession(): Promise<ServerSession> {
  const cookieStore = await cookies();
  if (freshSessionAuthTime(cookieStore) == null) return { refused: 401 };
  const token = readSessionAccessToken(cookieStore);
  if (token && !isJwtExpired(token)) return { token };

  const refreshToken = readSessionRefreshToken(cookieStore);
  if (!refreshToken) return { refused: 401 };
  try {
    // Keycloak's ID token, not the cookie, says when the admin signed in (refresh-session.ts).
    const refreshed = await refreshSession(cookieStore, refreshToken);
    return refreshed ? { token: refreshed } : { refused: 401 };
  } catch (error) {
    if (error instanceof RefreshTokenRejectedError) {
      clearSessionCookies(cookieStore);
      return { refused: 401 };
    }
    // TimeoutError: Keycloak too slow (REFRESH_TIMEOUT_MS); TypeError: unreachable; Error: a 5xx
    const name = error instanceof Error ? error.name : typeof error;
    console.warn('Session: the token could not be refreshed now:', { error: name });
    return { refused: 503 };
  }
}

/** The session's access token (`serverSession`), or `null` when there is none for any reason. */
export async function serverAccessToken(): Promise<string | null> {
  const session = await serverSession();
  return 'token' in session ? session.token : null;
}
