import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import http from 'node:http';
import { FEW, QUIET, USUAL, inList } from '../../src/test/news-measures';
import * as shared from './support/stand-in';

/**
 * What came of a News: the two columns of the list and the record's Sonuçlar tab, on a phone and
 * a desktop, in both themes, by keyboard and with axe, against a stand-in core. The days core
 * withholds are a gap in the line and a dash in its table, not 0; an older core, which answers
 * 400 to the list's read and 404 to the record's, leaves both pages as they were.
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/news-measures.spec.ts --project=chromium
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
const NEWS_ID = '11111111-2222-3333-4444-555555555555';
const TITLE = 'Hackathon sonuçları';
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  first: 'Deneme',
  last: 'Yönetici',
  groups: ['/ADMIN'],
};
const TEAM = {
  id: 'g-airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'Yapay Zekâ' },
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

const row = (id: string, title: string, live = true) => ({
  id,
  kind: 'haber',
  ownerTeamId: TEAM.id,
  ownerTeam: TEAM,
  slug: null,
  state: live ? 'live' : 'draft',
  title,
  surfaces: ['ana-site'],
  publishAt: null,
  createdAt: '2026-12-20T09:00:00Z',
  updatedAt: '2026-12-20T09:00:00Z',
  revision: 1,
  live,
  publication: live ? 'live' : 'none',
  can: { read: true },
});

const record = {
  ...row(NEWS_ID, TITLE),
  source: 'panel',
  draft: null,
  pending: null,
  live: {
    id: 'v1',
    newsId: NEWS_ID,
    number: 1,
    state: 'live',
    createdAt: '2026-12-20T09:00:00Z',
    updatedAt: '2026-12-20T09:00:00Z',
    title: TITLE,
    summary: 'Yarışmayı üç takım kazandı.',
    body: '<p>Yarışma iki gün sürdü.</p>',
    bodyImages: [],
    cover: null,
    gallery: [],
    attachments: [],
    links: [],
    cta: null,
    eventId: null,
    seasonId: null,
    formUrl: null,
    relatedTeamIds: [],
    tags: [],
    surfaces: ['ana-site'],
    publishAt: null,
    expiresAt: null,
    featuredUntil: null,
    seo: null,
    credits: '',
    changeNote: '',
  },
};

type Answer = [number, unknown];
let core: http.Server;
/** The answers to the list's read and the record's. */
let measures: { list: Answer; record: Answer };

test.beforeEach(async () => {
  core = http.createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://stand-in').pathname;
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
      '/v1/news': [
        200,
        {
          items: [
            row('usual', TITLE),
            row('quiet', 'Atölye özeti'),
            row('untold', 'Gezi yazısı'),
            row('draft', 'Yeni ekip üyeleri', false),
          ],
          nextCursor: null,
        },
      ],
      '/v1/news/measures': measures.list,
      [`/v1/news/${NEWS_ID}`]: [200, record],
      [`/v1/news/${NEWS_ID}/versions`]: [200, { items: [], people: {} }],
      [`/v1/news/${NEWS_ID}/events`]: [200, { items: [], people: {} }],
      [`/v1/news/${NEWS_ID}/measures`]: measures.record,
    };
    const [status, body] = known[path] ?? [200, []];
    req.resume();
    req.on('end', () => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    });
  });
  measures = {
    list: [200, { items: [inList(USUAL), inList(QUIET)] }],
    record: [200, USUAL],
  };
  await shared.listen(core, PORT);
});
test.afterEach(() => shared.close(core));

async function open(page: Page, baseURL: string, theme: 'dark' | 'light', size: typeof PHONE) {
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

const tabs = (page: Page) => page.getByRole('navigation', { name: TITLE }).getByRole('link');

for (const theme of ['dark', 'light'] as const) {
  test(`Liste: iki sütun geniş ekranda, telefonda satır aynı (${theme})`, async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, theme, DESKTOP);
    await page.goto('/news');
    const usual = page.getByRole('row').filter({ hasText: TITLE });
    await expect(page.getByRole('columnheader', { name: 'Gönderilen' })).toBeVisible();
    await expect(usual.getByRole('cell').filter({ hasText: /^209$/ })).toBeVisible();
    await expect(usual.getByRole('cell').filter({ hasText: /^1\.340$/ })).toBeVisible();
    await expect(
      page.getByRole('row').filter({ hasText: 'Gezi yazısı' }).getByText('—'),
    ).toHaveCount(2);
    await clean(page);

    // Turned off by keyboard, and still off on the next visit
    await page.getByRole('button', { name: 'Sütunlar' }).press('Enter');
    const clicks = page.getByRole('menuitemcheckbox', { name: 'Tıklama' });
    await clicks.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('columnheader', { name: 'Tıklama' })).toBeHidden();
    await page.reload();
    await expect(page.getByRole('columnheader', { name: 'Gönderilen' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Tıklama' })).toBeHidden();

    await page.setViewportSize(PHONE);
    await expect(page.getByRole('columnheader', { name: 'Gönderilen' })).toBeHidden();
    await expect(page.getByText('209', { exact: true })).toBeHidden();
    await expect(page.getByRole('link', { name: TITLE })).toBeVisible();
    await clean(page);
  });

  test(`Sonuçlar: telefonda, klavyeyle, tablosuyla (${theme})`, async ({ page, baseURL }) => {
    await open(page, baseURL!, theme, PHONE);
    await page.goto(`/news/${NEWS_ID}/history`);
    await tabs(page).filter({ hasText: 'Sonuçlar' }).press('Enter');
    await expect(page).toHaveURL(`/news/${NEWS_ID}/results`);
    await expect(tabs(page).filter({ hasText: 'Sonuçlar' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await expect(page.getByText('Takip edilen 180 kişide %17')).toBeVisible();
    await expect(page.getByText('Açan: 96. Eksik sayılır.')).toBeVisible();
    const chart = page.getByRole('figure').filter({ hasText: 'Günlük tıklama' });
    await expect(chart.getByText('En çok 20 Ara: 1.210')).toBeVisible();
    // A point for each of the four days, the one without a click too
    await expect(chart.locator('circle.recharts-dot')).toHaveCount(4);
    await clean(page);

    // The line again as a table, for who cannot see it
    await chart.getByRole('button', { name: 'Tablo olarak göster' }).press('Enter');
    const day = (name: string) => chart.getByRole('row').filter({ hasText: name });
    await expect(day('22 Ara').getByRole('cell')).toHaveText('0');
    await clean(page);
  });

  test(`Sonuçlar: on kişiden az olan sıfır gibi durmaz (${theme})`, async ({ page, baseURL }) => {
    measures.record = [200, FEW];
    await open(page, baseURL!, theme, PHONE);
    await page.goto(`/news/${NEWS_ID}/results`);
    // The people who clicked in the e-mail alone; the link's counts are of clicks
    await expect(page.getByText('10 kişiden az, gösterilmiyor')).toHaveCount(1);
    await expect(page.getByText('QR: Gösterilmiyor')).toBeVisible();
    await expect(page.getByText('Gösterilmiyor', { exact: true })).toHaveCount(1);
    const chart = page.getByRole('figure').filter({ hasText: 'Günlük tıklama' });
    await expect(chart.getByText(/· 2 gün gösterilmiyor/)).toBeVisible();
    await expect(chart.locator('circle.recharts-dot')).toHaveCount(1);
    await clean(page);
    await chart.getByRole('button', { name: 'Tablo olarak göster' }).press('Enter');
    const day = chart.getByRole('row').filter({ hasText: '21 Ara' });
    await expect(day.getByRole('cell')).toHaveText('—');
  });
}

test('Eski core: liste ve haber sayfası eskisi gibi', async ({ page, baseURL }) => {
  measures = {
    list: [400, { status: 400, title: 'Bad Request', code: 'invalid_id' }],
    record: [404, { status: 404, title: 'Not Found' }],
  };
  await open(page, baseURL!, 'light', DESKTOP);
  const listed = page.waitForResponse((res) => res.url().includes('/v1/news/measures'));
  await page.goto('/news');
  await expect(page.getByRole('link', { name: TITLE })).toBeVisible();
  await listed;
  await expect(page.getByRole('columnheader', { name: 'Son değişiklik' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Gönderilen' })).toHaveCount(0);

  const read = page.waitForResponse((res) => res.url().endsWith(`/${NEWS_ID}/measures`));
  await page.goto(`/news/${NEWS_ID}/history`);
  await read;
  await expect(tabs(page)).toHaveText(['İçerik', 'Geçmiş']);
});
