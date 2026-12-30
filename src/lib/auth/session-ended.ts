import { loginFromHere } from '@/lib/auth/return-to';

/**
 * The page leaves for the login when the panel's server says its session is over: a call to
 * `/api/bff` answered 401 by the server itself (core.ts bffFetch), not by core. Keycloak decides
 * when a session ends before the panel's own limit (idle too long, its SSO session over, signed out
 * elsewhere); without this the page would stay and every call would fail until the admin clicked a
 * link. `/login` sends the admin straight on to Keycloak, as when the panel's limit passes
 * (use-session-deadline.ts), and the sign-in comes back to this page (return-to.ts). Duende BFF's clients do the same with the 401 its API endpoints give.
 *
 * Only a visible tab leaves; a hidden one does when it is shown again (tabs that all signed in again
 * at once would overwrite one another's login state).
 */
export function signInAgain(): void {
  window.location.assign(loginFromHere());
}

let ended = false;
let waiting: (() => void) | null = null;

/** Called once a call through the panel's server found no session; `leave` is for the tests. */
export function noteSessionEnded(leave: () => void = signInAgain): void {
  if (ended || typeof window === 'undefined') return;
  ended = true;
  if (document.visibilityState !== 'hidden') {
    leave();
    return;
  }
  const whenShown = () => {
    if (document.visibilityState === 'hidden') return;
    document.removeEventListener('visibilitychange', whenShown);
    waiting = null;
    leave();
  };
  waiting = whenShown;
  document.addEventListener('visibilitychange', whenShown);
}

/** For tests: forget that the session ended. */
export function forgetSessionEnded(): void {
  if (waiting) document.removeEventListener('visibilitychange', waiting);
  waiting = null;
  ended = false;
}
