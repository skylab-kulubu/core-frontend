import { cookies, headers } from 'next/headers';
import { CORE_API_URL } from '@/lib/api/core-url';
import { SHELL_TIMEOUT_MS } from '@/lib/api/shell';
import { isJwtExpired } from '@/lib/auth/jwt-expiry';
import { readSessionAccessToken } from '@/lib/auth/session-cookies';
import { shellAnswerFrom } from '@/lib/shell-apps';
import { moduleAt, type PanelModule } from './registry';

/**
 * The person's module at `prefix`, asked of core before the page is answered, so that an address
 * without one is a real 404. null: core lists none there (no such address or not this person's;
 * core does not say which). `'unknown'`: the browser asks instead, through the panel's API. So it
 * is on a move inside the panel (its answer is there already), when core could not be asked or its
 * answer without one is incomplete, and when the token has run out: a page may not write cookies,
 * so it cannot renew the session.
 */
export async function readModuleAt(prefix: string): Promise<PanelModule | null | 'unknown'> {
  const destination = (await headers()).get('sec-fetch-dest');
  if (destination && destination !== 'document') return 'unknown';
  const token = readSessionAccessToken(await cookies());
  if (!token || isJwtExpired(token)) return 'unknown';
  try {
    const answer = await fetch(`${CORE_API_URL}/v1/users/me/shell`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(SHELL_TIMEOUT_MS),
    });
    // A core without the route has no modules
    if (answer.status === 404) return null;
    const shell = answer.ok ? shellAnswerFrom(await answer.json()) : null;
    if (!shell) return 'unknown';
    return moduleAt(shell.apps, prefix) ?? (shell.incomplete ? 'unknown' : null);
  } catch {
    return 'unknown';
  }
}
