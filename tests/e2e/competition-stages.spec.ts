import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { coreCallUrl } from '../../src/test/core-call';
import { stageAnswer, stageCore } from '../../src/test/stage-core';
import {
  APP_ALL,
  close,
  listen,
  prefer,
  settle,
  signIn,
  standInCore,
  TEAM_ALL,
  VIEWER_ALL,
} from './support/stand-in';

/**
 * A Competition of several Stages against a stand-in core, on a narrow phone (320) by keyboard with
 * axe (WCAG 2.2 AA, dark and light): a final is added, two are asked for and three go on because
 * they share a place, a corrected score is warned of, the advancement is taken back, and the result
 * is made of both by weights, each one's part in the preview. Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/competition-stages.spec.ts --project=chromium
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
const COMPETITION: Parameters<typeof stageCore>[0] = {
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'AIRLAB',
  name: 'Kod yarışı',
  slug: 'kod-yarisi-1f9c2e',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [
    {
      id: 'st1',
      position: 1,
      strategy: 'manual',
      config: {},
      configVersion: 1,
      visibility: 'live',
      updatedAt: '2026-10-01T09:00:00.123456Z',
    },
  ],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: null,
  can: { publish: true, attachSeries: true, assignStaff: true, archive: true },
};
const PEOPLE = [
  { entrantId: 'n1', displayName: 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu' },
  { entrantId: 'n2', displayName: 'Bora Örnek' },
  { entrantId: 'n3', displayName: 'Ceyda Örnek' },
  { entrantId: 'n4', displayName: 'Deniz Uzunsoyadlı Örnekoğlu' },
];
const PREVIEW = {
  basedOn: 'd1',
  version: 1,
  nothingToPublish: false,
  composite: {
    kind: 'weighted_sum',
    normalization: 'max',
    stages: [
      { stageId: 'st1', position: 1, name: '', weight: 40 },
      { stageId: 'st2', position: 2, name: 'Uluslararası Büyük Final', weight: 60 },
    ],
  },
  rows: [
    {
      rank: 1,
      entrantId: 'n1',
      displayName: 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu',
      nameState: 'shown',
      score: 86.667,
      rawScore: 86.667,
      stages: [
        { stageId: 'st1', rank: 1, score: 90, points: 40 },
        { stageId: 'st2', rank: 2, score: 1250.5, points: 46.667 },
      ],
    },
    {
      rank: 2,
      entrantId: 'n2',
      displayName: 'Bora Örnek',
      nameState: 'shown',
      score: 31.111,
      rawScore: 31.111,
      stages: [
        { stageId: 'st1', rank: 2, score: 70, points: 31.111 },
        { stageId: 'st2', rank: null, score: null, points: 0 },
      ],
    },
  ],
  warnings: [{ code: 'missing_stage_scores', entrantIds: ['n2'] }],
};
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000071',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

for (const theme of ['dark', 'light'] as const) {
  test(`aşama ekle, geçir, geri al, birleştir; 320, klavyeyle, ${theme}`, async ({
    page,
    baseURL,
  }) => {
    // axe on every step
    test.slow();
    const stages = stageCore(COMPETITION, PEOPLE);
    for (const [entrantId, points] of [
      ['n1', 90],
      ['n2', 70],
      ['n3', 70],
    ] as const)
      stages.score({ entrantId, points });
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
        query.get('lifecycle') ? [] : [stages.get()],
    });
    await listen(core, PORT);
    try {
      await page.route(
        (url) => /\/v1\/competitions\/c1(\/|$)/.test(url.pathname),
        async (route) => {
          const request = route.request();
          const { pathname, search } = new URL(request.url());
          if (pathname.endsWith('/results/preview')) {
            await route.fulfill({ json: PREVIEW });
            return;
          }
          const { status, json } = stageAnswer(
            stages,
            request.method(),
            coreCallUrl(pathname + search),
            request.postData() ? request.postDataJSON() : undefined,
          );
          await route.fulfill({ status, json });
        },
      );
      const sound = async (within = 'main') => {
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        ).toBeLessThanOrEqual(0);
        await settle(page);
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .include(within)
          .analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      };

      await page.setViewportSize({ width: 320, height: 720 });
      await prefer(page, theme);
      await signIn(page, baseURL!, YK);
      await page.goto('/events/e1/competition');
      await expect(page.getByLabel('Bora Örnek: puan')).toHaveValue('70');
      const bar = page.getByRole('region', { name: 'Aşamalar' });
      await expect(bar).toHaveCount(0);

      // The Event's page has one of its own
      const commands = page
        .getByRole('group', { name: 'Yarışma komutları' })
        .getByRole('button', { name: 'Diğer eylemler' });
      await commands.press('Enter');
      await page.getByRole('menuitem', { name: 'Aşama ekle…' }).press('Enter');
      const form = page.getByRole('dialog', { name: 'Aşama ekle', exact: true });
      const name = form.getByLabel('Ad', { exact: true });
      await expect(name).toBeFocused();
      await sound('[role=dialog]');
      await name.fill('Uluslararası Büyük Final');
      await name.press('Enter');
      await expect(form).toBeHidden();
      const final = bar.getByRole('button', { name: 'Uluslararası Büyük Final' });
      await expect(final).toHaveAttribute('aria-pressed', 'true');
      await expect(bar).toContainText('Henüz kimse geçmedi.');
      await sound();

      const first = bar.getByRole('button', { name: '1. aşama' });
      await first.press('Enter');
      await bar.getByRole('button', { name: 'Geçiş yap…' }).press('Enter');
      const drawer = page.locator('[data-slot="drawer-content"]');
      await expect(drawer).toHaveAccessibleName('Uluslararası Büyük Final aşamasına geçiş');
      await drawer.getByLabel('İlk kaç kişi').fill('2');
      await expect(
        drawer.getByRole('list', { name: 'Geçer · 3 kişi' }).getByText('2. sırayı paylaşıyor'),
      ).toHaveCount(2);
      await expect(drawer.getByRole('list', { name: 'Elenir · 1 kişi' })).toContainText('Deniz');
      await drawer.getByLabel('Neden').fill('İlk iki');
      await sound('[role=dialog]');
      await drawer.getByRole('button', { name: 'Geçiş yap: 3 kişi' }).press('Enter');
      await expect(drawer).toBeHidden();
      await expect(bar).toContainText('3 kişi Uluslararası Büyük Final aşamasına geçti');
      await expect(first).toBeFocused();

      const cell = page.getByLabel('Deniz Uzunsoyadlı Örnekoğlu: puan');
      await cell.fill('80');
      await cell.press('Enter');
      await expect(bar.getByText('Sıralama geçişten sonra değişti')).toBeVisible();
      await sound();

      await bar.getByRole('button', { name: 'Geçişi geri al…' }).press('Enter');
      const question = page.getByRole('alertdialog');
      await expect(question).toContainText('Orada yazılmış puanlar silinmez ama sayılmaz');
      await question.getByLabel('Neden').fill('Sıralama değişti');
      await sound('[role=alertdialog]');
      await question.getByRole('button', { name: 'Geçişi geri al' }).press('Enter');
      await expect(question).toBeHidden();
      await expect(bar.getByRole('button', { name: 'Geçiş yap…' })).toBeVisible();
      await expect(first).toBeFocused();
      expect(stages.advancements()).toMatchObject([
        { rule: 'top_n', n: 2, reason: 'İlk iki', revokedAt: expect.any(String) },
      ]);

      await commands.press('Enter');
      await page.getByRole('menuitem', { name: 'Birleşik sonuç…' }).press('Enter');
      const rule = page.getByRole('dialog', { name: 'Birleşik sonuç', exact: true });
      await rule.getByRole('button', { name: 'Ağırlıklı' }).press('Enter');
      await rule.getByLabel('1. aşama').fill('40');
      await expect(rule.getByRole('status')).toHaveText('Toplam 90, 100 olmalı');
      await sound('[role=dialog]');
      await rule.getByLabel('Uluslararası Büyük Final').fill('60');
      await rule.getByLabel('Neden').fill('Kural');
      await rule.getByLabel('Neden').press('Tab');
      await page.keyboard.press('Enter');
      await expect(rule).toBeHidden();
      await expect(bar).toContainText('Sonuç: 1. aşama %40 + Uluslararası Büyük Final %60');
      await sound();

      await page.getByRole('button', { name: 'İlan et…' }).press('Enter');
      const results = page.getByRole('dialog', { name: 'Sonuç ilanı', exact: true });
      await expect(results.getByRole('table', { name: 'Önizleme' })).toContainText(
        'Uluslararası Büyük Final: 2. sıra, 1.250,5 puan → 46,667',
      );
      await sound('[role=dialog]');
    } finally {
      await close(core);
    }
  });
}
