import { finishWork } from '@/lib/ui/unsent-work';

const MARK = 'skylab:version-skew-reload';
/** A second failure this soon is not cured by a reload. */
const ONCE_IN_MS = 5 * 60_000;
const HEALTH_WAIT_MS = 5_000;

/**
 * Whether the error is this page being older than the server: a file of its build is gone
 * (ChunkLoadError; CSS_CHUNK_LOAD_FAILED for a webpack stylesheet), or the server does not know its
 * Server Action any more (Next's UnrecognizedActionError, known by the name it sets itself).
 * A product module's file (/_mf/…) never counts: the module's own card says it, and the panel stays.
 */
export function isVersionSkew(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code, message } = error as { name?: unknown; code?: unknown; message?: unknown };
  if (name === 'UnrecognizedActionError') return true;
  if (name !== 'ChunkLoadError' && code !== 'CSS_CHUNK_LOAD_FAILED') return false;
  return (
    typeof message === 'string' && message.includes('/_next/static/') && !message.includes('/_mf/')
  );
}

/** Whether this tab was loaded again for this a moment ago, or could not remember it. */
function justReloaded(): boolean {
  try {
    const last = Number(window.sessionStorage.getItem(MARK));
    return last > 0 && Date.now() - last < ONCE_IN_MS;
  } catch {
    return true;
  }
}

/** Notes this tab's reload; false when it cannot be remembered. */
function markReload(): boolean {
  try {
    const now = String(Date.now());
    window.sessionStorage.setItem(MARK, now);
    return window.sessionStorage.getItem(MARK) === now;
  } catch {
    return false;
  }
}

/** Whether the panel's own server answers; while it is being replaced the proxy's 502 does. */
async function serverAnswers(): Promise<boolean> {
  const giveUp = new AbortController();
  const timer = window.setTimeout(() => giveUp.abort(), HEALTH_WAIT_MS);
  try {
    return (await fetch('/api/health', { cache: 'no-store', signal: giveUp.signal })).ok;
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

/** What kept the page: the server does not answer, or a waiting write did not reach core. */
export type ReloadHeld = 'server' | 'work';

/**
 * Loads the page again when that takes nothing away: the server answers (else the person would
 * be left on the proxy's error page) and what waited on the page is with core. Null when it does.
 * `wanted` is asked last: the person may have gone on meanwhile, or the tab reloaded already.
 */
export async function reloadSafely(
  reload: () => void,
  wanted: () => boolean = () => true,
): Promise<ReloadHeld | null> {
  const finish = finishWork();
  if (!(await serverAnswers())) return 'server';
  if (!(await finish())) return 'work';
  if (wanted()) reload();
  return null;
}

/**
 * Loads the page again, once, when it is older than the server; true when it does. Otherwise the
 * caller's error screen stays: a second failure within five minutes, storage closed (nothing would
 * stop a loop), no connection, a server that does not answer, a waiting write that failed, any
 * other error, or `stillHere` says the screen is gone.
 * The error screen has already taken the place of what broke, a form in it included; only a form
 * mounted outside it can still have the browser ask (`beforeunload`).
 */
export async function recoverFromVersionSkew(
  error: unknown,
  reload: () => void,
  stillHere: () => boolean = () => true,
): Promise<boolean> {
  if (!isVersionSkew(error) || window.navigator.onLine === false || justReloaded()) return false;
  let reloading = false;
  await reloadSafely(reload, () => (reloading = stillHere() && !justReloaded() && markReload()));
  return reloading;
}
