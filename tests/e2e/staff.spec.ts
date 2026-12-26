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
  standInCore,
  TEAM_ALL,
  VIEWER_ALL,
} from './support/stand-in';

/**
 * A Competition's staff against a stand-in core: an organizer adds one and takes one back on a
 * phone (375) by keyboard, with axe (WCAG 2.2 AA, dark and light); and a member who is only staff
 * finds their Competition from Etkinlikler and runs it, with nothing asked of its Event. Runs like
 * a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/staff.spec.ts --project=chromium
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

const LONG_NAME = 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu';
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
const competition = (can: object) => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'AIRLAB',
  name: 'Hafta 4',
  description: '',
  entrantMode: 'individual',
  teamMin: 0,
  teamMax: 0,
  status: 'running',
  stages: [],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: null,
  unpublishedChanges: false,
  seriesId: null,
  scorePresets: [],
  can,
});
const assigned = (userId: string, name: string, status: string) => ({
  userId,
  name,
  grantedAt: '2026-10-01T10:00:00Z',
  grantedBy: 'u9',
  grantedByName: 'Leyla Lider',
  expiresAt: '2026-11-01T18:00:00Z',
  status,
});
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000041',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};
const MEMBER = {
  id: 'aaaaaaaa-0000-4000-8000-000000000042',
  first: 'Ada',
  last: 'Örnek',
  groups: ['/UYELER/ARGE/ROBOTLAB'],
};

test.describe('Görevliler', () => {
  let core: http.Server;
  let staff: ReturnType<typeof assigned>[] = [];
  let calls: { method: string; path: string }[] = [];

  async function start(
    page: Page,
    baseURL: string,
    who: typeof YK,
    can: object,
    reads: Parameters<typeof standInCore>[0],
    theme: 'dark' | 'light' = 'dark',
  ) {
    await page.setViewportSize({ width: 375, height: 812 });
    staff = [
      assigned('u2', LONG_NAME, 'active'),
      assigned('u3', 'Bora Örnek', 'expired'),
      assigned('u4', 'Ceyda Örnek', 'not_member'),
    ];
    calls = [];
    core = standInCore(
      {
        '/v1/users/me/capabilities': {},
        '/v1/users/me': {},
        '/v1/users/me/shell': { products: [] },
        '/v1/competitions/c1': competition(can),
        '/v1/competitions/c1/staff': () => staff,
        '/v1/competitions/c1/staff-candidates': [
          { userId: 'u2', name: LONG_NAME, email: 'a***@std.yildiz.edu.tr', staff: true },
          { userId: 'u5', name: 'Deniz Örnek', email: 'd***@std.yildiz.edu.tr', staff: false },
        ],
        '/v1/competitions/c1/leaderboard': {
          competitionId: 'c1',
          stageId: 'st1',
          strategy: 'manual',
          rows: [
            {
              rank: 1,
              entrantId: 'n1',
              displayName: 'Emre Örnek',
              score: 40,
              rawScore: 40,
              entryId: 'x1',
            },
          ],
        },
        ...reads,
      },
      calls,
    );
    await listen(core, PORT);
    await prefer(page, theme);
    await signIn(page, baseURL, who);
  }

  test.afterEach(async () => {
    if (core?.listening) await close(core);
  });

  const sound = async (page: Page) => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await settle(page);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
    expect(
      violations.flatMap((violation) =>
        violation.nodes
          .filter((node) => !node.html.includes(SHELL))
          .map((node) => `${violation.id}: ${node.html.slice(0, 200)}`),
      ),
    ).toEqual([]);
  };
  const press = async (page: Page, name: string) => {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    await button.focus();
    await page.keyboard.press('Enter');
  };

  for (const theme of ['dark', 'light'] as const) {
    test(`görevli eklenir ve alınır, 375, ${theme}`, async ({ page, baseURL }) => {
      const can = { publish: true, attachSeries: true, assignStaff: true, archive: true };
      await start(
        page,
        baseURL!,
        YK,
        can,
        {
          '/v1/users/me/capabilities': {
            can: APP_ALL,
            otherTeams: { can: TEAM_ALL },
            noOwnerTeam: { can: TEAM_ALL },
          },
          '/v1/events': [EVENT],
          '/v1/events/e1': EVENT,
          '/v1/events/e1/competitions': (query: URLSearchParams) =>
            query.get('lifecycle') ? [] : [competition(can)],
        },
        theme,
      );
      await page.goto('/events/e1/competition');
      const item = (name: string) => page.getByRole('listitem').filter({ hasText: name });
      await expect(item(LONG_NAME)).toContainText('Leyla Lider atadı');
      await expect(item('Bora Örnek')).toContainText('Süresi doldu');
      await expect(item('Ceyda Örnek')).toContainText('Açık hesabı yok');
      await sound(page);

      const sent: unknown[] = [];
      await page.route(
        (url) => /\/v1\/competitions\/c1\/staff(\/u3)?$/.test(url.pathname),
        async (route) => {
          const method = route.request().method();
          if (method === 'POST') {
            sent.push(route.request().postDataJSON());
            const added = assigned('u5', 'Deniz Örnek', 'active');
            staff = [...staff, added];
            return route.fulfill({ status: 201, json: added });
          }
          if (method === 'DELETE') {
            staff = staff.filter((one) => one.userId !== 'u3');
            return route.fulfill({ status: 204 });
          }
          return route.fallback();
        },
      );
      await press(page, 'Görevli ekle');
      const drawer = page.getByRole('dialog', { name: 'Görevli ekle' });
      await expect(drawer.getByRole('searchbox')).toBeFocused();
      await page.keyboard.type('örnek');
      await expect(drawer.getByText('d***@std.yildiz.edu.tr')).toBeVisible();
      await sound(page);
      // The tag is part of the row; force: the press lands on its place, whatever lies on top there
      await drawer.getByText('Görevli', { exact: true }).click({ force: true });
      await expect(drawer.getByRole('alert')).toHaveText(`${LONG_NAME} zaten görevli.`);
      await drawer.getByRole('button', { name: /Deniz Örnek/ }).focus();
      await page.keyboard.press('Enter');
      await expect(
        page.getByRole('alertdialog', { name: 'Deniz Örnek görevli olsun mu?' }),
      ).toBeVisible();
      await sound(page);
      await press(page, 'Görevli yap');
      await expect(drawer).toBeHidden();
      await expect(item('Deniz Örnek')).toBeVisible();
      expect(sent).toEqual([{ userId: 'u5' }]);

      await press(page, 'Bora Örnek: görevden al');
      await expect(
        page.getByRole('alertdialog', { name: 'Bora Örnek görevden alınsın mı?' }),
      ).toBeVisible();
      await press(page, 'Görevden al');
      await expect(item('Bora Örnek')).toHaveCount(0);
      await expect(item('Deniz Örnek')).toBeVisible();
    });
  }

  test('yalnız görevli olan üye yarışmasını Etkinlikler’den bulur ve yönetir', async ({
    page,
    baseURL,
  }) => {
    await start(
      page,
      baseURL!,
      MEMBER,
      { publish: true, attachSeries: false, assignStaff: false, archive: false },
      {
        '/v1/competitions/mine-staff': [
          {
            competition: { id: 'c1', name: 'Hafta 4', status: 'running' },
            event: {
              id: 'e1',
              name: EVENT.name,
              startDate: EVENT.startDate,
              endDate: EVENT.endDate,
            },
            grantedAt: '2026-10-01T10:00:00Z',
          },
        ],
      },
    );
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/events$/);
    const mine = page.getByRole('region', { name: 'Görevli olduğum yarışmalar' });
    await expect(mine).toContainText('Algoritma Gecesi · 2 Eki 2026');
    await sound(page);
    // Pressed on its state, at the row's end: the row opens there too
    const state = (await mine.getByText('Sürüyor').boundingBox())!;
    await page.mouse.click(state.x + state.width / 2, state.y + state.height / 2);
    await expect(page).toHaveURL(/\/events\/competitions\/c1$/);
    await expect(page.getByLabel('Emre Örnek: puan')).toBeEnabled();
    await expect(page.getByText(LONG_NAME)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Görevli ekle' })).toHaveCount(0);
    await sound(page);
    // Nothing of the Event is asked for: core would refuse it
    expect(calls.filter(({ path }) => path.startsWith('/v1/events/e1'))).toEqual([]);
  });
});
