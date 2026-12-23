import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import type { Course } from '@/lib/api/workspace-learning';
import {
  course,
  courseModule,
  fileResource,
  noteResource,
  progress,
  resource,
} from '@/test/team-learning';
import { summaryFor, task, TEAM } from '@/test/team-tasks';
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
 * A Team's Öğrenme and Kaynaklar in a real browser, as its Leader against a stand-in core: axe
 * (WCAG 2.2 AA) in both themes, nothing wider than a 375 px phone, the keyboard, and a note whose
 * HTML and script addresses do not run. Run as a11y.spec.ts is.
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

const BASE = '/my-teams/airlab';
const API = '/v1/workspaces/airlab';
const can = { manage: true, complete: true };
const LONG = 'Çokkatmanlıevrişimliağlarlagörüntüsınıflandırmayagirişveuygulamalar';

const [m1, m2, m3] = course().modules;
const shown: Course = course({
  can,
  summary: 'On hafta, haftada bir modül.',
  modules: [m1, { ...m2, summary: '**Evrişim** ve havuzlama.' }, { ...m3, title: LONG }],
});
/** RNN's place taken by CNN, as core answers the move. */
const moved: Course = {
  ...shown,
  modules: [shown.modules[0], shown.modules[2], shown.modules[1]].map((row, index) => ({
    ...row,
    position: index + 1,
  })),
};
const NOTE = [
  '# Kurulum',
  'Önce **venv** aç, sonra `pip install torch`.',
  '- bir\n- iki',
  '<img src="x" onerror="window.__calisti = 1"><script>window.__calisti = 1</script>',
  '[tıkla](javascript:window.__calisti=1) ama [belge](https://ornek.test/a) olur',
].join('\n\n');
const RESOURCES = [
  resource({ moduleId: 'm2', can: { edit: true } }),
  resource({ id: 'kotu', title: 'Adresi bozuk', url: 'javascript:window.__calisti=1', tags: [] }),
  fileResource({ title: LONG, moduleId: 'm2' }),
  noteResource({ tags: ['python', 'kurulum'] }),
];

function core(calls: { method: string; path: string }[]) {
  const matrix = progress();
  return standInCore(
    {
      '/v1/users/me/capabilities': {
        can: decisions(APP_KEYS, []),
        otherTeams: { can: decisions(TEAM_KEYS, []) },
        noOwnerTeam: { can: decisions(TEAM_KEYS, []) },
        managedTeams: [],
        workspace: { mode: 'on', teams: [{ ...TEAM, role: 'leader' }], clubOverview: false },
      },
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      [API]: summaryFor('leader'),
      [`${API}/courses`]: [shown, course({ id: 'c2', title: 'ROS', modules: [], completed: 0 })],
      [`${API}/courses/c1/progress`]: {
        ...matrix,
        // Wide enough to scroll on a phone
        modules: Array.from({ length: 14 }, (_, i) => ({
          ...matrix.modules[i % 2],
          id: `m${i + 1}`,
          position: i + 1,
        })),
      },
      [`${API}/tasks`]: [task({ title: 'CNN ödevi', moduleId: 'm2' })],
      [`${API}/resources`]: RESOURCES,
      [`${API}/resources/r3`]: noteResource({ note: NOTE, can: { edit: true } }),
    },
    calls,
    {
      [`PUT ${API}/modules/m2/progress`]: courseModule({
        id: 'm2',
        mine: { completedAt: '2026-12-07T09:00:00Z', source: 'manual' },
      }),
      [`PATCH ${API}/modules/m2`]: moved,
    },
  );
}

/** Each page by something only it draws once its reads are there. */
const PAGES = [
  { name: 'öğrenme', path: `${BASE}/learning`, ready: 'Derin öğrenme', role: 'link' },
  { name: 'kurs', path: `${BASE}/learning/c1`, ready: '2. CNN', role: 'heading' },
  { name: 'kaynaklar', path: `${BASE}/resources`, ready: 'Kurulum notu', role: 'link' },
  { name: 'not', path: `${BASE}/resources/r3`, ready: 'Kurulum notu', role: 'heading' },
] as const;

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

/** How far the page runs past the screen sideways; a table's own box may scroll. */
const overflow = (page: Page) =>
  page.evaluate(() =>
    Math.max(
      ...[document.documentElement, ...document.querySelectorAll('main')].map(
        (box) => box.scrollWidth - box.clientWidth,
      ),
    ),
  );

test.describe('Öğrenme ve Kaynaklar', () => {
  let server: http.Server;
  let calls: { method: string; path: string }[];

  test.beforeEach(async ({ page, baseURL }) => {
    calls = [];
    server = core(calls);
    await listen(server, PORT);
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000021',
      first: 'Leyla',
      last: 'Lider',
      groups: ['/UYELER/ARGE/AIRLAB', '/UYELER/ARGE/AIRLAB/LIDERLER'],
    });
  });

  test.afterEach(async () => {
    await close(server);
  });

  for (const theme of ['dark', 'light'] as const) {
    for (const { name, path, ready, role } of PAGES) {
      test(`${name}: axe ve 375 px (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
        page,
      }) => {
        await prefer(page, theme);
        for (const size of [WIDE, PHONE]) {
          await page.setViewportSize(size);
          await page.goto(path);
          await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
          await page.waitForLoadState('networkidle');
          await expect(page.getByRole(role, { name: ready }).first()).toBeVisible();
          expect(await violations(page, 'main'), `${path}, ${size.width} px`).toEqual([]);
          expect(await overflow(page), `${path}, ${size.width} px`).toBeLessThanOrEqual(0);
        }
      });
    }

    test(`formlar: axe (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({ page }) => {
      await prefer(page, theme);
      await page.setViewportSize(PHONE);
      await page.goto(`${BASE}/resources`);
      await page.getByRole('button', { name: 'Kaynak ekle' }).click();
      const drawer = page.getByRole('dialog', { name: 'Kaynak ekle' });
      for (const kind of ['link', 'file', 'note']) {
        await drawer.getByLabel('Tür').selectOption(kind);
        expect(await violations(page, '[role=dialog]'), kind).toEqual([]);
      }
      await page.goto(`${BASE}/learning/c1`);
      await page.getByRole('button', { name: 'Modül ekle' }).click();
      await expect(page.getByRole('dialog', { name: 'Modül ekle' })).toBeVisible();
      expect(await violations(page, '[role=dialog]')).toEqual([]);
    });

    test(`sıralama: axe (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({ page }) => {
      await prefer(page, theme);
      await page.setViewportSize(PHONE);
      await page.goto(`${BASE}/learning/c1`);
      await page.getByRole('button', { name: 'Sırala' }).click();
      await expect(page.getByRole('list', { name: 'Modül sırası' })).toBeVisible();
      expect(await violations(page, 'main')).toEqual([]);
      expect(await overflow(page)).toBeLessThanOrEqual(0);
    });
  }

  test('menüde ikisi de var, klavyeyle modül tamamlanır', async ({ page }) => {
    await prefer(page, 'dark');
    await page.setViewportSize(WIDE);
    await page.goto(`${BASE}/learning`);
    const menu = page.getByRole('navigation', { name: 'Ekip' });
    await expect(menu.getByRole('link', { name: 'Kaynaklar' })).toBeVisible();
    const link = page.getByRole('link', { name: 'Derin öğrenme' });
    await link.focus();
    await page.keyboard.press('Enter');
    const mark = page.getByRole('button', { name: 'CNN: tamamladım' });
    await mark.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'CNN: geri al' })).toBeFocused();
    expect(calls).toContainEqual({ method: 'PUT', path: `${API}/modules/m2/progress` });
  });

  test('modüller ok tuşuyla ve telefonda düğmeyle sıralanır', async ({ page }) => {
    await prefer(page, 'dark');
    await page.setViewportSize(WIDE);
    await page.goto(`${BASE}/learning/c1`);
    const rows = page.getByRole('list', { name: 'Modül sırası' }).getByRole('listitem');

    await page.getByRole('button', { name: 'Sırala' }).click();
    await expect(page.getByRole('button', { name: 'CNN: aşağı taşı' })).toBeHidden();
    const handle = rows.nth(1).getByRole('button').first();
    await handle.focus();
    await page.keyboard.press('ArrowDown');
    await expect(rows.nth(2)).toContainText('CNN');
    // Its handle keeps the focus where it went
    await expect(rows.nth(2).getByRole('button').first()).toBeFocused();
    await expect.poll(() => calls).toContainEqual({ method: 'PATCH', path: `${API}/modules/m2` });

    await page.setViewportSize(PHONE);
    await page.reload();
    await page.getByRole('button', { name: 'Sırala' }).click();
    await page.getByRole('button', { name: 'CNN: aşağı taşı' }).click();
    await expect(rows.nth(2)).toContainText('CNN');
    await expect(page.getByRole('button', { name: 'CNN: yukarı taşı' })).toBeFocused();
  });

  test('notun içindeki HTML ve betik adresi çalışmaz', async ({ page }) => {
    await prefer(page, 'dark');
    await page.goto(`${BASE}/resources/r3`);
    const main = page.locator('main');
    await expect(main.getByText('onerror="window.__calisti = 1"')).toBeVisible();
    await expect(main.getByRole('link', { name: 'belge' })).toHaveAttribute(
      'href',
      'https://ornek.test/a',
    );
    await expect(main.locator('script, img[src="x"], a[href^="javascript:"]')).toHaveCount(0);
    await page.goto(`${BASE}/resources`);
    await expect(main.getByText('Adresi bozuk')).toBeVisible();
    await expect(main.locator('a[href^="javascript:"]')).toHaveCount(0);
    expect(await page.evaluate(() => '__calisti' in window)).toBe(false);
  });
});
