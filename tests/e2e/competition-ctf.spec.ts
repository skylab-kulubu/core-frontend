import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import type { Task } from '../../src/lib/api/competition-flags';
import { CTF, MANUAL, PROBLEMS } from '../../src/test/competition-strategies';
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
 * A Competition of tasks solved by their flag against a stand-in core, on a narrow phone (320) by
 * keyboard with axe (WCAG 2.2 AA, dark and light): a flag is written and never shown again, an
 * opened hint is read alone while another is added, and what somebody tried is opened from the
 * ranking. Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/competition-ctf.spec.ts --project=chromium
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
  name: 'Bayrak Gecesi',
  description: '',
  location: 'YTÜ Davutpaşa',
  ownerTeam: 'SKYSEC',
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
  ownerTeam: 'SKYSEC',
  name: 'Mini CTF',
  description: '',
  entrantMode: 'individual',
  status: 'running',
  stages: [
    {
      id: 'st1',
      position: 1,
      strategy: 'ctf',
      config: { preset: 'ctfd-static' },
      configVersion: 1,
      visibility: 'live',
      updatedAt: '2026-10-01T09:00:00Z',
    },
  ],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: null,
  can: { publish: true, attachSeries: true, assignStaff: true, archive: true },
};
const TASKS = [
  {
    id: 'q1',
    position: 1,
    key: 'web-1',
    name: 'Büyükçekmece köprüsünün çerez kavanozu',
    config: { maxAttempts: 5 },
  },
  {
    id: 'q2',
    position: 2,
    key: 'kripto-1',
    name: '',
    config: {
      value: { type: 'dynamic', initial: 500, minimum: 100, decay: 20, function: 'linear' },
    },
  },
];
const ROWS = [
  {
    rank: 1,
    entrantId: 'n1',
    displayName: 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu',
    score: 50,
    rawScore: 100,
    adjustments: -50,
    entryId: null,
    items: [
      { itemId: 'q1', key: 'web-1', solved: true, attempts: 1, points: 100 },
      { itemId: 'q2', key: 'kripto-1', solved: false, attempts: 0, points: 0 },
    ],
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
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000081',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};
const FLAG = 'SKY{yalniz-formda}';

for (const theme of ['dark', 'light'] as const) {
  test(`bayrak yaz, ipucu ekle, denemelere bak; 320, klavyeyle, ${theme}`, async ({
    page,
    baseURL,
  }) => {
    // axe on every step
    test.slow();
    const state: Task[] = [
      {
        itemId: 'q1',
        ready: true,
        flags: [{ type: 'static', caseInsensitive: false }],
        hints: [{ id: 'h1', cost: 50, text: 'Sayfanın başlıklarına bakın.', openedBy: 1 }],
      },
      { itemId: 'q2', ready: false, flags: [], hints: [] },
    ];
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
      '/v1/competition-strategies': [MANUAL, PROBLEMS, CTF],
      '/v1/competitions/c1/leaderboard': {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'ctf',
        rows: ROWS,
      },
      '/v1/competitions/c1/stages/st1/items': TASKS,
      '/v1/competitions/c1/stages/st1/tasks': () => state,
      '/v1/competitions/c1/stages/st1/attempts': {
        wrong: [{ itemId: 'q1', wrong: 5 }],
        attempts: [{ id: 'a1', itemId: 'q1', submittedAt: '2026-10-02T15:12:05Z', correct: false }],
      },
    });
    await listen(core, PORT);
    try {
      const put: Record<string, unknown>[] = [];
      await page.route(
        (url) => /\/stages\/st1\/items\/q2\/(flags|hints)$/.test(url.pathname),
        async (route) => {
          const body = route.request().postDataJSON();
          put.push(body);
          const task = state[1];
          if (body.flags) {
            task.ready = true;
            task.flags = body.flags.map(({ type }: { type: 'static' }) => ({
              type,
              caseInsensitive: false,
            }));
          } else {
            task.hints = body.hints.map((one: { cost: number; text: string }, at: number) => ({
              ...one,
              id: `n${at}`,
              openedBy: 0,
            }));
          }
          await route.fulfill({ json: task });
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
      const open = async (row: string, item: string) => {
        await page.getByRole('button', { name: `${row}: eylemler`, exact: true }).press('Enter');
        await page.getByRole('menuitem', { name: item, exact: true }).press('Enter');
      };

      await page.setViewportSize({ width: 320, height: 720 });
      await prefer(page, theme);
      await signIn(page, baseURL!, YK);
      await page.goto('/events/e1/competition');
      const list = page.getByRole('list', { name: 'Görevler' });
      await expect(list.getByRole('listitem').nth(1)).toContainText('Bayrak yok');
      // An icon alone at this width, with its name
      await expect(page.getByRole('button', { name: 'Puanlama', exact: true })).toBeVisible();
      await sound();

      await open('kripto-1 görevi', 'Bayrak yaz…');
      const form = page.getByRole('dialog', { name: 'kripto-1 bayrağı' });
      const flag = form.getByLabel('Bayrak', { exact: true });
      await expect(flag).toBeFocused();
      await sound('[role=dialog]');
      await flag.fill(FLAG);
      await flag.press('Enter');
      await expect(form).toBeHidden();
      expect(put).toEqual([{ flags: [{ type: 'static', flag: FLAG }] }]);
      await expect(list.getByRole('listitem').nth(1)).toContainText('Bayrak ayarlandı');
      await expect(page.locator('body')).not.toContainText(FLAG);
      expect(page.url()).not.toContain('SKY');
      expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(FLAG);

      await open('kripto-1 görevi', 'Bayrağı değiştir…');
      await expect(form).toContainText('Kayıtlı bayrak geri okunmaz');
      await expect(flag).toHaveValue('');
      await sound('[role=dialog]');
      await page.keyboard.press('Escape');
      await expect(form).toBeHidden();

      await open('kripto-1 görevi', 'İpuçları…');
      const hints = page.getByRole('dialog', { name: 'kripto-1 ipuçları' });
      await hints.getByRole('button', { name: 'İpucu ekle' }).press('Enter');
      await hints.getByLabel('Metin').fill('Alfabeyi kaydır.');
      await hints.getByLabel('Bedel (puan)').fill('30');
      await sound('[role=dialog]');
      await hints.getByLabel('Bedel (puan)').press('Enter');
      await expect(hints).toBeHidden();
      expect(put.at(-1)).toEqual({ hints: [{ cost: 30, text: 'Alfabeyi kaydır.' }] });

      await open('web-1 görevi', 'İpuçları…');
      const opened = page.getByRole('dialog', { name: 'web-1 ipuçları' });
      await expect(opened).toContainText('1 yarışmacı açtı; değiştirilemez');
      await expect(opened.getByRole('textbox')).toHaveCount(0);
      await sound('[role=dialog]');
      await page.keyboard.press('Escape');
      await expect(opened).toBeHidden();

      await open('Bora Örnek', 'Denemeler…');
      const tries = page.getByRole('dialog', { name: 'Bora Örnek: denemeler' });
      await expect(tries.getByRole('list', { name: 'Yanlış denemeler' })).toContainText('5 / 5');
      await expect(tries.getByText('Hakkı bitti')).toBeVisible();
      await sound('[role=dialog]');
    } finally {
      await close(core);
    }
  });
}
