import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import {
  APP_ALL,
  close,
  listen,
  prefer,
  settle,
  signIn,
  standInCore as sharedStandIn,
  TEAM_ALL,
  VIEWER_ALL,
} from './support/stand-in';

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
      "skylcn-ui's console switcher (AppShell) is named 'Kulüp konsolları' but shows the current console's name; the shell is skylcn-ui's to change",
  },
];

/**
 * core's reads for an ADMIN whose club is empty: every decision yes (so the pages draw their
 * write buttons too), every list empty, every record a stub.
 */
function standInCore() {
  return sharedStandIn({
    '/v1/users/me/capabilities': {
      can: APP_ALL,
      otherTeams: { can: TEAM_ALL },
      noOwnerTeam: { can: TEAM_ALL },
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

/**
 * A competition's result on a phone and by keyboard: the names of the ranking are read whole, the
 * published result is shown before it is published, and a refusal loses nothing that was typed.
 */
test.describe('Yarışma sonucu (telefon, klavye, axe)', () => {
  const NAME = 'Abdurrahman Karaoğlu';
  const EVENT = {
    id: 'e1',
    name: 'Yıldız Hackathon',
    description: '',
    location: 'YTÜ Davutpaşa',
    ownerTeam: 'GECEKODU',
    status: 'published',
    active: true,
    capacity: 40,
    ranked: true,
    startDate: '2027-03-12T18:00:00+03:00',
    endDate: '2027-03-12T21:00:00+03:00',
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    viewer: { via: 'privileged', can: VIEWER_ALL },
  };
  const COMPETITION = {
    id: 'c1',
    eventId: 'e1',
    ownerTeam: 'GECEKODU',
    name: 'Kod yarışı',
    description: '',
    entrantMode: 'individual',
    status: 'closed',
    stages: [],
    createdAt: '2026-12-01T10:00:00Z',
    updatedAt: '2026-12-01T10:00:00Z',
    publicResults: true,
    latestResult: { version: 1, publishedAt: '2026-12-20T15:30:00Z' },
    unpublishedChanges: true,
    can: { publish: true },
  };
  const ROWS = [
    { entrantId: 'n1', displayName: NAME, rank: 1, rawScore: 60, score: 50, adjustments: -10 },
    { entrantId: 'n2', displayName: 'Bora Örnek', rank: 2, rawScore: 40.5, score: 40.5 },
  ];
  const RESULT = '/v1/competitions/c1/results';
  const VERSION = {
    id: 'r1',
    competitionId: 'c1',
    version: 1,
    publishedAt: '2026-12-20T15:30:00Z',
    publishedByName: 'Ayşe Örnek',
    entrants: 2,
  };
  const shown = ROWS.map((row) => ({ ...row, nameState: 'shown' }));
  let core: http.Server;

  test.beforeEach(async ({ page, baseURL }) => {
    core = sharedStandIn({
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
        managedTeams: [],
      },
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/events': [EVENT],
      '/v1/events/e1': EVENT,
      '/v1/events/e1/competitions': (query: URLSearchParams) =>
        query.get('lifecycle') ? [] : [COMPETITION],
      '/v1/competitions/c1': COMPETITION,
      '/v1/competitions/c1/leaderboard': {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'manual',
        rows: ROWS.map((row) => ({ ...row, entryId: `x-${row.entrantId}` })),
      },
      '/v1/competitions/c1/entrants': ROWS.map((row) => ({
        id: row.entrantId,
        competitionId: 'c1',
        displayName: row.displayName,
        status: 'active',
        nameHidden: false,
        members: [],
        createdAt: '2026-12-01T10:00:00Z',
      })),
      [RESULT]: [VERSION],
      [`${RESULT}/1`]: { ...VERSION, rows: shown },
      [`${RESULT}/preview`]: {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'manual',
        basedOn: 'ozet-2',
        version: 2,
        nothingToPublish: false,
        rows: shown,
        warnings: [],
      },
    });
    await listen(core, PORT);
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      first: 'Deneme',
      last: 'Yönetici',
      groups: ['/ADMIN'],
    });
  });

  test.afterEach(async () => {
    await close(core);
  });

  const problems = async (page: Page) => {
    await settle(page);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
    return violations.flatMap((violation) =>
      violation.nodes
        .filter((node) => !KNOWN.some((k) => k.rule === violation.id && node.html.includes(k.html)))
        .map((node) => `${violation.id}: ${node.html.slice(0, 200)}`),
    );
  };
  const overflow = (page: Page) =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const tracks = (page: Page) =>
    page
      .getByRole('row')
      .filter({ hasText: NAME })
      .first()
      .evaluate((row) => getComputedStyle(row).gridTemplateColumns.split(' '));

  for (const theme of ['dark', 'light'] as const) {
    test(`375 genişlikte ad okunur, ilan klavyeyle yapılır (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await prefer(page, theme);
      const answers = [
        { status: 409, body: { status: 409, title: 'Conflict', code: 'result_changed' } },
        { status: 201, body: { ...VERSION, version: 2, rows: shown } },
      ];
      const sent: unknown[] = [];
      await page.route(
        (url) => url.pathname.endsWith(RESULT),
        async (route) => {
          if (route.request().method() !== 'POST') return route.fallback();
          sent.push(route.request().postDataJSON());
          const { status, body } = answers[sent.length - 1];
          return route.fulfill({
            status,
            contentType: status < 400 ? 'application/json' : 'application/problem+json',
            body: JSON.stringify(body),
          });
        },
      );
      await page.goto('/events/e1/competition');
      const score = page.getByLabel(`${NAME}: puan`);
      await expect(score).toBeVisible();

      // The whole name: nothing of it cut, and the score, its note and the menu beside it
      const name = page.getByRole('row').getByText(NAME, { exact: true });
      expect(
        await name.evaluate(
          (box) =>
            box.scrollWidth <= box.clientWidth && getComputedStyle(box).textOverflow !== 'ellipsis',
        ),
      ).toBe(true);
      const menu = page.getByRole('button', { name: `${NAME}: eylemler` });
      for (const part of [name, score, menu, page.getByText('−10 · toplam 50')]) {
        const box = (await part.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(375);
      }
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await problems(page)).toEqual([]);

      const command = page.getByRole('button', { name: 'Yeniden ilan et…' });
      await command.focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Sonuç ilanı' });
      const reason = drawer.getByLabel('Gerekçe');
      await expect(drawer.getByRole('table', { name: 'Önizleme' })).toBeVisible();
      await reason.focus();
      await page.keyboard.type('Ceza işlendi');
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await problems(page)).toEqual([]);

      const publish = drawer.getByRole('button', { name: 'Yeniden ilan et' });
      await publish.focus();
      await page.keyboard.press('Enter');
      await expect(drawer.getByRole('alert')).toContainText('Sonuç bu arada değişti');
      await expect(reason).toHaveValue('Ceza işlendi');
      await expect(publish).toBeFocused();
      expect(await problems(page)).toEqual([]);
      await page.keyboard.press('Enter');
      await expect(drawer).toBeHidden();
      await expect(command).toBeFocused();
      expect(sent).toEqual([
        { basedOn: 'ozet-2', reason: 'Ceza işlendi' },
        { basedOn: 'ozet-2', reason: 'Ceza işlendi' },
      ]);

      const version = page.getByRole('button', { name: 'Sürüm 1: aç' });
      await version.focus();
      await page.keyboard.press('Enter');
      const old = page.getByRole('dialog', { name: 'Sürüm 1' });
      await expect(old.getByRole('table', { name: 'Sürüm 1' })).toContainText(NAME);
      expect(await problems(page)).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(old).toBeHidden();
      await expect(version).toBeFocused();
    });
  }

  test('geniş ekranda sütunlar aynı, ceza çekmecesinde etiket kutunun üstünde', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 820 });
    await prefer(page, 'dark');
    await page.goto('/events/e1/competition');
    await expect(page.getByLabel(`${NAME}: puan`)).toBeVisible();
    const [rank, , score, menu] = await tracks(page);
    expect([rank, score, menu]).toEqual(['48px', '120px', '40px']);
    await page.getByRole('button', { name: `${NAME}: eylemler` }).click();
    await page.getByRole('menuitem', { name: 'Ceza ya da ek puan…' }).click();
    const drawer = page.getByRole('dialog', { name: new RegExp(NAME) });
    const field = drawer.getByLabel('Puan', { exact: true });
    await expect(field).toBeVisible();
    await settle(page);
    const label = (await drawer.getByText('Puan', { exact: true }).last().boundingBox())!;
    const box = (await field.boundingBox())!;
    expect(box.y - (label.y + label.height)).toBeGreaterThanOrEqual(3);
    expect(Math.abs(box.x - label.x)).toBeLessThanOrEqual(1);
  });
});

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
        if (signedIn) {
          await signIn(page, baseURL!, {
            id: 'aaaaaaaa-0000-4000-8000-000000000001',
            first: 'Deneme',
            last: 'Yönetici',
            groups: ['/ADMIN'],
          });
        }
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
