import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  authCookieName,
  authCookieOptions,
  expireAuthCookie,
  type CookieReader,
  type CookieWriter,
} from '@/lib/auth/cookie-secure';
import { safeReturnTo } from '@/lib/auth/return-to';

/**
 * Base names of the login transaction cookies; `authCookieName` adds `__Host-` when cookies are
 * Secure, so a sibling subdomain cannot plant a state and verifier of its own (login CSRF).
 */
const OAUTH_TRANSACTION_BASE_NAMES = {
  state: 'oauth_state',
  codeVerifier: 'oauth_code_verifier',
} as const;

/** The page to open after the sign-in (return-to.ts), kept beside the state and verifier. */
const RETURN_TO_BASE_NAME = 'oauth_return_to';

const OAUTH_TRANSACTION_MAX_AGE_SECONDS = 10 * 60;

/** Before the `__Host-` prefix the transaction cookies lived under this path, not `/`. */
const LEGACY_OAUTH_TRANSACTION_PATH = '/api/auth';

/** The login transaction's cookie names (see `authCookieName` for why they carry `__Host-`). */
export function oauthTransactionCookieNames() {
  return {
    state: authCookieName(OAUTH_TRANSACTION_BASE_NAMES.state),
    codeVerifier: authCookieName(OAUTH_TRANSACTION_BASE_NAMES.codeVerifier),
    returnTo: authCookieName(RETURN_TO_BASE_NAME),
  };
}

/**
 * Keeps the state, the PKCE verifier and the page to come back to until the callback, for at most 10
 * minutes. A login without such a page drops the one an abandoned login left.
 */
export function writeOAuthTransactionCookies(
  cookies: CookieWriter,
  transaction: { state: string; codeVerifier: string; returnTo: string | null },
): void {
  const names = oauthTransactionCookieNames();
  const options = authCookieOptions(OAUTH_TRANSACTION_MAX_AGE_SECONDS);
  cookies.set(names.state, transaction.state, options);
  cookies.set(names.codeVerifier, transaction.codeVerifier, options);
  if (transaction.returnTo) cookies.set(names.returnTo, transaction.returnTo, options);
  else expireAuthCookie(cookies, names.returnTo);
}

/**
 * The state and PKCE verifier the login left behind, under the current names only: when cookies
 * are Secure an unprefixed pair is ignored, because a sibling subdomain could have planted it.
 * `returnTo` is checked again here: the cookie is still something the browser sent.
 */
export function readOAuthTransactionCookies(cookies: CookieReader): {
  state: string | undefined;
  codeVerifier: string | undefined;
  returnTo: string | null;
} {
  const names = oauthTransactionCookieNames();
  return {
    state: cookies.get(names.state)?.value,
    codeVerifier: cookies.get(names.codeVerifier)?.value,
    returnTo: safeReturnTo(cookies.get(names.returnTo)?.value),
  };
}

/**
 * Ends the login transaction (the state and verifier are single-use), and expires the legacy
 * unprefixed pair at its old path. On local http the names are the same, and a response carries one
 * Set-Cookie per name, so there only the current cookies are expired; the old ones lapse within
 * 10 minutes anyway.
 */
export function clearOAuthTransactionCookies(cookies: CookieWriter): void {
  const current = Object.values(oauthTransactionCookieNames());
  for (const name of current) {
    expireAuthCookie(cookies, name);
  }
  for (const name of Object.values(OAUTH_TRANSACTION_BASE_NAMES)) {
    if (!current.includes(name)) expireAuthCookie(cookies, name, LEGACY_OAUTH_TRANSACTION_PATH);
  }
}

export function createOAuthTransaction(): {
  state: string;
  codeVerifier: string;
  codeChallenge: string;
} {
  const state = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(64).toString('base64url');
  const codeChallenge = createHash('sha256').update(codeVerifier).digest('base64url');

  return { state, codeVerifier, codeChallenge };
}

export function oauthStateMatches(actual: string | null, expected: string | undefined): boolean {
  if (!actual || !expected) return false;

  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}
