import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import http from 'node:http';
import { FEW_YEAR, NOW, YEAR } from '../../src/test/news-summary';
import * as shared from './support/stand-in';

/**
 * Sonuçlar of the news area: a year's cards, charts and table on a phone and a desktop, in both
 * themes, by keyboard and with axe, against a stand-in core. Over an older core the area is as
 * it was.
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/news-year.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT ile açılan panel gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: process.env.PW_CHROMIUM_PATH ? 'off' : 'retain-on-failure',
});

const PHONE = { width: 375, height: 812 };
const DESKTOP = { width: 1440, height: 900 };
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  first: 'Deneme',
  last: 'Yönetici',
  groups: ['/ADMIN'],
};
const news = {
  mode: 'on',
  writableTeams: [],
  reviewTeams: [],
  canApprove: true,
  canManage: true,
  canReadAll: true,
  surfaces: [{ key: 'ana-site', name: 'Ana site' }],
};

type Answer = [number, unknown];
let core: http.Server;
let year: Answer;
let reads: number;

test.beforeEach(async () => {
  year = [200, YEAR];
  reads = 0;
  core = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    if (url.pathname === '/v1/news/measures/summary') reads += 1;
    const known: Record<string, Answer> = {
      '/v1/users/me': [200, {}],
      '/v1/users/me/shell': [200, { products: [] }],
      '/v1/users/me/capabilities': [
        200,
        {
          can: shared.APP_ALL,
          otherTeams: { can: shared.TEAM_ALL },
          noOwnerTeam: { can: shared.TEAM_ALL },
          managedTeams: [],
          news,
        },
      ],
      '/v1/news': [200, { items: [], nextCursor: null }],
      '/v1/seasons': [
        200,
        [
          { id: 's-2627', name: '2026-2027', startDate: '2026-09-01', endDate: '2027-06-30' },
          { id: 's-2526', name: '2025-2026', startDate: '2025-09-01', endDate: '2026-06-30' },
        ],
      ],
      '/v1/news/measures/summary': url.searchParams.get('season') ? [200, FEW_YEAR] : year,
    };
    const [status, body] = known[url.pathname] ?? [200, []];
    req.resume();
    req.on('end', () => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  await shared.listen(core, PORT);
});
test.afterEach(() => shared.close(core));

async function open(page: Page, baseURL: string, theme: 'dark' | 'light', size: typeof PHONE) {
  await page.clock.setFixedTime(new Date(NOW));
  await page.setViewportSize(size);
  await shared.prefer(page, theme);
  await shared.signIn(page, baseURL, YK);
}

async function clean(page: Page) {
  await shared.settle(page);
  const { violations } = await new AxeBuilder({ page })
    .include('main')
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
}

const tabs = (page: Page) =>
  page.getByRole('navigation', { name: 'Haberler ve duyurular' }).getByRole('link');
const teams = (page: Page) =>
  page
    .locator('[data-slot="card"]')
    .filter({ has: page.getByRole('heading', { name: 'Ekipler' }) })
    .getByRole('listitem');

for (const theme of ['dark', 'light'] as const) {
  test(`Sonuçlar: sekmeden, tek istekle, klavyeyle (${theme})`, async ({ page, baseURL }) => {
    await open(page, baseURL!, theme, DESKTOP);
    await page.goto('/news');
    await tabs(page).filter({ hasText: 'Sonuçlar' }).press('Enter');
    await expect(page).toHaveURL('/news/results');
    await expect(tabs(page).filter({ hasText: 'Sonuçlar' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByText("Geçen yıl 25 Aralık'a kadar yayımlananlar: 30")).toBeVisible();
    const chart = page.getByRole('figure').filter({ hasText: 'Aylık yayın' });
    await expect(chart).toBeVisible();
    await clean(page);

    // The chart again as a table, for who cannot see it: four months, not ten
    await chart.getByRole('button', { name: 'Tablo olarak göster' }).press('Enter');
    await expect(chart.getByRole('row')).toHaveCount(5);
    const before = reads;
    await page.getByRole('combobox', { name: 'Ölçü' }).selectOption('Bağlantıya tıklayan');
    await expect(teams(page)).toHaveText(['SKY LAB401', 'AIRLAB342', 'WEBLABGösterilmiyor']);
    await page.getByText('Ekip tablosu').first().press('Enter');
    await expect(page.getByRole('rowheader', { name: 'WEBLAB' })).toBeVisible();
    await clean(page);
    expect(reads).toBe(before);
  });

  test(`Sonuçlar: telefonda, başka yıl, tek ekip (${theme})`, async ({ page, baseURL }) => {
    await open(page, baseURL!, theme, PHONE);
    await page.goto('/news/results');
    await expect(page.getByRole('link', { name: 'Hackathon takım başvurusu' })).toBeVisible();
    await page.getByText('Ekip tablosu').first().press('Enter');
    await clean(page);

    await page.getByRole('combobox', { name: 'Yıl' }).selectOption('2025-2026');
    await expect(page).toHaveURL('/news/results?season=s-2526');
    await expect(page.getByText('1 haber, 2 duyuru')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ekipler' })).toHaveCount(0);
    await expect(page.getByText('Gösterilmiyor', { exact: true }).first()).toBeVisible();
    await clean(page);
  });
}

test('Eski core: alanda sekme yok', async ({ page, baseURL }) => {
  year = [404, { status: 404, title: 'Not Found' }];
  await open(page, baseURL!, 'light', DESKTOP);
  const read = page.waitForResponse((res) => res.url().endsWith('/v1/news/measures/summary'));
  await page.goto('/news');
  await read;
  await expect(tabs(page).first()).toBeVisible();
  await expect(tabs(page).filter({ hasText: 'Sonuçlar' })).toHaveCount(0);
});
