/**
 * Refreshes in flight, and those that finished moments ago, by the refresh token they spent
 * (skymail-frontend's `session-token.ts` RefreshStore, with the same names).
 *
 * Every call the page makes now goes through the panel's server (`/api/bff`, ADR-0058), so a page
 * that starts twenty requests just after its access token expired would send twenty refreshes to
 * Keycloak; the page itself used to share one read of the token route. Here they all get one
 * refresh's result instead, and a request the browser sent before the new cookies arrived (it still
 * carries the old refresh token) gets the same result for SHARED_RESULT_MS.
 *
 * This matters most if the realm revokes a refresh token once it is used ("Revoke Refresh Token"):
 * every refresh but the first would be refused. e-skylab-keycloak's reconcile scripts do not set
 * `revokeRefreshToken`, so the realm is on Keycloak's default (off), but this does not rely on it.
 *
 * The store lives in one server process. A start-first deploy runs two for a few seconds; each has
 * its own store, so refreshes of one session that land on both each go to Keycloak. With the
 * realm's default that is only extra traffic: both succeed. Keep the realm setting off while the
 * panel may run more than one process.
 */

/** How long a refresh's result is handed to requests still carrying the refresh token it spent. */
export const SHARED_RESULT_MS = 30_000;

export type RefreshStore = {
  /**
   * The result of `attempt` for `refreshToken`: a running or recent refresh's when there is one.
   * A failure goes to every request waiting on it but is not remembered: the next one tries again.
   */
  run<T>(refreshToken: string, attempt: () => Promise<T>, now?: () => number): Promise<T>;
  /** Forgets every result (tests: each starts without a shared refresh). */
  clear(): void;
};

export function createRefreshStore(): RefreshStore {
  const entries = new Map<string, { result: Promise<unknown>; staleAt: number | null }>();

  return {
    run<T>(refreshToken: string, attempt: () => Promise<T>, now: () => number = Date.now) {
      for (const [key, entry] of entries) {
        if (entry.staleAt !== null && entry.staleAt <= now()) entries.delete(key);
      }
      const existing = entries.get(refreshToken);
      if (existing) return existing.result as Promise<T>;

      const entry: { result: Promise<T>; staleAt: number | null } = {
        result: attempt().then(
          (value) => {
            entry.staleAt = now() + SHARED_RESULT_MS;
            return value;
          },
          (error: unknown) => {
            entries.delete(refreshToken);
            throw error;
          },
        ),
        staleAt: null,
      };
      entries.set(refreshToken, entry);
      return entry.result;
    },
    clear() {
      entries.clear();
    },
  };
}

/** One store for the whole server process. */
export const processRefreshStore = createRefreshStore();
