import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import {
  APP_ALL,
  close,
  commandsFit,
  listen,
  prefer,
  settle,
  signIn,
  standInCore,
  TEAM_ALL,
  VIEWER_ALL,
} from './support/stand-in';

/**
 * Many at once in a Competition, against a stand-in core, on a phone (375) by keyboard with axe
 * (WCAG 2.2 AA, dark and light): who came is added, everyone without a score gets one but the
 * organizer themself, and a tie whose decision lapsed is opened again. A question still closing
 * sends nothing twice and takes no focus back. Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/competition-bulk.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  timezoneId: 'Europe/Istanbul',
  video: 'off',
});

const EVENT = {
  id: 'e1',
  name: 'Algoritma Gecesi',
  description: '',
  location: 'YTÜ Davutpaşa',
  ownerTeam: 'AIRLAB',
  status: 'published',
  active: true,
  capacity: 40,
  ranked: true,
  startDate: '2026-10-02T18:00:00+03:00',
  endDate: '2026-10-02T21:00:00+03:00',
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  viewer: { via: 'privileged', can: VIEWER_ALL },
};
const COMPETITION = {
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'AIRLAB',
  name: 'Final',
  slug: 'final-1f9c2e',
  description: '',
  entrantMode: 'individual',
  teamMin: null,
  teamMax: null,
  status: 'running',
  stages: [{ id: 'st1', position: 1, strategy: 'manual', config: {}, configVersion: 1 }],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: null,
  unpublishedChanges: false,
  seriesId: null,
  scorePresets: [30, 50, 62.5],
  can: { publish: true, attachSeries: true, assignStaff: true, archive: true },
};
const PEOPLE: [string, string, number | null][] = [
  ['n1', 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu', 40],
  ['n2', 'Bora Örnek', 40],
  ['n3', 'Ceyda Örnek', 40],
  ['n4', 'Deniz Uzunsoyadlı Örnekoğlu', null],
  ['n5', 'Emre Örnek', null],
];
const ME = 'n5';
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000071',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

for (const theme of ['dark', 'light'] as const) {
  test(`gelenler, toplu puan, düşen karar; 375, klavyeyle, ${theme}`, async ({ page, baseURL }) => {
    const scores = new Map(PEOPLE.map(([id, , score]) => [id, score]));
    let people = PEOPLE.slice(0, 4);
    let decided: string | null = null;
    const sent: { path: string; body: unknown }[] = [];
    const board = () => ({
      competitionId: 'c1',
      stageId: 'st1',
      strategy: 'manual',
      rows: people.map(([entrantId, displayName]) => {
        const score = scores.get(entrantId) ?? null;
        const tied = score === 40;
        const above = people.filter(([id]) => (scores.get(id) ?? 0) > (score ?? 0)).length;
        return {
          rank: score === null ? null : above + (tied && decided && decided !== entrantId ? 2 : 1),
          entrantId,
          kind: 'individual',
          displayName,
          score,
          rawScore: score,
          tieReopened: tied && !decided,
          entryId: score === null ? null : `x-${entrantId}`,
        };
      }),
    });
    const lapsed = {
      id: 'a1',
      entrantId: 'n1',
      kind: 'tiebreak',
      aheadOf: ['n2'],
      reason: 'Ani ölüm turu',
      recordedAt: '2026-10-02T17:00:00Z',
      lapsed: true,
    };
    const core: http.Server = standInCore({
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
      },
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/events': [EVENT],
      '/v1/events/e1': EVENT,
      '/v1/events/e1/competitions': (query: URLSearchParams) =>
        query.get('lifecycle') ? [] : [COMPETITION],
      '/v1/competitions/c1': COMPETITION,
      '/v1/competitions/c1/leaderboard': board,
      '/v1/competitions/c1/adjustments': [lapsed],
    });
    await listen(core, PORT);
    try {
      await page.route(
        (url) => /\/v1\/competitions\/c1\//.test(url.pathname),
        async (route) => {
          const request = route.request();
          if (request.method() !== 'POST') return route.fallback();
          const path = new URL(request.url()).pathname.split('/v1/competitions/c1')[1];
          const body = request.postDataJSON();
          sent.push({ path, body });
          if (path === '/entrants/from-attendance') {
            people = PEOPLE;
            return route.fulfill({ json: { added: [{ id: ME }], skipped: 1 } });
          }
          if (path === '/adjustments') {
            decided = body.entrantId;
            return route.fulfill({ status: 201, json: { ...lapsed, id: 'a2', lapsed: false } });
          }
          const items = body.items as { entrantId: string; points: number }[];
          const mine = items.findIndex(({ entrantId }) => entrantId === ME);
          if (mine >= 0)
            return route.fulfill({
              status: 403,
              contentType: 'application/problem+json',
              json: {
                title: 'Refused',
                status: 403,
                code: 'own_entrant',
                errors: [{ index: mine, code: 'own_entrant' }],
              },
            });
          for (const { entrantId, points } of items) scores.set(entrantId, points);
          return route.fulfill({ status: 201, json: [] });
        },
      );
      const sound = async (page: Page, within?: string) => {
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        ).toBeLessThanOrEqual(0);
        await settle(page);
        const axe = new AxeBuilder({ page }).withTags([
          'wcag2a',
          'wcag2aa',
          'wcag21a',
          'wcag21aa',
          'wcag22aa',
        ]);
        const { violations } = await (within ? axe.include(within) : axe.include('main')).analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      };

      await page.setViewportSize({ width: 375, height: 812 });
      await prefer(page, theme);
      await signIn(page, baseURL!, YK);
      await page.goto('/events/e1/competition');
      await expect(page.getByText('Eşitlik kararı düştü')).toHaveCount(3);
      await sound(page);

      await page.getByRole('button', { name: 'Gelenleri ekle…' }).press('Enter');
      // By its slot: the drawer that opens over it below hides it from the roles
      const question = page.locator('[data-slot="confirm-dialog"]');
      const add = question.getByRole('button', { name: 'Gelenleri ekle' });
      await expect(add).toBeVisible();
      await settle(page);
      const at = (await add.boundingBox())!;
      // Fifty times slower, so that what follows happens while the question closes
      const motion = await page.context().newCDPSession(page);
      await motion.send('Animation.enable');
      await motion.send('Animation.setPlaybackRate', { playbackRate: 0.02 });
      await add.press('Enter');
      await expect(question).toHaveAttribute('data-ending-style');
      await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
      await expect(page.getByText('1 kişi eklendi')).toBeVisible();

      await page.getByRole('button', { name: 'Puansızlara puan ver' }).press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Puansızlara puan ver' });
      await expect(drawer.getByLabel('Puan', { exact: true })).toBeFocused();
      await expect(question).toBeVisible();
      // The second click on its button sent nothing
      expect(sent.map(({ path }) => path)).toEqual(['/entrants/from-attendance']);
      // Gone, it leaves the focus in the drawer that opened meanwhile
      await motion.send('Animation.setPlaybackRate', { playbackRate: 1 });
      await expect(question).toBeHidden();
      await expect(drawer.getByLabel('Puan', { exact: true })).toBeFocused();
      await drawer.getByRole('button', { name: '62,5' }).press('Enter');
      await drawer.getByRole('button', { name: '2 kişiye yaz' }).press('Enter');
      await expect(drawer.getByRole('alert')).toContainText('Hiç puan yazılmadı.');
      await expect(drawer.getByText('Kendi puanını yazamazsın', { exact: false })).toBeVisible();
      await sound(page, '[role=dialog]');
      await drawer.getByRole('button', { name: '1 kişiye yaz' }).press('Enter');
      await expect(drawer).toBeHidden();
      await expect(page.getByLabel('Deniz Uzunsoyadlı Örnekoğlu: puan')).toHaveValue('62,5');

      await page.getByRole('button', { name: 'Bora Örnek: öne geçir' }).press('Enter');
      // By its slot: the notice of the written decision has the same name and is a dialog too
      const tie = page.locator('[data-slot="drawer-content"]');
      await expect(tie).toHaveAccessibleName('Bora Örnek: eşitlik kararı');
      await tie.getByLabel('Neden').fill('Yeni tur');
      await sound(page, '[role=dialog]');
      await tie.getByRole('button', { name: 'Kararı yaz' }).press('Enter');
      await expect(tie).toBeHidden();
      await expect(page.getByText('Eşitlik kararı düştü')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Bora Örnek: eylemler' })).toBeFocused();
      expect(sent.map(({ path }) => path)).toEqual([
        '/entrants/from-attendance',
        '/scores/bulk',
        '/scores/bulk',
        '/adjustments',
      ]);
      expect(sent[3].body).toMatchObject({ kind: 'tiebreak', aheadOf: ['n1', 'n3'] });
    } finally {
      await close(core);
    }
  });
}

test('1280: komutlar bir satıra sığar', async ({ page, baseURL }) => {
  // The most commands at once where people alone enter and points are written by hand
  const latestResult = { version: 1, publishedAt: '2026-10-02T19:00:00Z' };
  const widest = { ...COMPETITION, latestResult };
  const core = standInCore({
    '/v1/users/me/capabilities': {
      can: APP_ALL,
      otherTeams: { can: TEAM_ALL },
      noOwnerTeam: { can: TEAM_ALL },
    },
    '/v1/users/me': {},
    '/v1/users/me/shell': { products: [] },
    '/v1/events': [EVENT],
    '/v1/events/e1': EVENT,
    '/v1/events/e1/competitions': (query: URLSearchParams) =>
      query.get('lifecycle') ? [] : [widest],
    '/v1/competitions/c1': widest,
    '/v1/competitions/c1/leaderboard': {
      competitionId: 'c1',
      stageId: 'st1',
      strategy: 'manual',
      rows: [],
    },
  });
  await listen(core, PORT);
  try {
    await page.setViewportSize({ width: 1280, height: 900 });
    await prefer(page, 'light');
    await signIn(page, baseURL!, YK);
    await page.goto('/events/e1/competition');
    const bar = page.getByRole('group', { name: 'Yarışma komutları' });
    for (const name of ['Katılımcı ekle', 'Gelenleri ekle…', 'Yeniden ilan et…'])
      await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
    await commandsFit(page);
  } finally {
    await close(core);
  }
});
