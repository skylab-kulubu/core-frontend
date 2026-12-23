import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import { notice } from '@/test/team-notices';
import { report } from '@/test/team-report';
import { summaryFor, TEAM } from '@/test/team-tasks';
import {
  APP_KEYS,
  close,
  decisions,
  listen,
  prefer,
  settle,
  signIn,
  standInCore,
  TEAM_KEYS,
} from './support/stand-in';

/**
 * A Team's notices in a real browser, as its Leader against a stand-in core: axe (WCAG 2.2 AA) in
 * both themes, nothing wider than a 375 px phone, the keyboard, a text whose HTML and script
 * addresses do not run, and no trace of them while core has none. Run as a11y.spec.ts is.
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
const PHONE = { width: 375, height: 812 };
const WIDE = { width: 1280, height: 900 };

const OVERVIEW = '/my-teams/airlab';
const API = '/v1/workspaces/airlab';
const EVIL = [
  '<img src="x" onerror="window.calisti = 1"><script>window.calisti = 1</script>',
  '[tıkla](javascript:window.calisti=1) ama [belge](https://ornek.test/a) olur',
].join('\n\n');

const NOTICES = [
  notice({
    pinned: true,
    pinnedUntil: '2099-01-01T00:00:00Z',
    scope: ['cv'],
    can: { edit: true },
  }),
  notice({
    id: 'n2',
    body: `Salon ${'Çokuzunbirsalonadı'.repeat(6)}\n\n- bir\n- iki`,
    author: null,
    can: { edit: true },
  }),
  notice({ id: 'n3', body: EVIL, can: { edit: true } }),
  notice({ id: 'n4', body: 'Dördüncü', can: { edit: true } }),
];

function core(calls: { method: string; path: string }[], on: boolean) {
  return standInCore(
    {
      '/v1/users/me/capabilities': {
        can: decisions(APP_KEYS, []),
        otherTeams: { can: decisions(TEAM_KEYS, []) },
        noOwnerTeam: { can: decisions(TEAM_KEYS, []) },
        managedTeams: [],
        features: { teamNotices: on },
        workspace: { mode: 'on', teams: [{ ...TEAM, role: 'leader' }], clubOverview: false },
      },
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/users/me/work': {
        teams: [{ ...TEAM, role: 'leader' }],
        meetings: [],
        attendanceRates: [],
        tasks: [],
        polls: [],
        notices: on ? NOTICES.map((row) => ({ ...row, team: TEAM })) : [],
      },
      '/v1/groups/airlab': { id: TEAM.id, name: TEAM.code, path: TEAM.path, attributes: {} },
      [API]: summaryFor('leader'),
      [`${API}/report`]: report(),
      [`${API}/notices`]: (query: URLSearchParams) =>
        query.get('archived') === 'true'
          ? [
              notice({
                id: 'eski',
                body: 'Eski not',
                archivedAt: '2026-12-01T09:00:00Z',
                can: { edit: true },
              }),
            ]
          : NOTICES,
    },
    calls,
    { [`POST ${API}/notices`]: notice({ id: 'yeni' }) },
  );
}

async function violations(page: Page, within: string): Promise<string[]> {
  await settle(page);
  const { violations: found } = await new AxeBuilder({ page })
    .include(within)
    .withTags(WCAG_22_AA)
    .analyze();
  return found.flatMap((rule) =>
    rule.nodes.map((node) => `${rule.id}: ${node.target.join(' ')}\n    ${node.html}`),
  );
}

const overflow = (page: Page) =>
  page.evaluate(() =>
    Math.max(
      ...[document.documentElement, ...document.querySelectorAll('main')].map(
        (box) => box.scrollWidth - box.clientWidth,
      ),
    ),
  );

/** The card alone: what else the overview draws is other specs'. */
const notes = (page: Page) => page.getByRole('list', { name: 'Notlar' });
const CARD = 'main div:has(> ul[aria-label="Notlar"])';

test.describe('Ekip notları', () => {
  let server: http.Server;
  let calls: { method: string; path: string }[];

  async function start(page: Page, baseURL: string, on = true) {
    calls = [];
    server = core(calls, on);
    await listen(server, PORT);
    await signIn(page, baseURL, {
      id: 'aaaaaaaa-0000-4000-8000-000000000022',
      first: 'Leyla',
      last: 'Lider',
      groups: ['/UYELER/ARGE/AIRLAB', '/UYELER/ARGE/AIRLAB/LIDERLER'],
    });
  }

  test.afterEach(async () => {
    await close(server);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`genel bakış ve İşlerim: axe ve 375 px (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
      page,
      baseURL,
    }) => {
      await start(page, baseURL!);
      await prefer(page, theme);
      for (const size of [WIDE, PHONE]) {
        await page.setViewportSize(size);
        for (const path of [OVERVIEW, '/my-work']) {
          await page.goto(path);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await expect(notes(page)).toBeVisible();
          await page.waitForLoadState('networkidle');
          expect(await violations(page, CARD), `${path}, ${size.width} px`).toEqual([]);
          expect(await overflow(page), `${path}, ${size.width} px`).toBeLessThanOrEqual(0);
        }
      }
    });

    test(`not formu: axe (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
      page,
      baseURL,
    }) => {
      await start(page, baseURL!);
      await prefer(page, theme);
      await page.setViewportSize(PHONE);
      await page.goto(OVERVIEW);
      await page.getByRole('button', { name: 'Not ekle' }).click();
      await expect(page.getByRole('dialog', { name: 'Not ekle', exact: true })).toBeVisible();
      expect(await violations(page, '[role=dialog]')).toEqual([]);
      // Too long: the text stays and the count says so
      await page.getByRole('textbox', { name: 'Not', exact: true }).fill('a'.repeat(1200));
      await expect(page.getByText('1200/1000')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Ekle', exact: true })).toBeDisabled();
      expect(await violations(page, '[role=dialog]')).toEqual([]);
    });
  }

  test('klavyeyle not eklenir, menüde posta bağlantısı var, arşiv açılır', async ({
    page,
    baseURL,
  }) => {
    await start(page, baseURL!);
    await prefer(page, 'dark');
    await page.setViewportSize(WIDE);
    await page.goto(OVERVIEW);
    await page.getByRole('button', { name: 'Not ekle' }).focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog', { name: 'Not ekle', exact: true });
    await drawer.getByRole('textbox', { name: 'Not' }).focus();
    await page.keyboard.type('Salon değişti');
    await drawer.getByRole('button', { name: 'Ekle', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(drawer).toBeHidden();
    expect(calls).toContainEqual({ method: 'POST', path: `${API}/notices` });

    const menu = notes(page)
      .getByRole('button', { name: /eylemler$/ })
      .first();
    await menu.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'E-postayla da gönder' })).toHaveAttribute(
      'href',
      /\/mail-tasks\/create$/,
    );
    await page.keyboard.press('Escape');
    await expect(menu).toBeFocused();

    await page.getByRole('button', { name: 'Arşiv', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Eski not')).toBeVisible();
  });

  test('notun içindeki HTML ve betik adresi çalışmaz', async ({ page, baseURL }) => {
    await start(page, baseURL!);
    await prefer(page, 'dark');
    for (const path of [OVERVIEW, '/my-work']) {
      await page.goto(path);
      const list = notes(page);
      await expect(list.getByText('onerror="window.calisti = 1"')).toBeVisible();
      await expect(list.getByRole('link', { name: 'belge' })).toHaveAttribute(
        'href',
        'https://ornek.test/a',
      );
      await expect(list.locator('script, img, a[href^="javascript:"]')).toHaveCount(0);
      expect(await page.evaluate(() => 'calisti' in window)).toBe(false);
    }
  });

  test('core notları sunmazken izi yok', async ({ page, baseURL }) => {
    await start(page, baseURL!, false);
    await prefer(page, 'dark');
    for (const path of [OVERVIEW, '/my-work']) {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
      await expect(page.locator('main')).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Notlar' })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Not ekle' })).toHaveCount(0);
    }
    expect(calls.some((call) => call.path.endsWith('/notices'))).toBe(false);
  });
});
