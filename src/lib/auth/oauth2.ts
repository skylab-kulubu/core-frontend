import { PANEL_MAX_AUTH_AGE_SECONDS } from '@/lib/auth/auth-age';

export function oauthIssuer(): string {
  return (process.env.OAUTH2_ISSUER || '').replace(/\/+$/, '');
}

function oauthEndpoint(path: string): string {
  const issuer = oauthIssuer();
  return issuer ? `${issuer}/protocol/openid-connect/${path}` : '';
}

export function oauthClientId(): string {
  return process.env.OAUTH2_CLIENT_ID || '';
}

function oauthClientSecret(): string | undefined {
  return process.env.OAUTH2_CLIENT_SECRET;
}

function oauthRedirectUri(): string {
  return process.env.OAUTH2_REDIRECT_URI || '';
}

export function getOAuth2AuthUrl(state: string, codeChallenge: string): string {
  const clientId = oauthClientId();
  const redirectUri = oauthRedirectUri();
  const authUrl = oauthEndpoint('auth');
  if (!clientId || !redirectUri || !authUrl) {
    return '/login?error=config_missing';
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid profile email',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
    // Keycloak signs the admin in again when its SSO session's sign-in is older (auth-age.ts).
    max_age: String(PANEL_MAX_AUTH_AGE_SECONDS),
  });

  return `${authUrl}?${params.toString()}`;
}

export function getOAuth2LogoutUrl(postLogoutRedirectUri?: string): string {
  const logoutUrl = oauthEndpoint('logout');
  if (!logoutUrl || !oauthClientId()) {
    return '/login?error=config_missing';
  }
  const params = new URLSearchParams({
    client_id: oauthClientId(),
    ...(postLogoutRedirectUri && { post_logout_redirect_uri: postLogoutRedirectUri }),
  });

  return `${logoutUrl}?${params.toString()}`;
}

export async function exchangeCodeForToken(
  code: string,
  codeVerifier: string,
): Promise<{ access_token: string; refresh_token: string; id_token?: string }> {
  const clientId = oauthClientId();
  const redirectUri = oauthRedirectUri();
  const clientSecret = oauthClientSecret();
  const tokenUrl = oauthEndpoint('token');
  if (!clientId || !redirectUri || !tokenUrl) {
    throw new Error('OAuth2 configuration is incomplete');
  }
  const bodyParams = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    client_id: clientId,
    redirect_uri: redirectUri,
    code_verifier: codeVerifier,
  });

  if (clientSecret) {
    bodyParams.append('client_secret', clientSecret);
  }

  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: bodyParams,
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Token exchange failed:', {
      status: response.status,
      statusText: response.statusText,
      body: errorText,
      clientId,
      redirectUri,
      hasClientSecret: !!clientSecret,
    });
    throw new Error(`Token exchange failed: ${response.status} - ${errorText}`);
  }

  const data = await response.json();
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    id_token: data.id_token,
  };
}

/**
 * Keycloak refused the refresh token itself (OAuth `invalid_grant`: expired, revoked, or its
 * session ended), so the stored session cannot come back. Any other refresh failure (Keycloak
 * unreachable, a 5xx) says nothing about the session and must not end it.
 */
export class RefreshTokenRejectedError extends Error {}

function isInvalidGrant(body: string): boolean {
  try {
    return (JSON.parse(body) as { error?: unknown }).error === 'invalid_grant';
  } catch {
    return false;
  }
}

export async function refreshAccessToken(
  refreshToken: string,
): Promise<{ access_token: string; refresh_token: string; id_token?: string }> {
  const clientId = oauthClientId();
  const clientSecret = oauthClientSecret();
  const tokenUrl = oauthEndpoint('token');
  if (!clientId || !tokenUrl) {
    throw new Error('OAuth2 configuration is incomplete');
  }
  const bodyParams = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: clientId,
  });

  if (clientSecret) {
    bodyParams.append('client_secret', clientSecret);
  }

  const response = await fetch(tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: bodyParams,
  });

  if (!response.ok) {
    const errorText = await response.text();
    console.error('Token refresh failed:', {
      status: response.status,
      statusText: response.statusText,
      body: errorText,
    });
    const message = `Token refresh failed: ${response.status} - ${errorText}`;
    if (isInvalidGrant(errorText)) throw new RefreshTokenRejectedError(message);
    throw new Error(message);
  }

  const data = await response.json();
  return {
    access_token: data.access_token,
    refresh_token: data.refresh_token || refreshToken,
    id_token: data.id_token,
  };
}

/** How long sign-out waits for Keycloak before it clears the cookies anyway. */
const END_SESSION_TIMEOUT_MS = 5000;

/**
 * Ends the admin's Keycloak session from the server: the refresh token names the session, and the
 * client authenticates the same way it does at the token endpoint. Afterwards every token of that
 * session is dead, so a refresh token the browser still holds (or gets back from a response that
 * was in flight) can no longer renew it, and the next sign-in asks for the password again.
 *
 * A refresh token Keycloak no longer knows (`invalid_grant`: the session already ended) counts as
 * done. Any other failure throws an error that names only the HTTP status and OAuth error code.
 */
export async function endKeycloakSession(refreshToken: string): Promise<void> {
  const clientId = oauthClientId();
  const clientSecret = oauthClientSecret();
  const logoutUrl = oauthEndpoint('logout');
  if (!clientId || !logoutUrl) {
    throw new Error('OAuth2 configuration is incomplete');
  }
  const bodyParams = new URLSearchParams({
    client_id: clientId,
    refresh_token: refreshToken,
  });
  if (clientSecret) {
    bodyParams.append('client_secret', clientSecret);
  }

  const response = await fetch(logoutUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: bodyParams,
    signal: AbortSignal.timeout(END_SESSION_TIMEOUT_MS),
  });
  if (response.ok) return;

  const errorText = await response.text().catch(() => '');
  if (isInvalidGrant(errorText)) return;
  throw new Error(`Keycloak logout failed: ${response.status} ${oauthErrorCode(errorText)}`);
}

/** The OAuth `error` code of a Keycloak error body, or `unknown`; never the description. */
function oauthErrorCode(body: string): string {
  try {
    const error = (JSON.parse(body) as { error?: unknown }).error;
    return typeof error === 'string' && /^[a-z_]{1,64}$/.test(error) ? error : 'unknown';
  } catch {
    return 'unknown';
  }
}
