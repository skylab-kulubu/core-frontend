import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { endKeycloakSession, panelOrigin } from '@/lib/auth/oauth2';
import {
  clearSessionCookies,
  readSessionAccessToken,
  readSessionRefreshToken,
} from '@/lib/auth/session-cookies';
import { processProductTokens } from '@/lib/bff/product-tokens';

/**
 * Signs the admin out on the server first, then in the browser. Keycloak ends the session the
 * refresh token belongs to, so the tokens die there too: a copy that comes back (a refresh answer
 * that was in flight writes its cookies after these are cleared) only works until its access token
 * expires. Keycloak being down or refusing must not keep anyone signed in, so the cookies are
 * cleared either way and the failure is only logged.
 */
async function endServerSession(refreshToken: string | null): Promise<void> {
  if (!refreshToken) return;
  try {
    await endKeycloakSession(refreshToken);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'unknown error';
    console.error('Logout: Keycloak session not ended:', reason);
  }
}

/**
 * Whether the request comes from a page of this panel. Browsers send Origin with every POST; a
 * missing one or another site's is refused, so no other site can sign the admin out (logout CSRF),
 * which now also ends their e-skylab session. The panel's address comes from its settings
 * (`panelOrigin`): behind the proxy the request's own URL is where Next listens, not the panel's
 * address. Only without those settings (local development) does the request's origin count.
 */
function fromThisPanel(request: NextRequest): boolean {
  const origin = request.headers.get('origin');
  return origin !== null && origin === (panelOrigin() ?? request.nextUrl.origin);
}

export async function POST(request: NextRequest) {
  if (!fromThisPanel(request)) {
    return NextResponse.json({ success: false }, { status: 403 });
  }
  try {
    const cookieStore = await cookies();

    await endServerSession(readSessionRefreshToken(cookieStore));
    // After Keycloak: from here on it gives this session no new token for a product either
    const accessToken = readSessionAccessToken(cookieStore);
    if (accessToken) processProductTokens.drop(accessToken);

    // Oturum cookie'lerini (güncel __Host- adları ve eski öneksiz adlar) maxAge 0 ile geçersizleştir.
    clearSessionCookies(cookieStore);

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Logout error:', error);
    return NextResponse.json({ success: false }, { status: 500 });
  }
}
