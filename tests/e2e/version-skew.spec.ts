import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import { APP_ALL, close, listen, prefer, signIn, standInCore, TEAM_ALL } from './support/stand-in';

/**
 * A tab opened before a release (src/lib/version-skew.ts): the files of the pages it has not
 * opened yet are gone from the server. The panel loads the page once and goes on; when a file is
 * missing again right after, the error scene stays and nothing loops. It stays too while the server
 * does not answer, and the door is never loaded again by itself.
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/version-skew.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  // The door's camera shows a test picture
  permissions: ['camera'],
  launchOptions: {
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
  },
  video: 'off',
});

/** The build's scripts a page's document names. */
async function scriptsOf(page: Page, path: string): Promise<Set<string>> {
  const html = await (await page.request.get(path)).text();
  return new Set(html.match(/\/_next\/static\/chunks\/[^"'\\?\s]+\.js/g) ?? []);
}

const without = (all: Set<string>, ...known: Set<string>[]) =>
  new Set([...all].filter((script) => !known.some((set) => set.has(script))));

test.describe('Sürüm kayması', () => {
  let core: http.Server;

  test.beforeEach(async () => {
    core = standInCore({
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
      },
      '/v1/door/events': [
        { id: 'e1', name: 'LLM Atölyesi', ownerTeam: 'AIRLAB', effectiveEntryMode: 'venue' },
      ],
    });
    await listen(core, PORT);
  });
  test.afterEach(async () => {
    if (core?.listening) await close(core);
  });

  test('eksik parça sayfayı bir kez yeniler, hemen ardından yine eksikse hata ekranı kalır', async ({
    page,
    baseURL,
  }) => {
    await prefer(page, 'dark');
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000031',
      first: 'Yasemin',
      last: 'Kurul',
      groups: ['/UYELER/YK'],
    });
    const events = await scriptsOf(page, '/events');
    const groups = await scriptsOf(page, '/groups');
    const users = await scriptsOf(page, '/users');
    const onlyGroups = without(groups, events);
    const onlyUsers = without(users, events, groups);
    expect(onlyGroups.size).toBeGreaterThan(0);
    expect(onlyUsers.size).toBeGreaterThan(0);

    let gone = onlyGroups;
    let documents = 0;
    await page.route('**/*', async (route) => {
      const request = route.request();
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        documents += 1;
        // The reload brings the new version; the next release takes the users page's files
        if (documents === 2) gone = onlyUsers;
      }
      const missing = gone.has(new URL(request.url()).pathname);
      await (missing ? route.fulfill({ status: 404, body: '' }) : route.continue());
    });

    const menu = page.getByRole('complementary', { name: 'Gezinme' });
    await page.goto('/events');
    await menu.getByRole('link', { name: 'Gruplar' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Gruplar' })).toBeVisible();
    await expect(page).toHaveURL(/\/groups$/);
    expect(documents).toBe(2);

    await menu.getByRole('link', { name: 'Kullanıcılar' }).click();
    await expect(page.getByText('Özete dön', { exact: true })).toBeVisible();
    expect(documents).toBe(2);
  });

  /** Documents loaded from now on, and the pages' own files gone from the server. */
  async function release(page: Page) {
    const seen = { documents: 0 };
    page.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === page.mainFrame())
        seen.documents += 1;
    });
    await page.route('**/_next/static/chunks/**', (route) =>
      route.fulfill({ status: 404, body: '' }),
    );
    return seen;
  }

  test('sunucu yanıt vermezken sayfa yenilenmez, hata ekranı kalır', async ({ page, baseURL }) => {
    await prefer(page, 'dark');
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000031',
      first: 'Yasemin',
      last: 'Kurul',
      groups: ['/UYELER/YK'],
    });
    await page.goto('/events');
    const menu = page.getByRole('complementary', { name: 'Gezinme' });
    await expect(menu.getByRole('link', { name: 'Gruplar' })).toBeVisible();
    await page.route('**/api/health', (route) => route.fulfill({ status: 502, body: '' }));
    const seen = await release(page);
    const asked = page.waitForResponse('**/api/health');
    await menu.getByRole('link', { name: 'Gruplar' }).click();
    await asked;
    await expect(page.getByText('Özete dön', { exact: true })).toBeVisible();
    expect(seen.documents).toBe(0);
  });

  test('kapıda okuyucunun dosyası yoksa sayfayı kişi yeniler', async ({ page, baseURL }) => {
    // The reader most phones use; the browser's own needs no file
    await page.addInitScript(() => {
      delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
    });
    await prefer(page, 'dark');
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000031',
      first: 'Yasemin',
      last: 'Kurul',
      groups: ['/UYELER/YK'],
    });
    await page.goto('/events/e1/door');
    const open = page.getByRole('button', { name: 'Kamerayla tara' });
    await expect(open).toBeEnabled();
    const seen = await release(page);
    await open.click();
    const again = page.getByRole('button', { name: 'Sayfayı yenile' });
    await expect(again).toBeVisible();
    expect(seen.documents).toBe(0);
    await page.unroute('**/_next/static/chunks/**');
    await again.click();
    await expect(again).toBeHidden();
    await expect(open).toBeEnabled();
    expect(seen.documents).toBe(1);
  });
});
