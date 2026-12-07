import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import http from 'node:http';

/**
 * Accessibility of the panel's main pages with axe-core (WCAG 2.0, 2.1 and 2.2, A and AA), in
 * Chromium, in the dark theme (the default) and the light one, as an ADMIN against a stand-in core
 * that answers every list empty. The panel is built with `NEXT_PUBLIC_API_URL` pointing at the
 * stand-in, like the other specs here:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/a11y.spec.ts --project=chromium
 *
 * A violation that needs a design decision is listed in KNOWN (page, rule, a piece of the
 * element's HTML, the reason); any other violation fails the test. No rule is switched off.
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: 'off',
});

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// `page: '*'` is every signed-in page (the shell around them).
const KNOWN: { page: string; rule: string; html: string; reason: string }[] = [
  {
    page: '*',
    rule: 'label-content-name-mismatch',
    html: 'aria-label="Kulüp konsolları"',
    reason:
      "skylcn-ui's console switcher (AppShell) is named 'Kulüp konsolları' but shows the current console's name; the shell is Kaan's to change",
  },
];

/** Every decision core sends (internal/authz/capabilities.go), as core answers an ADMIN: yes. */
const ADMIN_CAN = Object.fromEntries(
  [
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
    'certificate.read',
    'certificate.issue',
    'certificate.revoke',
    'certificateTemplate.read',
    'certificateTemplate.create',
    'certificateTemplate.update',
    'certificateTemplate.assign',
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
  ].map((key) => [key, true]),
);

/**
 * core's reads for an ADMIN whose club is empty: every decision yes (so the pages draw their
 * write buttons too), every list empty, every record a stub.
 */
function standInCore() {
  const reads: Record<string, unknown> = {
    '/v1/users/me/capabilities': {
      can: ADMIN_CAN,
      otherTeams: { can: ADMIN_CAN },
      noOwnerTeam: { can: ADMIN_CAN },
      managedTeams: [],
      news: {
        mode: 'on',
        writableTeams: [],
        reviewTeams: [],
        canApprove: true,
        canManage: true,
        canReadAll: true,
        surfaces: [{ key: 'ana-site', name: 'Ana site' }],
      },
    },
    '/v1/users/me': {},
    '/v1/users/me/shell': { products: [] },
    '/v1/dashboard/summary': {
      generatedAt: new Date().toISOString(),
      timeZone: 'Europe/Istanbul',
      ownerTeams: [],
      events: { total: 0, upcoming: 0, live: 0, byMonth: [] },
      applications: { total: 0, members: 0, guests: 0, checkedIn: 0, daily: [] },
      eventStats: [],
      members: null,
    },
  };
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    req.resume();
    req.on('end', () => {
      res.writeHead(req.method === 'GET' ? 200 : 404, { 'Content-Type': 'application/json' });
      if (req.method !== 'GET') return res.end(JSON.stringify({ status: 404 }));
      const known = reads[url.pathname];
      // Any other read is a collection: an empty list
      res.end(JSON.stringify(known ?? []));
    });
  });
}

async function listen(server: http.Server, port: number) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

async function close(server: http.Server) {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** An ADMIN's session, as the callback leaves it (see bff.spec.ts). */
async function signIn(page: Page, baseURL: string) {
  const now = Math.floor(Date.now() / 1000);
  const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    sub: 'aaaaaaaa-0000-4000-8000-000000000001',
    given_name: 'Deneme',
    family_name: 'Yönetici',
    email: 'yonetici@example.com',
    preferred_username: 'yonetici',
    groups: ['/ADMIN'],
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
async function prefer(page: Page, theme: 'dark' | 'light') {
  await page.addInitScript((value) => {
    window.localStorage.setItem('skylcn:theme', value);
    window.localStorage.setItem('skylcn:motion', 'reduced');
  }, theme);
}

/** Fonts loaded, finite transitions at their end, endless ones paused: axe reads the end state. */
async function settle(page: Page) {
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

/**
 * Each page by the h1 it draws when it works: an error scene or "no access" draws an h1 too, so
 * the name is what proves axe reads the page itself. The sign-in page shows a state of its own
 * (a plain /login goes on to Keycloak); `write` is a button only a writer sees.
 */
const PAGES: { name: string; path: string; h1: string; signedIn: boolean; write?: string }[] = [
  { name: 'giriş', path: '/login?error=access_denied', h1: 'Giriş yapılamadı', signedIn: false },
  { name: 'özet', path: '/dashboard', h1: 'Özet', signedIn: true },
  { name: 'etkinlikler', path: '/events', h1: 'Etkinlikler', signedIn: true },
  {
    name: 'kullanıcılar',
    path: '/users',
    h1: 'Kullanıcılar',
    signedIn: true,
    write: 'Kullanıcı ekle',
  },
  { name: 'gruplar', path: '/groups', h1: 'Gruplar', signedIn: true, write: 'Grup ekle' },
  { name: 'sezonlar', path: '/seasons', h1: 'Sezonlar', signedIn: true, write: 'Sezon ekle' },
  { name: 'haberler', path: '/news', h1: 'Haberler ve duyurular', signedIn: true },
  { name: 'kısa link', path: '/urls', h1: 'Kısa link', signedIn: true, write: 'Kısa link ekle' },
];

test.describe('Erişilebilirlik (axe, WCAG 2.2 AA)', () => {
  let core: http.Server;

  test.beforeEach(async () => {
    core = standInCore();
    await listen(core, PORT);
  });

  test.afterEach(async () => {
    await close(core);
  });

  for (const theme of ['dark', 'light'] as const) {
    for (const { name, path, h1, signedIn, write } of PAGES) {
      test(`${name} (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
        page,
        baseURL,
      }, testInfo) => {
        await prefer(page, theme);
        if (signedIn) await signIn(page, baseURL!);
        await page.goto(path);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.waitForLoadState('networkidle');
        await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
        if (write) await expect(page.getByRole('button', { name: write }).first()).toBeVisible();
        await settle(page);

        const results = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
        const known = KNOWN.filter(
          (entry) => entry.page === name || (entry.page === '*' && signedIn),
        );
        const unexpected: string[] = [];
        for (const violation of results.violations) {
          for (const node of violation.nodes) {
            if (known.some((k) => k.rule === violation.id && node.html.includes(k.html))) continue;
            unexpected.push(
              `${violation.id} [${violation.impact}] ${violation.help}\n    ${node.target.join(' ')}\n    ${node.html.slice(0, 200)}`,
            );
          }
        }
        await testInfo.attach('axe.json', {
          body: JSON.stringify(results.violations, null, 2),
          contentType: 'application/json',
        });
        expect(unexpected, `axe: ${path} (${theme})\n  ${unexpected.join('\n  ')}`).toEqual([]);
      });
    }
  }
});
