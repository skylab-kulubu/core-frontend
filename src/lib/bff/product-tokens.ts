import { createHash } from 'node:crypto';
import { jwtClaims, nowSeconds } from '@/lib/auth/auth-age';
import { exchangeForAudience, oauthClientId } from '@/lib/auth/oauth2';
import type { ProductApi } from '@/lib/bff/upstreams';

/**
 * The tokens the panel's server calls the products with, one for each session and product, each
 * traded for the session's own token at Keycloak and good at that product alone. They live in this
 * process's memory and nowhere else: never in a cookie, an answer or a log.
 *
 * A token is kept under a hash of the panel token it was traded for, so only a request that carries
 * that very token gets it. The panel does not check its token's signature, and a key made of its
 * claims (`sub`, `sid`) would give a forged cookie someone else's token; a forged token has a hash of
 * its own, and Keycloak trades it for nothing.
 *
 * Roles are read by Keycloak at the exchange, so a right that was taken away lives on until the token
 * is traded again: KEPT_AT_MOST_SECONDS at the longest, and never past the panel token's own end. A
 * renewed session has a new token and so begins with a new exchange; signing out drops the token.
 */

/** What Keycloak is asked for: the product's client, and the scopes that bring it into the token. */
const EXCHANGES: Record<ProductApi, { audience: string; scope: string }> = {
  skynotify: {
    audience: 'skynotify',
    scope: 'openid profile email admin-panel-skynotify-audience admin-panel-skynotify-roles',
  },
};

/** The longest a product token is used again, whatever lifetime the realm gives it. */
export const KEPT_AT_MOST_SECONDS = 300;

/** A token is not used in its last seconds (as isJwtExpired treats the panel's own). */
const LEEWAY_SECONDS = 15;

/**
 * How long a failed exchange is not tried again for the same session. A module's page starts many
 * calls at once, and a realm that does not trade the panel's token yet would be asked for each.
 */
export const FAILURE_KEPT_MS = 10_000;

/**
 * How long no new token is asked for after the product refused a fresh one too: it refuses the
 * person (their account is blocked, say), not the token, and another would fare no better.
 */
export const REFUSAL_KEPT_MS = 10_000;

type Exchange = typeof exchangeForAudience;

type Entry = {
  /** The token, or null when Keycloak gave none. Shared by every request that waits for it. */
  result: Promise<string | null>;
  /** The result once it is there. */
  token: string | null;
  /** When the result is no longer used; null while the exchange runs. */
  staleAt: number | null;
  /** Until when the product's refusal of this token stands (REFUSAL_KEPT_MS). */
  refusedUntil: number;
};

/**
 * Whether `token` is what was asked for: SkyNotify's alone (`aud`), issued to the panel (`azp`), for
 * the person of the panel's token. Keycloak promises all three; a realm set up wrongly must not make
 * the panel send a wider token to a product.
 */
function meantFor(audience: string, token: string, sessionToken: string): boolean {
  const claims = jwtClaims(token);
  if (!claims) return false;
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return (
    audiences.length === 1 &&
    audiences[0] === audience &&
    claims.azp === oauthClientId() &&
    typeof claims.sub === 'string' &&
    claims.sub === jwtClaims(sessionToken)?.sub
  );
}

/** Seconds until the panel's token ends; read only once Keycloak has accepted that token. */
function sessionTokenSecondsLeft(sessionToken: string): number {
  const exp = jwtClaims(sessionToken)?.exp;
  return typeof exp === 'number' ? exp - nowSeconds() : Infinity;
}

export type ProductTokens = {
  /** The session's token for `product`, or null when Keycloak gives none now. */
  get(product: ProductApi, sessionToken: string): Promise<string | null>;
  /**
   * A token to use after the product refused `refused` (401). Requests that were refused together
   * share one exchange. `refused` itself comes back while its refusal stands (standRefused).
   */
  renew(product: ProductApi, sessionToken: string, refused: string): Promise<string | null>;
  /** The product refused `renewed`, a token renew() gave: no new exchange for REFUSAL_KEPT_MS. */
  standRefused(product: ProductApi, sessionToken: string, renewed: string): void;
  /** Forgets the session's tokens (sign-out). An exchange still running is not kept either. */
  drop(sessionToken: string): void;
  /** Forgets everything (tests). */
  clear(): void;
  /** How many results are held (tests). */
  size(): number;
};

export function createProductTokens(exchange: Exchange = exchangeForAudience): ProductTokens {
  // By the panel token's hash, then by product
  const sessions = new Map<string, Map<ProductApi, Entry>>();
  const keyOf = (sessionToken: string) =>
    createHash('sha256').update(sessionToken).digest('base64url');

  function sweep() {
    const now = Date.now();
    for (const [key, products] of sessions) {
      for (const [product, entry] of products) {
        if (entry.staleAt !== null && entry.staleAt <= now) products.delete(product);
      }
      if (products.size === 0) sessions.delete(key);
    }
  }

  async function trade(product: ProductApi, sessionToken: string, entry: Entry) {
    const { audience, scope } = EXCHANGES[product];
    try {
      const { accessToken, expiresIn } = await exchange(sessionToken, audience, scope);
      if (!meantFor(audience, accessToken, sessionToken)) {
        throw new Error('Token exchange answered a token not meant for the product');
      }
      const seconds =
        Math.min(expiresIn, KEPT_AT_MOST_SECONDS, sessionTokenSecondsLeft(sessionToken)) -
        LEEWAY_SECONDS;
      entry.token = accessToken;
      entry.staleAt = Date.now() + Math.max(0, seconds) * 1000;
    } catch (error) {
      // TimeoutError, TypeError (unreachable), or an Error naming a status and an OAuth code
      const reason =
        error instanceof Error && error.constructor === Error
          ? error.message
          : ((error as { name?: unknown } | null)?.name ?? typeof error);
      console.warn('BFF: no token for the product:', { api: product, reason });
      entry.staleAt = Date.now() + FAILURE_KEPT_MS;
    }
    return entry.token;
  }

  function get(product: ProductApi, sessionToken: string): Promise<string | null> {
    sweep();
    const key = keyOf(sessionToken);
    const products = sessions.get(key) ?? new Map<ProductApi, Entry>();
    const existing = products.get(product);
    if (existing) return existing.result;
    const entry: Entry = {
      result: Promise.resolve(null),
      token: null,
      staleAt: null,
      refusedUntil: 0,
    };
    entry.result = trade(product, sessionToken, entry);
    products.set(product, entry);
    sessions.set(key, products);
    return entry.result;
  }

  return {
    get,
    renew(product, sessionToken, refused) {
      const products = sessions.get(keyOf(sessionToken));
      const entry = products?.get(product);
      if (products && entry?.token === refused) {
        if (entry.refusedUntil > Date.now()) return Promise.resolve(refused);
        products.delete(product);
      }
      return get(product, sessionToken);
    },
    standRefused(product, sessionToken, renewed) {
      const entry = sessions.get(keyOf(sessionToken))?.get(product);
      if (entry?.token === renewed) entry.refusedUntil = Date.now() + REFUSAL_KEPT_MS;
    },
    drop(sessionToken) {
      sessions.delete(keyOf(sessionToken));
    },
    clear() {
      sessions.clear();
    },
    size() {
      return sessions.size;
    },
  };
}

/** One store for the whole server process. */
export const processProductTokens = createProductTokens();
