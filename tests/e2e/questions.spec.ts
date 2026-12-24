import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import type http from 'node:http';
import {
  APP_ALL,
  brokenWords,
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
 * A Competition scored by its questions against a stand-in core: what became of each question is
 * read on a phone (375), a tablet and a wide page without a sideways scroll, and an organizer
 * writes a submission by keyboard, with axe (WCAG 2.2 AA, dark and light). Runs like
 * a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/questions.spec.ts --project=chromium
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
/**
 * The shell around the page is skylcn-ui's to change: its console switcher (a11y.spec.ts KNOWN),
 * and its breadcrumbs, whose first link is squeezed under 24 px on a tablet.
 */
const SHELL = [
  { rule: 'label-content-name-mismatch', html: 'aria-label="Kulüp konsolları"' },
  { rule: 'target-size', html: '<a title="Etkinlikler"' },
];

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
  description: '',
  entrantMode: 'individual',
  teamMin: 0,
  teamMax: 0,
  status: 'closed',
  stages: [
    {
      id: 'st1',
      competitionId: 'c1',
      position: 1,
      name: '',
      strategy: 'problems',
      config: { preset: 'icpc' },
      configVersion: 1,
      startsAt: '2026-10-02T15:00:00Z',
      endsAt: '2026-10-02T18:00:00Z',
    },
  ],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: null,
  unpublishedChanges: false,
  seriesId: null,
  scorePresets: [],
  can: { publish: true, attachSeries: true, assignStaff: true, archive: true },
};
const STRATEGIES = [
  { key: 'manual', title: 'Elle puan', presets: [], configSchema: { type: 'object' } },
  {
    key: 'problems',
    title: 'Sorular',
    presets: [
      {
        key: 'icpc',
        title: 'ICPC',
        config: {
          preset: 'icpc',
          penaltyMinutes: 20,
          compileErrorPenalty: false,
          tieChain: ['penalty_time', 'last_accepted'],
        },
        itemSchema: { type: 'object', properties: {} },
        needsStart: true,
      },
    ],
    configSchema: {
      type: 'object',
      properties: {
        preset: { title: 'Puanlama kuralı', oneOf: [{ const: 'icpc', title: 'ICPC' }] },
        penaltyMinutes: {
          title: 'Reddedilen deneme başına ceza (dakika)',
          description: 'Çözülen soruda, kabulden önceki her ret için ceza süresine eklenir.',
          type: 'integer',
          minimum: 0,
          maximum: 1000,
        },
        compileErrorPenalty: { title: 'Derleme hatası ret sayılsın', type: 'boolean' },
        tieChain: {
          title: 'Eşitlik',
          type: 'array',
          items: {
            oneOf: [
              { const: 'penalty_time', title: 'Ceza süresi daha az olan önde' },
              { const: 'last_accepted', title: 'Son kabulü daha erken olan önde' },
              { const: 'shared', title: 'Eşitler aynı dereceyi paylaşır' },
            ],
          },
        },
      },
    },
    itemSchema: { type: 'object' },
  },
];
const KEYS = [...'ABCDEFGHIJKL'];
const QUESTIONS = KEYS.map((key, at) => ({
  id: `q${key}`,
  stageId: 'st1',
  position: at + 1,
  key,
  name: at === 1 ? 'Büyükçekmece köprüsünden geçemeyen otobüslerin uzun hikâyesi' : `Soru ${key}`,
  config: {},
}));
const row = (rank: number | null, entrantId: string, displayName: string, solved: number) => ({
  rank,
  entrantId,
  displayName,
  members: [],
  score: rank === null ? null : solved,
  rawScore: rank === null ? null : solved,
  entryId: null,
  ...(rank === null
    ? {}
    : {
        penaltyTime: solved * 60,
        items: KEYS.map((key, at) => ({
          itemId: `q${key}`,
          key,
          solved: at < solved,
          attempts: at < solved ? 2 : at < 9 ? 11 : 0,
          points: at < solved ? 1 : 0,
          ...(at < solved ? { minute: 40 + at * 10, penaltyTime: 60 + at * 10 } : {}),
        })),
      }),
});
const ROWS = [
  row(1, 'n1', 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu', 7),
  row(2, 'n2', 'Bora Örnek', 3),
  row(null, 'n3', 'Ceyda Örnek', 0),
];
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000051',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

test.describe('Soru bazlı yarışma', () => {
  let core: http.Server;
  let entries: object[] = [];

  test.afterEach(async () => {
    if (core?.listening) await close(core);
  });

  async function start(
    page: Page,
    baseURL: string,
    theme: 'dark' | 'light',
    reads: Parameters<typeof standInCore>[0] = {},
  ) {
    entries = [];
    core = standInCore(
      {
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
        '/v1/competitions/c1/leaderboard': {
          competitionId: 'c1',
          stageId: 'st1',
          strategy: 'problems',
          rows: ROWS,
        },
        '/v1/competitions/c1/entries': () => entries,
        '/v1/competitions/c1/stages/st1/items': QUESTIONS,
        '/v1/competition-strategies': STRATEGIES,
        ...reads,
      },
      [],
    );
    await listen(core, PORT);
    await prefer(page, theme);
    await signIn(page, baseURL, YK);
  }

  const fits = async (page: Page) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  const sound = async (page: Page) => {
    await fits(page);
    await settle(page);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
    expect(
      violations.flatMap((violation) =>
        violation.nodes
          .filter(
            (node) => !SHELL.some((k) => k.rule === violation.id && node.html.includes(k.html)),
          )
          .map((node) => `${violation.id}: ${node.html.slice(0, 200)}`),
      ),
    ).toEqual([]);
  };

  for (const theme of ['dark', 'light'] as const) {
    test(`sıralama okunur, gönderim klavyeyle yazılır, ${theme}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await start(page, baseURL!, theme);
      await page.goto('/events/e1/competition');
      const solved = page.getByText('A: çözüldü, 2 deneme, 40. dakika, ceza 60 dk');
      await expect(solved.first()).toBeAttached();
      await expect(page.getByText('ceza süresi 420 dk')).toBeVisible();
      await expect(page.getByRole('list', { name: 'Sorular', exact: true })).toBeVisible();
      await sound(page);
      for (const width of [768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect(page.getByText('J: deneme yok').first()).toBeAttached();
        await sound(page);
      }
      await page.setViewportSize({ width: 375, height: 812 });

      const sent: { body: Record<string, unknown>; key?: string }[] = [];
      await page.route(
        (url) => url.pathname.endsWith('/v1/competitions/c1/stages/st1/verdicts'),
        async (route) => {
          const body = route.request().postDataJSON();
          sent.push({ body, key: route.request().headers()['idempotency-key'] });
          const entry = {
            id: 'v1',
            competitionId: 'c1',
            stageId: 'st1',
            source: 'manual',
            points: null,
            recordedAt: '2026-10-02T18:30:00Z',
            ...body,
          };
          entries = [entry];
          return route.fulfill({ status: 201, json: entry });
        },
      );
      const write = page.getByRole('button', { name: 'Gönderim yaz', exact: true });
      await write.focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Gönderimler' });
      await expect(drawer.getByLabel('Katılımcı')).toBeFocused();
      await sound(page);
      await drawer.getByLabel('Katılımcı').selectOption('n2');
      await drawer.getByRole('combobox', { name: 'Soru' }).selectOption('qD');
      await drawer.getByRole('button', { name: 'Ret', exact: true }).focus();
      await page.keyboard.press('Enter');
      const time = drawer.getByLabel('Gönderim zamanı', { exact: true });
      await time.focus();
      await page.keyboard.type('02.10.2026 19:15');
      await page.keyboard.press('Enter');
      await expect(drawer.getByText(/^D · Ret · /)).toBeVisible();
      await expect(drawer.getByRole('combobox', { name: 'Soru' })).toHaveValue('');
      await sound(page);
      expect(sent).toHaveLength(1);
      expect(sent[0].key).toBeTruthy();
      expect(sent[0].body).toMatchObject({ entrantId: 'n2', itemId: 'qD', verdict: 'rejected' });
      expect(Date.parse(String(sent[0].body.occurredAt))).not.toBeNaN();
    });
  }

  test('1280: yalnız kişilerin yarıştığı yarışmada da komutlar bir satıra sığar', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const people = {
      ...COMPETITION,
      status: 'running',
      latestResult: { version: 1, publishedAt: '2026-10-02T19:00:00Z' },
    };
    await start(page, baseURL!, 'light', {
      '/v1/events/e1/competitions': (query: URLSearchParams) =>
        query.get('lifecycle') ? [] : [people],
      '/v1/competitions/c1': people,
    });
    await page.goto('/events/e1/competition');
    const bar = page.getByRole('group', { name: 'Yarışma komutları' });
    for (const name of ['Gönderim yaz', 'Gelenleri ekle…', 'Yeniden ilan et…'])
      await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
    await commandsFit(page);
  });

  test('1280: komutlar bir satıra sığar, geçmiş ve yenileme menüden', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    // The most commands at once: people and teams, submissions, the end and another publishing
    const widest = {
      ...COMPETITION,
      status: 'running',
      entrantMode: 'both',
      teamMin: 2,
      teamMax: 3,
      latestResult: { version: 1, publishedAt: '2026-10-02T19:00:00Z' },
    };
    await start(page, baseURL!, 'light', {
      '/v1/events/e1/competitions': (query: URLSearchParams) =>
        query.get('lifecycle') ? [] : [widest],
      '/v1/competitions/c1': widest,
    });
    await page.goto('/events/e1/competition');
    const bar = page.getByRole('group', { name: 'Yarışma komutları' });
    for (const name of ['Gönderim yaz', 'Katılımcı ekle', 'Takım ekle', 'Yeniden ilan et…'])
      await expect(bar.getByRole('button', { name, exact: true })).toBeVisible();
    await commandsFit(page);

    const more = bar.getByRole('button', { name: 'Diğer eylemler' });
    const pick = async (name: string) => {
      await more.focus();
      await page.keyboard.press('Enter');
      const item = page.getByRole('menuitem', { name, exact: true });
      await expect(async () => {
        await page.keyboard.press('ArrowDown');
        await expect(item).toBeFocused({ timeout: 100 });
      }).toPass();
      await page.keyboard.press('Enter');
      await expect(more).toBeFocused();
    };
    await pick('Geçmiş');
    await expect(page.getByRole('heading', { name: 'Puan geçmişi' })).toBeVisible();
    await pick('Geçmişi gizle');
    await expect(page.getByRole('heading', { name: 'Puan geçmişi' })).toBeHidden();

    // The closed menu says that the page is read again
    let answer = () => {};
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route(
      (url) => url.pathname.endsWith('/v1/competitions/c1'),
      async (route) => {
        await held;
        await route.fallback();
      },
    );
    await pick('Yenile');
    await expect(more).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByText('Yenileniyor…')).toBeAttached();
    await commandsFit(page);
    await sound(page);
    answer();
    await expect(more).not.toHaveAttribute('aria-busy');
    await expect(page.getByText('Yenileniyor…')).toHaveCount(0);
  });

  test('375: puanlamada çakışma ekranda söylenir, kayıtlı değer alanın altında', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    let penaltyMinutes = 20;
    const now = () => ({
      ...COMPETITION,
      stages: [
        {
          ...COMPETITION.stages[0],
          config: { preset: 'icpc', penaltyMinutes },
          configVersion: penaltyMinutes,
        },
      ],
    });
    await start(page, baseURL!, 'light', {
      '/v1/events/e1/competitions': (query: URLSearchParams) =>
        query.get('lifecycle') ? [] : [now()],
      '/v1/competitions/c1': now,
    });
    await page.route(
      (url) => url.pathname.endsWith('/v1/competitions/c1/stages/st1'),
      (route) =>
        route.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          json: { type: 'about:blank', title: 'Conflict', status: 409, code: 'stage_changed' },
        }),
    );
    await page.goto('/events/e1/competition');
    await page.getByRole('button', { name: 'Puanlama', exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Puanlama' });
    await drawer.getByLabel('Reddedilen deneme başına ceza (dakika)').fill('30');
    await drawer.getByLabel('Neden').fill('Kural kitapçığı');
    penaltyMinutes = 10;
    const keep = drawer.getByRole('button', { name: 'Kaydet' });
    await keep.focus();
    await page.keyboard.press('Enter');
    const refusal = drawer.getByRole('alert');
    await expect(refusal).toContainText('bu arada değişti');
    await expect(refusal).toBeInViewport({ ratio: 1 });
    await expect(keep).toBeFocused();
    await expect(drawer.getByText('Şimdi kayıtlı: 10')).toBeVisible();
    await sound(page);
  });

  test('375: yazılamayan gönderim, soru ve ceza ekranda söylenir', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await start(page, baseURL!, 'light', {
      '/v1/competitions/c1/leaderboard': {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'problems',
        rows: ROWS.map((one) => ({ ...one, adjustments: 0 })),
      },
      '/v1/competitions/c1/adjustments': [],
    });
    await page.route(
      (url) => /\/v1\/competitions\/c1\//.test(url.pathname),
      (route) =>
        route.request().method() === 'GET'
          ? route.fallback()
          : route.fulfill({
              status: 409,
              contentType: 'application/problem+json',
              json: { type: 'about:blank', title: 'Conflict', status: 409, code: 'stage_changed' },
            }),
    );
    await page.goto('/events/e1/competition');
    const refused = async (
      name: string,
      save: string,
      fill: (drawer: Locator) => Promise<void>,
    ) => {
      const drawer = page.getByRole('dialog', { name });
      await fill(drawer);
      const keep = drawer.getByRole('button', { name: save, exact: true });
      await keep.focus();
      await page.keyboard.press('Enter');
      await expect(drawer.getByRole('alert')).toBeInViewport({ ratio: 1 });
      await expect(keep).toBeFocused();
      await sound(page);
      await page.goto('/events/e1/competition');
    };
    await page.getByRole('button', { name: 'Gönderim yaz', exact: true }).click();
    await refused('Gönderimler', 'Gönderimi yaz', async (drawer) => {
      await drawer.getByLabel('Katılımcı').selectOption('n2');
      await drawer.getByRole('combobox', { name: 'Soru' }).selectOption('qD');
      await drawer.getByRole('button', { name: 'Ret', exact: true }).click();
      await drawer.getByLabel('Gönderim zamanı', { exact: true }).fill('02.10.2026 19:15');
    });
    await page.getByRole('button', { name: 'Soru ekle', exact: true }).click();
    await refused('Soru ekle', 'Ekle', async (drawer) => {
      await expect(drawer.getByLabel('Kod')).toHaveValue('M');
    });
    await page.getByRole('button', { name: 'Bora Örnek: eylemler' }).click();
    await page.getByRole('menuitem', { name: 'Ceza ya da ek puan…' }).click();
    await refused('Bora Örnek: ceza ya da ek puan', 'Cezayı yaz', async (drawer) => {
      await drawer.getByLabel('Puan', { exact: true }).fill('5');
      await drawer.getByLabel('Neden').fill('Kural ihlali');
    });
  });

  test('375: menüden yenilenir; açılan geçmiş ekrana gelir', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    let solved = 3;
    await start(page, baseURL!, 'dark', {
      '/v1/competitions/c1/leaderboard': () => ({
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'problems',
        rows: [ROWS[0], row(2, 'n2', 'Bora Örnek', solved), ROWS[2]],
      }),
    });
    await page.goto('/events/e1/competition');
    await expect(page.getByText('ceza süresi 180 dk')).toBeVisible();
    const more = page
      .getByRole('group', { name: 'Yarışma komutları' })
      .getByRole('button', { name: 'Diğer eylemler' });
    const pick = async (name: string) => {
      await more.focus();
      await page.keyboard.press('Enter');
      const item = page.getByRole('menuitem', { name, exact: true });
      await expect(async () => {
        await page.keyboard.press('ArrowDown');
        await expect(item).toBeFocused({ timeout: 100 });
      }).toPass();
      await page.keyboard.press('Enter');
      await expect(more).toBeFocused();
    };
    solved = 5;
    await pick('Yenile');
    await expect(page.getByText('ceza süresi 300 dk')).toBeVisible();
    await expect(more).not.toHaveAttribute('aria-busy');

    const heading = page.getByRole('heading', { name: 'Puan geçmişi' });
    await pick('Geçmiş');
    await expect(heading).toBeInViewport({ ratio: 1 });
    // It stays there once the menu is gone, not under the page's own header
    await settle(page);
    await expect(heading).toBeInViewport({ ratio: 1 });
    expect(
      await heading.evaluate((title) => {
        const { x, y } = title.getBoundingClientRect();
        return title.contains(document.elementFromPoint(x + 2, y + 2));
      }),
    ).toBe(true);
    await sound(page);
    await pick('Geçmişi gizle');
    await expect(heading).toBeHidden();
  });

  for (const width of [375, 1280]) {
    test(`${width}: soruların yanında adın kelimeleri bölünmez`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: 900 });
      const names = ['Abdurrahman Karaoğlu', 'Bora Örnek', 'Ceyda Uzunsoyadlı Örnekoğlu'];
      const rows = names.map((name, at) => row(at + 1, `n${at + 1}`, name, 9 - at));
      const version = {
        competitionId: 'c1',
        version: 1,
        publishedAt: '2026-10-02T19:00:00Z',
        publishedByName: 'Yasemin Kurul',
        entrants: rows.length,
      };
      const published = { ...COMPETITION, latestResult: { version: 1, publishedAt: '' } };
      await start(page, baseURL!, 'dark', {
        '/v1/events/e1/competitions': (query: URLSearchParams) =>
          query.get('lifecycle') ? [] : [published],
        '/v1/competitions/c1': published,
        '/v1/competitions/c1/leaderboard': {
          competitionId: 'c1',
          stageId: 'st1',
          strategy: 'problems',
          rows,
        },
        '/v1/competitions/c1/results': [version],
        '/v1/competitions/c1/results/1': {
          ...version,
          rows: rows.map((one) => ({
            ...one,
            nameState: 'shown',
            nameHiddenInSeries: true,
            awards: [{ id: 'a1', title: 'Birincilik' }],
          })),
        },
      });
      const whole = async (table: Locator) => {
        await expect(table).toBeVisible();
        await settle(page);
        for (const name of names) {
          expect(await brokenWords(table.getByText(name, { exact: true }))).toEqual([]);
        }
        expect(await table.evaluate((box) => box.scrollWidth - box.clientWidth)).toBeLessThan(1);
        await fits(page);
      };
      await page.goto('/events/e1/competition');
      const board = page.getByRole('table').filter({ hasText: names[0] });
      await expect(board.getByRole('list', { name: 'Soru sonuçları' }).first()).toBeVisible();
      await whole(board);
      // A published name has its mark, its award and its questions under it
      await page.getByRole('button', { name: 'Sürüm 1: aç' }).click();
      const result = page.getByRole('dialog', { name: 'Sürüm 1' }).getByRole('table');
      const first = result.getByRole('row').filter({ hasText: names[0] });
      await expect(first).toContainText('Seride adı gizli');
      await expect(first).toContainText('Birincilik');
      await expect(first.getByRole('list', { name: 'Soru sonuçları' })).toBeVisible();
      await whole(result);
    });
  }

  for (const theme of ['dark', 'light'] as const) {
    test(`alt görevli kural telefonda okunur, ${theme}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      const ioi = { preset: 'ioi' };
      const competition = {
        ...COMPETITION,
        stages: [{ ...COMPETITION.stages[0], config: ioi }],
      };
      const parts = [10, 12.5, 20, 27.5, 30];
      const { penaltyTime: _none, items: _items, ...first } = ROWS[0] as Record<string, unknown>;
      await start(page, baseURL!, theme, {
        '/v1/competition-strategies': [
          STRATEGIES[0],
          {
            ...STRATEGIES[1],
            presets: [
              {
                key: 'ioi',
                title: 'IOI (alt görevli)',
                config: ioi,
                itemSchema: { type: 'object', properties: { subtasks: { type: 'array' } } },
                needsStart: false,
              },
              {
                key: 'fixed',
                title: 'Sabit puan',
                config: { preset: 'fixed' },
                itemSchema: { type: 'object', properties: { points: { type: 'number' } } },
                needsStart: false,
              },
            ],
            configSchema: {
              type: 'object',
              properties: {
                preset: {
                  title: 'Puanlama kuralı',
                  oneOf: [
                    { const: 'ioi', title: 'IOI (alt görevli)' },
                    { const: 'fixed', title: 'Sabit puan' },
                  ],
                },
              },
            },
          },
        ],
        '/v1/events/e1/competitions': (query: URLSearchParams) =>
          query.get('lifecycle') ? [] : [competition],
        '/v1/competitions/c1': competition,
        '/v1/competitions/c1/stages/st1/items': [
          { ...QUESTIONS[0], config: { subtasks: parts } },
          QUESTIONS[1],
        ],
        '/v1/competitions/c1/leaderboard': {
          competitionId: 'c1',
          stageId: 'st1',
          strategy: 'problems',
          rows: [
            {
              ...first,
              score: 142.5,
              rawScore: 142.5,
              items: [
                {
                  itemId: 'qA',
                  key: 'A',
                  solved: false,
                  attempts: 3,
                  points: 42.5,
                  subtasks: [10, 12.5, 20, 0, 0],
                },
                { itemId: 'qB', key: 'B', solved: true, attempts: 1, points: 100, subtasks: [100] },
              ],
            },
          ],
        },
        '/v1/competitions/c1/entries': [
          {
            id: 'v1',
            competitionId: 'c1',
            stageId: 'st1',
            entrantId: 'n1',
            itemId: 'qA',
            verdict: 'rejected',
            subtasks: [10, 12.5, 20, 0, 0],
            points: null,
            occurredAt: '2026-10-02T16:00:00Z',
            recordedAt: '2026-10-02T16:01:00Z',
          },
        ],
      });
      await page.goto('/events/e1/competition');
      await expect(
        page.getByText('A: 42,5 puan (10 + 12,5 + 20 + 0 + 0), 3 deneme').first(),
      ).toBeAttached();
      await sound(page);
      await page.getByRole('button', { name: 'A sorusu: eylemler' }).click();
      await page.getByRole('menuitem', { name: 'Düzenle' }).click();
      const question = page.getByRole('dialog', { name: 'A sorusu' });
      await expect(question.getByText(/Yeni alt görevi sona ekle/)).toBeVisible();
      await sound(page);
      await question.getByLabel('Alt görevlerin puanları').fill('10 15 12,5 20 27,5 30');
      await question.getByLabel('Neden').fill('Eksik alt görev');
      await question.getByRole('button', { name: 'Kaydet' }).click();
      const ask = page.getByRole('alertdialog', { name: 'Alt görev listesi değişsin mi?' });
      await expect(ask).toBeVisible();
      await sound(page);
      await ask.getByRole('button', { name: 'Vazgeç' }).click();
      await question
        .getByLabel('Alt görevlerin puanları')
        .fill(parts.join(' ').replaceAll('.', ','));
      await question.getByRole('button', { name: 'Kaydet' }).click();
      await expect(question).toBeHidden();

      await page.route(
        (url) => url.pathname.endsWith('/v1/competitions/c1/stages/st1'),
        (route) =>
          route.fulfill({
            status: 400,
            contentType: 'application/problem+json',
            body: JSON.stringify({
              title: 'Bad Request',
              status: 400,
              code: 'competition_invalid',
              reason: 'item_config_invalid',
              fields: ['items.A.config.subtasks'],
            }),
          }),
      );
      await page.getByRole('button', { name: 'Puanlama', exact: true }).click();
      const scoring = page.getByRole('dialog', { name: 'Puanlama' });
      await scoring.getByLabel('Yöntem').selectOption({ label: 'Sorular: Sabit puan' });
      await scoring.getByLabel('Neden').fill('Kural kitapçığı');
      await scoring.getByRole('button', { name: 'Kaydet', exact: true }).click();
      await expect(scoring.getByRole('button', { name: 'Puanları sil ve kaydet' })).toBeVisible();
      await expect(scoring.getByText(/A 10 \+ 12,5 \+ 20 \+ 27,5 \+ 30\./)).toBeVisible();
      await sound(page);
      await scoring.getByLabel('Yöntem').selectOption({ label: 'Sorular: IOI (alt görevli)' });
      await scoring.getByRole('button', { name: 'Kaydet', exact: true }).click();
      await expect(scoring).toBeHidden();

      await page.getByRole('button', { name: 'Gönderim yaz', exact: true }).click();
      const drawer = page.getByRole('dialog', { name: 'Gönderimler' });
      await drawer.getByRole('combobox', { name: 'Soru' }).selectOption('qA');
      await drawer.getByRole('button', { name: 'Kısmi ya da 0' }).click();
      await expect(drawer.getByLabel('5. alt görev / 30')).toBeVisible();
      await sound(page);
    });
  }

  test('puanlama ve soru çekmeceleri telefonda okunur', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await start(page, baseURL!, 'dark');
    await page.goto('/events/e1/competition');
    await page.getByRole('button', { name: 'Puanlama', exact: true }).click();
    const scoring = page.getByRole('dialog', { name: 'Puanlama' });
    await expect(scoring.getByLabel('Reddedilen deneme başına ceza (dakika)')).toHaveValue('20');
    await sound(page);
    await page.keyboard.press('Escape');
    await expect(scoring).toBeHidden();
    await page.getByRole('button', { name: 'Soru ekle', exact: true }).click();
    const question = page.getByRole('dialog', { name: 'Soru ekle' });
    await expect(question.getByLabel('Kod')).toHaveValue('M');
    await sound(page);
  });
});
