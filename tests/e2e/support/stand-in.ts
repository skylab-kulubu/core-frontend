import { expect, type Locator, type Page } from '@playwright/test';
import http from 'node:http';

/**
 * What the browser specs share: a stand-in core on E2E_CORE_PORT (the panel is built with
 * `NEXT_PUBLIC_API_URL` pointing at it and its server calls it), a signed-in session as the
 * callback leaves it, the theme and reduced motion, and a page settled for a reader such as axe.
 */

/**
 * core's decisions (internal/authz/capabilities.go): a Team's (in `teams[].can`, `otherTeams.can`,
 * `noOwnerTeam.can`) and the app's (in the top `can`); core sends each kind only in its own map.
 */
export const TEAM_KEYS = [
  'event.create',
  'event.update',
  'event.delete',
  'event.assignDoorStaff',
  'ticket.read',
  'ticket.assign',
  'door.checkIn',
  'competitor.read',
  'competitor.create',
  'competitor.update',
  'competitor.delete',
  'competition.manage',
  'competition.archive',
  'series.manage',
  'certificate.read',
  'certificate.issue',
  'certificate.revoke',
  'certificateTemplate.read',
  'certificateTemplate.create',
  'certificateTemplate.update',
  'certificateTemplate.assign',
] as const;

export const APP_KEYS = [
  'season.write',
  'group.read',
  'group.write',
  'user.read',
  'user.readFull',
  'user.write',
  'user.create',
  'user.delete',
  'media.list',
  'media.delete',
  'media.readPrivate',
  'media.uploadEventMedia',
  'media.uploadCertificateTemplateMedia',
  'media.uploadCertificateFont',
  'url.create',
  'url.listMine',
  'url.moderate',
  'url.moderateWrite',
  'formLink.read',
  'formLink.write',
  'githubActivity.read',
  'audit.read',
  'subjectRequest.manage',
  'apps.read',
  'apps.assign',
] as const;

/** core's decision on one Event (GET /v1/events/{id} `viewer.can`, event/authz_resource.go). */
export const VIEWER_KEYS = [
  'event.update',
  'event.delete',
  'event.publish',
  'event.manageOrganizers',
  'event.assignDoorStaff',
  'ticket.read',
  'ticket.assign',
  'certificate.issue',
  'certificate.revoke',
  'certificate.read',
  'certificate.template.assign',
  'competition.manage',
  'competition.archive',
  'door.checkIn',
] as const;

/** A map of `keys`: those in `yes` true, every other false, as core answers. */
export function decisions(
  keys: readonly string[],
  yes: readonly string[],
): Record<string, boolean> {
  return Object.fromEntries(keys.map((key) => [key, yes.includes(key)]));
}

/** As core answers an ADMIN or YK member: yes to every decision of the kind. */
export const APP_ALL = decisions(APP_KEYS, APP_KEYS);
export const TEAM_ALL = decisions(TEAM_KEYS, TEAM_KEYS);
export const VIEWER_ALL = decisions(VIEWER_KEYS, VIEWER_KEYS);

/**
 * A stand-in core: `reads` by path (a function gets the query), every other GET an empty list,
 * every write 404 but those in `writes` ("PUT /v1/…"). `calls` records each request's method and
 * path.
 */
export function standInCore(
  reads: Record<string, unknown | ((query: URLSearchParams) => unknown)>,
  calls: { method: string; path: string }[] = [],
  writes: Record<string, unknown> = {},
) {
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    calls.push({ method: req.method ?? 'GET', path: url.pathname });
    req.resume();
    req.on('end', () => {
      const written = writes[`${req.method} ${url.pathname}`];
      const found = req.method === 'GET' || written !== undefined;
      res.writeHead(found ? 200 : 404, { 'Content-Type': 'application/json' });
      if (req.method !== 'GET') return res.end(JSON.stringify(written ?? { status: 404 }));
      const known = reads[url.pathname];
      const body = typeof known === 'function' ? known(url.searchParams) : known;
      // Any other read is a collection: an empty list
      res.end(JSON.stringify(body ?? []));
    });
  });
}

export async function listen(server: http.Server, port: number) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

export async function close(server: http.Server) {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A session as the callback leaves it (httpOnly cookies the page cannot read). */
export async function signIn(
  page: Page,
  baseURL: string,
  who: { id: string; first: string; last: string; groups: string[]; roles?: string[] },
) {
  const now = Math.floor(Date.now() / 1000);
  const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    sub: who.id,
    given_name: who.first,
    family_name: who.last,
    email: `${who.first.toLowerCase()}@example.com`,
    preferred_username: who.first.toLowerCase(),
    groups: who.groups,
    resource_access: who.roles ? { core: { roles: who.roles } } : undefined,
    auth_time: now,
    iat: now,
    exp: now + 3600,
  })}.x`;
  const domain = new URL(baseURL).hostname;
  await page.context().addCookies([
    { name: 'auth_token', value: token, domain, path: '/', httpOnly: true },
    { name: 'session_auth_time', value: String(now), domain, path: '/', httpOnly: true },
  ]);
}

/** The theme and reduced motion, set before the panel's own theme script reads them. */
export async function prefer(page: Page, theme: 'dark' | 'light') {
  await page.addInitScript((value) => {
    window.localStorage.setItem('skylcn:theme', value);
    window.localStorage.setItem('skylcn:motion', 'reduced');
  }, theme);
}

/** Fonts loaded, finite transitions at their end, endless ones paused. */
export async function settle(page: Page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    for (let round = 0; round < 3; round += 1) {
      for (const animation of document.getAnimations()) {
        if (animation.effect?.getComputedTiming().iterations === Infinity) animation.pause();
        else animation.finish();
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }
  });
}

/** The words of a name that take more than one line: broken in the middle for want of room. */
export const brokenWords = (name: Locator) =>
  name.evaluate((box) => {
    const text = document.createTreeWalker(box, NodeFilter.SHOW_TEXT).nextNode()!;
    return [...text.textContent!.matchAll(/\S+/g)]
      .filter((word) => {
        const range = document.createRange();
        range.setStart(text, word.index);
        range.setEnd(text, word.index + word[0].length);
        return new Set([...range.getClientRects()].map((rect) => rect.top)).size > 1;
      })
      .map((word) => word[0]);
  });

/** A competition's commands stand on one line, none of them past the edge. */
export async function commandsFit(page: Page) {
  await settle(page);
  const { needs, has } = await page
    .getByRole('group', { name: 'Yarışma komutları' })
    .evaluate((bar) => ({ needs: bar.scrollWidth, has: bar.clientWidth }));
  expect(needs, `${needs} px, yer ${has} px`).toBeLessThanOrEqual(has);
}
