import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import { seriesPage } from '../../src/test/series';
import {
  APP_ALL,
  APP_KEYS,
  brokenWords,
  close,
  decisions,
  listen,
  prefer,
  settle,
  signIn,
  standInCore,
  TEAM_ALL,
  TEAM_KEYS,
  VIEWER_ALL,
  VIEWER_KEYS,
} from './support/stand-in';

/**
 * Seriler against a stand-in core: the list, a Series' table, its periods and settings, and an
 * Event's Competition put into one; on a phone (375), by keyboard and with axe (WCAG 2.2 AA, dark
 * and light). Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/series.spec.ts --project=chromium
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
/** skylcn-ui's console switcher, as a11y.spec.ts KNOWN explains it. */
const SHELL = 'aria-label="Kulüp konsolları"';

const LONG = 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu';
const bahar = {
  slug: '2026-bahar',
  name: '2026 Bahar',
  startsOn: '2026-02-15',
  endsOn: '2026-06-30',
};
const guz = { slug: '2026-guz', name: '2026 Güz', startsOn: '2026-09-15', endsOn: '2027-01-31' };
const series = (values: { public?: boolean; [field: string]: unknown } = {}) => ({
  id: 's1',
  slug: 'algoritma-geceleri',
  name: 'Algoritma Geceleri Ligi',
  ownerTeam: 'AIRLAB',
  aggregation: 'sum',
  bestN: null,
  rankPoints: [],
  tieRule: 'shared',
  scorePresets: [30, 50, 60],
  public: true,
  publicPage: seriesPage({ public: true, ...values }),
  periods: [bahar, guz],
  can: { manage: true, attach: true },
  createdAt: '2026-09-01T09:00:00Z',
  updatedAt: '2026-12-01T10:00:00.123456Z',
  ...values,
});
const TABLE = {
  seriesId: 's1',
  period: guz,
  seasonId: null,
  rows: [
    { rank: 1, displayName: LONG, nameState: 'shown', total: 1140.5, rounds: 12 },
    { rank: 2, displayName: 'Bora Örnek', nameState: 'shown', total: 90, rounds: 3 },
    { rank: 3, displayName: 'Adı gizli yarışmacı', nameState: 'hidden', total: 30, rounds: 1 },
  ],
  competitions: [
    {
      competitionId: 'c1',
      eventId: 'e1',
      name: 'Hafta 1',
      startsAt: '2026-10-02T15:00:00Z',
      version: 2,
      publishedAt: '2026-10-03T10:00:00Z',
      publicResults: false,
    },
  ],
  outsidePeriods: 1,
};
const EVENT = {
  id: 'e1',
  name: 'Algoritma Gecesi 1',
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
  name: 'Hafta 1',
  description: '',
  entrantMode: 'individual',
  status: 'closed',
  stages: [],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: { version: 2, publishedAt: '2026-10-03T10:00:00Z' },
  unpublishedChanges: false,
  can: { publish: true, attachSeries: true },
  seriesId: null,
  scorePresets: [],
};

const YK = {
  who: {
    id: 'aaaaaaaa-0000-4000-8000-000000000021',
    first: 'Yasemin',
    last: 'Kurul',
    groups: ['/UYELER/YK'],
  },
  capabilities: { can: APP_ALL, otherTeams: { can: TEAM_ALL }, noOwnerTeam: { can: TEAM_ALL } },
};

test.describe('Seriler', () => {
  let core: http.Server;

  async function open(
    page: Page,
    baseURL: string,
    path: string,
    {
      as = YK,
      reads = {},
      theme = 'dark',
    }: {
      as?: { who: Parameters<typeof signIn>[2]; capabilities: unknown };
      reads?: Record<string, unknown>;
      theme?: 'dark' | 'light';
    } = {},
  ) {
    core = standInCore({
      '/v1/users/me/capabilities': as.capabilities,
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/owner-teams': [
        { team: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB', displayName: { tr: 'Air Lab' } },
      ],
      '/v1/series': [series()],
      '/v1/series/s1': series(),
      '/v1/series/s1/leaderboard': TABLE,
      '/v1/seasons': [
        {
          id: 'z1',
          name: '2026-2027',
          active: true,
          createdAt: '2026-09-01T00:00:00Z',
          updatedAt: '2026-09-01T00:00:00Z',
        },
      ],
      '/v1/events': [EVENT],
      '/v1/events/e1': EVENT,
      '/v1/events/e1/competitions': (query: URLSearchParams) =>
        query.get('lifecycle') ? [] : [COMPETITION],
      '/v1/competitions/c1': COMPETITION,
      '/v1/competitions/c1/leaderboard': {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'manual',
        rows: [],
      },
      ...reads,
    });
    await listen(core, PORT);
    await prefer(page, theme);
    await signIn(page, baseURL, as.who);
    await page.goto(path);
  }

  test.afterEach(async () => {
    if (core?.listening) await close(core);
  });

  const problems = async (page: Page) => {
    await settle(page);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
    return violations.flatMap((violation) =>
      violation.nodes
        .filter((node) => !node.html.includes(SHELL))
        .map((node) => `${violation.id}: ${node.html.slice(0, 200)}`),
    );
  };
  /** The Competition's own "Diğer"; the Event's is above it, by the same name. */
  const competitionMenu = (page: Page) =>
    page
      .getByRole('group', { name: 'Yarışma komutları' })
      .getByRole('button', { name: 'Diğer eylemler' });
  const fits = async (page: Page) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);

  for (const theme of ['dark', 'light'] as const) {
    test.describe(theme === 'dark' ? 'koyu tema, 375' : 'açık tema, 375', () => {
      test.use({ viewport: { width: 375, height: 812 } });

      test('liste ve tablo: adlar bütün okunur', async ({ page, baseURL }) => {
        await open(page, baseURL!, '/series', { theme });
        await expect(page.getByRole('heading', { level: 1, name: 'Seriler' })).toBeVisible();
        const link = page.getByRole('link', { name: 'Algoritma Geceleri Ligi' });
        await expect(link).toBeVisible();
        await fits(page);
        expect(await problems(page)).toEqual([]);

        await link.focus();
        await page.keyboard.press('Enter');
        await expect(
          page.getByRole('heading', { level: 1, name: /Algoritma Geceleri Ligi/ }),
        ).toBeVisible();
        const table = page.getByRole('table', { name: 'Sıralama' });
        const name = table.getByText(LONG, { exact: true });
        await expect(name).toBeVisible();
        // Nothing of the name cut, its total beside it on the screen
        expect(
          await name.evaluate(
            (box) =>
              box.scrollWidth <= box.clientWidth &&
              getComputedStyle(box).textOverflow !== 'ellipsis',
          ),
        ).toBe(true);
        for (const part of [name, table.getByText('1.140,5')]) {
          const box = (await part.boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(375);
        }
        await expect(page.getByLabel('Dönem ya da sezon')).toHaveValue('d:2026-guz');
        const site = page.getByRole('region', { name: 'Sitedeki sayfa' });
        await expect(site.getByText(/\/seri\/algoritma-geceleri$/)).toBeVisible();
        await expect(site.getByRole('link', { name: 'Herkese açık sayfa' })).toHaveAttribute(
          'href',
          /\/seri\/algoritma-geceleri$/,
        );
        await fits(page);
        expect(await problems(page)).toEqual([]);
      });

      test('dönemler klavyeyle: başkasının değişikliği alınır, reddedilen dönem satırında', async ({
        page,
        baseURL,
      }) => {
        // Another manager adds Yaz while this one writes a new period
        const yaz = { slug: 'yaz', name: 'Yaz', startsOn: '2026-07-01', endsOn: '2026-08-31' };
        let current = series();
        await open(page, baseURL!, '/series/s1?bolum=donemler', {
          theme,
          reads: { '/v1/series/s1': () => current },
        });
        const refuse = (status: number, body: object) => ({
          status,
          contentType: 'application/problem+json',
          body: JSON.stringify({ status, title: 'Refused', ...body }),
        });
        const sent: { basedOn: string; periods: { name: string }[] }[] = [];
        await page.route(
          (url) => url.pathname.endsWith('/v1/series/s1/periods'),
          async (route) => {
            const body = route.request().postDataJSON();
            sent.push(body);
            if (sent.length === 1) {
              current = series({
                periods: [bahar, yaz, guz],
                updatedAt: '2026-12-01T10:05:00.000001Z',
              });
              return route.fulfill(refuse(409, { code: 'series_changed' }));
            }
            if (sent.length === 2) {
              return route.fulfill(
                refuse(400, { code: 'competition_invalid', reason: 'period_overlap', index: 3 }),
              );
            }
            current = series({
              ...current,
              periods: body.periods,
              updatedAt: '2026-12-01T10:06:00Z',
            });
            return route.fulfill({ json: current });
          },
        );

        const add = page.getByRole('button', { name: 'Dönem ekle' });
        await add.focus();
        await page.keyboard.press('Enter');
        const added = page.getByRole('group', { name: '3. dönem' });
        await expect(added.getByLabel('Ad', { exact: true })).toBeFocused();
        await page.keyboard.type('2027 Bahar');
        const mine = page.getByRole('group', { name: '2027 Bahar' });
        await mine.getByLabel('İlk gün', { exact: true }).focus();
        await page.keyboard.type('31.01.2027');
        await mine.getByLabel('Son gün', { exact: true }).focus();
        await page.keyboard.type('30.06.2027');
        await page.keyboard.press('Enter');

        await expect(page.getByText(/Dönemler bu arada değişti ve listeye alındı/)).toBeVisible();
        await expect(page.getByRole('group', { name: 'Yaz' })).toBeVisible();
        await expect(mine.getByLabel('Son gün', { exact: true })).toHaveValue('30.06.2027');
        await fits(page);
        expect(await problems(page)).toEqual([]);

        const save = page.getByRole('button', { name: 'Kaydet', exact: true });
        await save.focus();
        await page.keyboard.press('Enter');
        await expect(mine.getByRole('alert')).toHaveText('Günleri "2026 Güz" dönemiyle çakışıyor.');
        const first = mine.getByLabel('İlk gün', { exact: true });
        await expect(first).toBeFocused();
        await fits(page);
        expect(await problems(page)).toEqual([]);

        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('15.02.2027');
        await page.keyboard.press('Enter');
        await expect(page.getByText('Dönemler kaydedildi').first()).toBeVisible();
        expect(sent.map((body) => [body.basedOn, body.periods.map((one) => one.name)])).toEqual([
          ['2026-12-01T10:00:00.123456Z', ['2026 Bahar', '2026 Güz', '2027 Bahar']],
          ['2026-12-01T10:05:00.000001Z', ['2026 Bahar', 'Yaz', '2026 Güz', '2027 Bahar']],
          ['2026-12-01T10:05:00.000001Z', ['2026 Bahar', 'Yaz', '2026 Güz', '2027 Bahar']],
        ]);
      });

      test('ad seride gizlenir ve yeniden gösterilir, klavyeyle', async ({ page, baseURL }) => {
        let hidden = false;
        await open(page, baseURL!, '/series/s1', {
          theme,
          reads: {
            '/v1/series/s1': series({ can: { manage: true, attach: true, hideNames: true } }),
            '/v1/series/s1/leaderboard': () => ({
              ...TABLE,
              rows: TABLE.rows.map((row, i) => ({
                ...row,
                entrantId: `n${i + 1}`,
                nameHiddenInSeries: i === 0 && hidden,
              })),
            }),
          },
        });
        const sent: string[] = [];
        await page.route(
          (url) => url.pathname.includes('/v1/series/s1/names/'),
          async (route) => {
            const path = new URL(route.request().url()).pathname;
            sent.push(path.slice(path.indexOf('/v1/')));
            hidden = path.endsWith('/hide');
            return route.fulfill({ status: 204 });
          },
        );
        const menu = page.getByRole('button', { name: `${LONG}: eylemler` });
        const pick = async (item: string, action: string) => {
          await menu.focus();
          await page.keyboard.press('Enter');
          const entry = page.getByRole('menuitem', { name: item });
          await expect(entry).toBeVisible();
          await entry.focus();
          await page.keyboard.press('Enter');
          const ask = page.getByRole('alertdialog');
          await expect(ask).toBeVisible();
          await fits(page);
          expect(await problems(page)).toEqual([]);
          await ask.getByRole('button', { name: action }).focus();
          await page.keyboard.press('Enter');
          await expect(ask).toBeHidden();
          await expect(menu).toBeFocused();
        };
        await expect(menu).toBeVisible();
        const box = (await menu.boundingBox())!;
        expect(box.x + box.width).toBeLessThanOrEqual(375);
        await pick('Adını gizle…', 'Adı gizle');
        const table = page.getByRole('table', { name: 'Sıralama' });
        await expect(table.getByText('Seride adı gizli')).toBeVisible();
        await expect(table.getByText(LONG, { exact: true })).toBeVisible();
        await fits(page);
        expect(await problems(page)).toEqual([]);
        await pick('Adını yeniden göster…', 'Adı göster');
        await expect(table.getByText('Seride adı gizli')).toHaveCount(0);
        expect(sent).toEqual(['/v1/series/s1/names/n1/hide', '/v1/series/s1/names/n1/show']);
      });

      test('ayarlar', async ({ page, baseURL }) => {
        await open(page, baseURL!, '/series/s1?bolum=ayarlar', {
          theme,
          reads: { '/v1/series/s1': series({ aggregation: 'best_n', bestN: 5 }) },
        });
        await expect(page.getByLabel('Kaç sonuç sayılır')).toHaveValue('5');
        await fits(page);
        expect(await problems(page)).toEqual([]);
      });

      test('yarışma klavyeyle seriye bağlanır, etkisi önceden yazar', async ({ page, baseURL }) => {
        await open(page, baseURL!, '/events/e1/competition', { theme });
        const sent: unknown[] = [];
        await page.route(
          (url) => url.pathname.endsWith('/v1/competitions/c1/series'),
          async (route) => {
            sent.push(route.request().postDataJSON());
            return route.fulfill({ json: { ...COMPETITION, seriesId: 's1' } });
          },
        );
        const more = competitionMenu(page);
        await expect(more).toBeVisible();
        await more.focus();
        await page.keyboard.press('Enter');
        const item = page.getByRole('menuitem', { name: 'Seriye bağla…' });
        await expect(item).toBeVisible();
        await item.focus();
        await page.keyboard.press('Enter');
        const drawer = page.getByRole('dialog', { name: 'Seriye bağla' });
        await expect(drawer).toContainText(
          'İlan edilen son sonuç (sürüm 2) "Algoritma Geceleri Ligi" tablosuna hemen girer.',
        );
        await fits(page);
        expect(await problems(page)).toEqual([]);
        const save = drawer.getByRole('button', { name: 'Bağla', exact: true });
        await save.focus();
        await page.keyboard.press('Enter');
        await expect(drawer).toBeHidden();
        await expect(page.getByRole('link', { name: 'Algoritma Geceleri Ligi' })).toHaveAttribute(
          'href',
          '/series/s1',
        );
        expect(sent).toEqual([{ seriesId: 's1' }]);
        await fits(page);
        expect(await problems(page)).toEqual([]);
      });
    });
  }

  test('tüm üyelere açık ekibin üyesi bağlar, seri ayarını görmez', async ({ page, baseURL }) => {
    await open(page, baseURL!, '/series/s1?bolum=ayarlar', {
      as: {
        who: {
          id: 'aaaaaaaa-0000-4000-8000-000000000022',
          first: 'Umut',
          last: 'Üye',
          groups: ['/UYELER/ARGE/AIRLAB'],
        },
        capabilities: {
          can: decisions(APP_KEYS, []),
          teams: [
            {
              team: 'AIRLAB',
              levels: ['MEMBER'],
              can: decisions(TEAM_KEYS, ['competition.manage']),
            },
          ],
          otherTeams: { can: decisions(TEAM_KEYS, []) },
          noOwnerTeam: { can: decisions(TEAM_KEYS, []) },
        },
      },
      reads: {
        '/v1/series': [series({ can: { manage: false, attach: true } })],
        '/v1/series/s1': series({ can: { manage: false, attach: true } }),
        '/v1/events/e1': {
          ...EVENT,
          viewer: { via: 'member', can: decisions(VIEWER_KEYS, ['competition.manage']) },
        },
      },
    });
    await expect(page.getByRole('table', { name: 'Sıralama' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ayarlar' })).toHaveCount(0);
    await expect(page.getByLabel('Toplam nasıl bulunur')).toHaveCount(0);

    await page.goto('/series');
    await expect(page.getByRole('link', { name: 'Algoritma Geceleri Ligi' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Seri ekle' })).toHaveCount(0);

    await page.goto('/events/e1/competition');
    await competitionMenu(page).click();
    await expect(page.getByRole('menuitem', { name: 'Seriye bağlı yarışma aç…' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Arşivle…' })).toHaveCount(0);
    await page.getByRole('menuitem', { name: 'Seriye bağla…' }).click();
    await expect(page.getByRole('dialog', { name: 'Seriye bağla' })).toContainText(
      '"Algoritma Geceleri Ligi" tablosuna hemen girer.',
    );
  });

  // The row's menu takes its room from the name
  for (const menu of [false, true]) {
    test(`1280${menu ? ', satır menüsüyle' : ''}: adın kelimeleri bölünmez, sayılar içeriği kadar`, async ({
      page,
      baseURL,
    }) => {
      await page.setViewportSize({ width: 1280, height: 820 });
      const names = ['Abdurrahman Karaoğlu', 'Bora Örnek', 'Ceyda Uzunsoyadlı Örnekoğlu'];
      await open(page, baseURL!, '/series/s1', {
        reads: {
          '/v1/series/s1': series({ can: { manage: true, attach: true, hideNames: menu } }),
          '/v1/series/s1/leaderboard': {
            ...TABLE,
            rows: names.map((displayName, i) => ({
              rank: i + 1,
              entrantId: `n${i}`,
              displayName,
              nameState: 'shown',
              total: 1290.5 - i * 40,
              rounds: 12 - i,
            })),
          },
        },
      });
      const table = page.getByRole('table', { name: 'Sıralama' });
      await expect(table.getByText('1.290,5')).toBeVisible();
      await expect(table.getByRole('button', { name: /: eylemler$/ })).toHaveCount(
        menu ? names.length : 0,
      );
      await settle(page);
      for (const name of names) {
        expect(await brokenWords(table.getByText(name, { exact: true }))).toEqual([]);
      }
      // No figure or header is wider than its column
      const cut = await table.locator('[role="cell"], [role="columnheader"]').evaluateAll((cells) =>
        cells
          .filter((cell) => {
            // A figure set at the end runs out over the start, which scrollWidth does not count
            const range = document.createRange();
            range.selectNodeContents(cell);
            return range.getBoundingClientRect().width > cell.getBoundingClientRect().width + 1;
          })
          .map((cell) => cell.textContent),
      );
      expect(cut).toEqual([]);
      await fits(page);
    });
  }

  for (const [name, one, text] of [
    ['herkese kapalı seri', { public: false }, 'Sitede görünmüyor: "Herkese açık" kapalı.'],
    [
      'yarışma sayfaları kapalıyken açık seri',
      { publicPage: seriesPage({ public: true }, false) },
      'Sitede henüz görünmüyor: yarışma sayfaları kapalı.',
    ],
  ] as const)
    test(`375: ${name} sitede neden görünmediğini söyler`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await open(page, baseURL!, '/series/s1', { reads: { '/v1/series/s1': series(one) } });
      const site = page.getByRole('region', { name: 'Sitedeki sayfa' });
      await expect(site).toHaveText(text);
      await expect(site.getByRole('link')).toHaveCount(0);
      await expect(site.getByRole('button')).toHaveCount(0);
      await fits(page);
      expect(await problems(page)).toEqual([]);
    });

  test('özet satırı kırılınca "·" satır başında görünmez', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 320, height: 820 });
    await open(page, baseURL!, '/series/s1');
    const strip = page.getByRole('group', { name: 'Özet' });
    await expect(strip).toContainText('Yarışma');
    await settle(page);
    const lines = await strip.evaluate((box) => {
      const left = box.getBoundingClientRect().left;
      const seen = new Map<number, boolean>();
      for (const item of box.children) {
        const top = Math.round(item.getBoundingClientRect().top);
        // Of the first figure of each line: whether its dot is inside the strip
        if (seen.has(top)) continue;
        const dot = item.querySelector('[aria-hidden]');
        seen.set(top, Boolean(dot && dot.getBoundingClientRect().right > left));
      }
      return [...seen.values()];
    });
    expect(lines.length).toBeGreaterThan(1);
    expect(lines).not.toContain(true);
    expect(await strip.evaluate((box) => getComputedStyle(box).overflowX)).toBe('clip');
    await fits(page);
  });

  test('serisi olmayan core: menüde, sayfada ve yarışmada iz yok', async ({ page, baseURL }) => {
    const { 'series.manage': _none, ...before } = TEAM_ALL;
    const calls: string[] = [];
    page.on('request', (request) => calls.push(new URL(request.url()).pathname));
    await open(page, baseURL!, '/series', {
      as: {
        who: YK.who,
        capabilities: { can: APP_ALL, otherTeams: { can: before }, noOwnerTeam: { can: before } },
      },
    });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Seriler' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Seriler' })).toHaveCount(0);

    await page.goto('/events/e1/competition');
    await competitionMenu(page).click();
    await expect(page.getByRole('menuitem', { name: 'Arşivle…' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /[Ss]eri/ })).toHaveCount(0);
    expect(calls.filter((path) => path.includes('/v1/series'))).toEqual([]);
  });
});
