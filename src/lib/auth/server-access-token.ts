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
 * The signed-in admin's access token for server-to-server calls (route handlers only: it may
 * rotate the httpOnly session cookies). The token never leaves the server: the BFF routes
 * (`/api/bff`, ADR-0058) and the handoff routes put it on their own calls.
 *
 * Refreshes an expired token at Keycloak (one refresh shared by the requests that need it at once,
 * refresh-store.ts) and ends a session past the panel's sign-in limit; `null` means there is no
 * usable session. A refresh token Keycloak refused (`invalid_grant`: expired, revoked, its session
 * ended) ends the session here too, so no later request tries it again; any other failure
 * (Keycloak unreachable) keeps the cookies, since the refresh token may still be good.
 */
export async function serverAccessToken(): Promise<string | null> {
  const cookieStore = await cookies();
  if (freshSessionAuthTime(cookieStore) == null) return null;
  const token = readSessionAccessToken(cookieStore);
  if (token && !isJwtExpired(token)) return token;

  const refreshToken = readSessionRefreshToken(cookieStore);
  if (!refreshToken) return null;
  try {
    // Keycloak's ID token, not the cookie, says when the admin signed in (refresh-session.ts).
    return await refreshSession(cookieStore, refreshToken);
  } catch (error) {
    if (error instanceof RefreshTokenRejectedError) clearSessionCookies(cookieStore);
    return null;
  }
}
