import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { MetricKey } from '../../src/lib/api/competition-predictions';
import { MANUAL, METRIC, PROBLEMS } from '../../src/test/competition-strategies';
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
 * A Competition scored by files of predictions against a stand-in core, on a narrow phone (320) by
 * keyboard with axe (WCAG 2.2 AA, dark and light): an answer key is refused with its line and then
 * set, what somebody sent is opened from the ranking, and the settings stay once a prediction came.
 * Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/competition-metric.spec.ts --project=chromium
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
  name: 'Veri Gecesi',
  description: '',
  location: 'YTÜ Davutpaşa',
  ownerTeam: 'AILAB',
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
  ownerTeam: 'AILAB',
  name: 'Tahmin yarışı',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [
    {
      id: 'st1',
      position: 1,
      strategy: 'metric',
      config: { preset: 'kaggle', metric: 'accuracy' },
      configVersion: 1,
      visibility: 'live',
      startsAt: '2026-10-02T15:00:00Z',
      endsAt: '2026-10-02T18:00:00Z',
      updatedAt: '2026-10-01T09:00:00Z',
    },
  ],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: null,
  can: { publish: true, attachSeries: true, assignStaff: true, archive: true },
};
const ROWS = [
  {
    rank: 1,
    entrantId: 'n1',
    displayName: 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu',
    score: 85.125,
    rawScore: 85.125,
    publicScore: 81.5,
    entryId: null,
  },
  {
    rank: null,
    entrantId: 'n2',
    displayName: 'Bora Örnek',
    score: null,
    rawScore: null,
    entryId: null,
  },
];
const unscored = ({ entrantId, displayName }: (typeof ROWS)[number]) => ({
  rank: null,
  entrantId,
  displayName,
  score: null,
  rawScore: null,
  entryId: null,
});
const PREDICTIONS = [
  {
    id: 'p3',
    entrantId: 'n1',
    submittedAt: '2026-10-02T16:40:10Z',
    state: 'queued',
    publicScore: null,
    final: false,
    fileRemoved: false,
  },
  {
    id: 'p2',
    entrantId: 'n1',
    submittedAt: '2026-10-02T16:20:10Z',
    state: 'failed',
    failure: 'row_twice',
    failureLine: 42,
    publicScore: null,
    final: false,
    fileRemoved: false,
  },
  {
    id: 'p1',
    entrantId: 'n1',
    submittedAt: '2026-10-02T15:12:05Z',
    state: 'scored',
    publicScore: 81.5,
    privateScore: 85.125,
    final: true,
    fileRemoved: false,
  },
];
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000082',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

for (const theme of ['dark', 'light'] as const) {
  test(`cevap anahtarı yükle, tahminlere bak; 320, klavyeyle, ${theme}`, async ({
    page,
    baseURL,
  }) => {
    // axe on every step
    test.slow();
    let key: MetricKey | null = null;
    // No prediction is there before the key, and the key stays once there is one
    let sent = false;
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
        query.get('lifecycle') ? [] : [COMPETITION],
      '/v1/competitions/c1': COMPETITION,
      '/v1/competition-strategies': [MANUAL, PROBLEMS, METRIC],
      '/v1/competitions/c1/leaderboard': () => ({
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'metric',
        public: { state: 'live', audience: 'everyone' },
        // Always so while predictions are taken, with or without a score
        aheadOfPublic: true,
        rows: sent ? ROWS : ROWS.map(unscored),
      }),
      '/v1/competitions/c1/stages/st1/predictions': PREDICTIONS,
    });
    await listen(core, PORT);
    try {
      let puts = 0;
      await page.route(
        (url) => url.pathname.endsWith('/v1/media'),
        (route) =>
          route.request().method() === 'POST'
            ? route.fulfill({ status: 201, json: { id: `m${puts}`, status: 'pending' } })
            : route.fallback(),
      );
      await page.route(
        (url) => url.pathname.endsWith('/stages/st1/metric-key'),
        async (route) => {
          if (route.request().method() !== 'PUT') return route.fulfill({ json: { key } });
          puts += 1;
          if (puts === 1)
            return route.fulfill({
              status: 422,
              contentType: 'application/problem+json',
              json: { status: 422, code: 'metric_key_invalid', reason: 'unreadable', line: 1 },
            });
          key = {
            columns: ['id', 'label'],
            rows: 1000,
            publicRows: 300,
            ready: true,
            locked: false,
            updatedAt: '2026-10-02T10:00:00Z',
          };
          return route.fulfill({ json: { key } });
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
      await expect(page.getByText('Anahtar yok')).toBeVisible();
      // No private score to keep yet
      await expect(page.getByText('Bu tabloyu yarışmayanlara gösterme.')).toBeVisible();
      await expect(page.getByText('Bu tabloyu başkalarına gösterme')).toHaveCount(0);
      await sound();

      await page.getByRole('button', { name: 'Anahtar yükle' }).press('Enter');
      const form = page.getByRole('dialog', { name: 'Cevap anahtarı yükle' });
      const file = form.getByLabel('Cevap anahtarı (CSV)');
      const pick = (text: string) =>
        file.setInputFiles({
          name: 'anahtar.csv',
          mimeType: 'text/csv',
          buffer: Buffer.from(text),
        });
      const save = form.getByRole('button', { name: 'Kaydet' });
      await pick('id;label\n1;kedi\n2;kopek\n');
      await expect(form).toContainText('Seçilen: anahtar.csv');
      await save.press('Enter');
      await expect(form.getByRole('alert')).toContainText(
        '1. satır: okunamadı. Virgülle ayrılmış iki değer',
      );
      await sound('[role=dialog]');
      await pick('id,label\n1,kedi\n2,kopek\n');
      await expect(form.getByRole('alert')).toHaveCount(0);
      await save.press('Enter');
      await expect(form).toBeHidden();
      await expect(page.getByText('Anahtar ayarlandı')).toBeVisible();
      await sound();

      sent = true;
      key = { ...key!, locked: true };
      await page.reload();
      await expect(page.getByText('Buradaki sıra gizli puanlara göre')).toBeVisible();
      await expect(page.getByText('Sırada ya da puanlanmış tahmin var')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Anahtarı değiştir' })).toHaveCount(0);
      await sound();

      await page
        .getByRole('button', { name: `${ROWS[0].displayName}: eylemler`, exact: true })
        .press('Enter');
      await page.getByRole('menuitem', { name: 'Tahminler…', exact: true }).press('Enter');
      const drawer = page.getByRole('dialog', { name: `${ROWS[0].displayName}: tahminler` });
      const lines = drawer.getByRole('list', { name: 'Tahminler' }).getByRole('listitem');
      await expect(lines.nth(1)).toContainText('Aynı satır iki kez geçiyor (42. satır)');
      await expect(lines.nth(2)).toContainText('Genel 81,5 · Gizli 85,125');
      await sound('[role=dialog]');
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();

      await page.getByRole('button', { name: 'Puanlama', exact: true }).press('Enter');
      const scoring = page.getByRole('dialog', { name: 'Puanlama' });
      await expect(scoring.getByLabel('Ölçüt')).toBeDisabled();
      await expect(scoring.getByLabel('Günlük gönderim')).toBeEnabled();
      await sound('[role=dialog]');
    } finally {
      await close(core);
    }
  });
}
