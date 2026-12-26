import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import type http from 'node:http';
import { extname, join } from 'node:path';
import {
  APP_ALL,
  close,
  listen,
  prefer,
  settle,
  signIn,
  standInCore,
  TEAM_ALL,
} from './support/stand-in';

/**
 * The panel as the host of a product's module (packages/panel-modul), in a real browser: a small
 * module built as a product builds its own (tests/e2e/module), served at the address core's record
 * names. What jsdom cannot see: the browser refusing a script by its digest, one React across two
 * builds, real history and scrolling, and the panel going on when the module does not.
 *
 *   pnpm --dir tests/e2e/module install --ignore-workspace && pnpm --dir tests/e2e/module build
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/panel-modules.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
const DIST = join(process.cwd(), 'tests/e2e/module/dist');
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.skip(!existsSync(join(DIST, 'remoteEntry.js')), 'örnek modül derlenmemiş');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: 'off',
});

const WHO = {
  id: 'aaaaaaaa-0000-4000-8000-000000000021',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};
const NOT_FOUND = 'Sayfa bulunamadı ya da erişimin yok';

const digest = (body: Buffer) => `sha384-${createHash('sha384').update(body).digest('base64')}`;
const entryFile = () => readFileSync(join(DIST, 'remoteEntry.js'));

function record(version = 'sha-1b2c3d4', change: Record<string, unknown> = {}) {
  return {
    prefix: '/notify',
    contract: 1,
    version,
    entry: `/_mf/notify/${version}/remoteEntry.js`,
    integrity: digest(entryFile()),
    ...change,
  };
}

const TYPES: Record<string, string> = { '.js': 'text/javascript', '.css': 'text/css' };

/** The edge's /_mf/ path: the built files, the same ones under every version. */
function serveFile(route: Route) {
  const inside = new URL(route.request().url()).pathname.split('/').slice(4).join('/');
  const file = join(DIST, inside);
  if (!existsSync(file)) return route.fulfill({ status: 404, body: '' });
  return route.fulfill({
    body: readFileSync(file),
    contentType: TYPES[extname(file)] ?? 'application/json',
  });
}

const nav = (page: Page) => page.getByRole('complementary', { name: 'Gezinme' });
const failedMenu = (page: Page) =>
  nav(page).getByRole('button', { name: 'Notify: Yüklenemedi · Yeniden dene' });
/** The brand's list of consoles; not a button when the panel is the only one in it. */
const switcher = (page: Page) => nav(page).getByRole('button', { name: 'Kulüp konsolları' });
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });

test.describe('Modül', () => {
  let core: http.Server;
  /** The `module` of core's Notify row; undefined: the person may not open it, or none is live. */
  let live: Record<string, unknown> | undefined;
  /** Core could not read who may open Notify: its row is left out, and the answer says so. */
  let unread: boolean;
  /** Every address asked for under /_mf/. */
  let asked: string[];
  /** The product's answer to the menu's question. */
  let access: { status: number; body: unknown };

  test.beforeEach(async ({ page, baseURL }) => {
    live = record();
    unread = false;
    asked = [];
    access = { status: 200, body: { can: { people: true } } };
    core = standInCore({
      '/v1/users/me': {},
      '/v1/users/me/shell': () => ({
        apps: [
          { id: 'admin', name: 'Yönetim', url: baseURL },
          ...(unread
            ? []
            : [{ id: 'notify', name: 'Notify', url: 'https://notify.example.com', module: live }]),
        ],
        ...(unread ? { incomplete: true } : {}),
      }),
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
      },
    });
    await listen(core, PORT);
    await prefer(page, 'dark');
    await signIn(page, baseURL!, WHO);
    page.on('request', (request) => {
      const { pathname } = new URL(request.url());
      if (pathname.startsWith('/_mf/')) asked.push(pathname);
    });
    await page.route('**/_mf/**', serveFile);
    await page.route('**/api/bff/skynotify/v1/me/access', (route) =>
      route.fulfill({ status: access.status, json: access.body }),
    );
  });

  test.afterEach(async () => {
    if (core?.listening) await close(core);
  });

  test('bölümü menüde, sayfaları adresinde; React ve sözleşme panelin kopyası', async ({
    page,
  }) => {
    await page.goto('/users');
    const links = nav(page).getByRole('link');
    await expect(links.filter({ hasText: 'Gönderimler' })).toBeVisible();
    // Notify is in the menu, so its own site is not in the switcher too
    await expect(switcher(page)).toHaveCount(0);
    await expect(nav(page).getByRole('group', { name: 'Yönetim' }).getByRole('link')).toHaveText([
      'Kişiler',
    ]);

    await links.filter({ hasText: 'Gönderimler' }).click();
    await expect(heading(page, 'Gönderimler')).toBeVisible();
    await expect(page).toHaveURL(/\/notify\/sends$/);
    await expect(page).toHaveTitle('Notify · Gönderimler · SKY LAB');
    await expect(links.filter({ hasText: 'Gönderimler' })).toHaveAttribute('aria-current', 'page');
    await expect(nav(page).locator('[aria-current="page"]')).toHaveCount(1);

    // The module's own React object is the one the panel shares
    const same = await page.evaluate(async () => {
      const scope = globalThis as unknown as {
        exampleModuleReact: unknown;
        __FEDERATION__: {
          __INSTANCES__: {
            name: string;
            shareScopeMap: Record<string, Record<string, Record<string, { lib(): unknown }>>>;
          }[];
        };
      };
      const panel = scope.__FEDERATION__.__INSTANCES__.find(({ name }) => name === 'panel')!;
      const copies = Object.values(panel.shareScopeMap.default.react);
      const read = (react: unknown) => (react as { useState: unknown }).useState;
      return copies.length === 1 && read(copies[0].lib()) === read(scope.exampleModuleReact);
    });
    expect(same).toBe(true);
    expect(asked.every((path) => path.startsWith('/_mf/notify/sha-1b2c3d4/'))).toBe(true);
  });

  test('ekrana sığan liste kendi içinde kayar, sayfa kaymaz', async ({ page }) => {
    await page.goto('/notify/log');
    const rows = page.getByRole('region', { name: 'Kayıtlar' });
    await expect(rows).toBeVisible();
    const box = (await rows.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
    await rows.evaluate((list) => list.scrollTo(0, list.scrollHeight));
    await expect(page.getByText('Son kayıt')).toBeInViewport();
    await expect(heading(page, 'Posta takibi')).toBeInViewport();
  });

  test('derin adres yeniden yüklenince, geri ve ileri gidince aynı sayfa', async ({ page }) => {
    const answer = await page.goto('/notify/sends/1');
    expect(answer?.status()).toBe(200);
    await expect(heading(page, 'Atölye hatırlatması')).toBeVisible();
    await page.reload();
    await expect(heading(page, 'Atölye hatırlatması')).toBeVisible();

    await nav(page).getByRole('link', { name: 'Gönderimler' }).click();
    await expect(heading(page, 'Gönderimler')).toBeVisible();
    // From the foot of a long page, the next one starts at its top
    await page.getByRole('link', { name: 'Son gönderim' }).click();
    await expect(heading(page, 'Sertifikan hazır')).toBeInViewport();
    await page.goBack();
    await expect(heading(page, 'Gönderimler')).toBeVisible();
    await page.goBack();
    await expect(heading(page, 'Atölye hatırlatması')).toBeVisible();
    await page.goForward();
    await expect(heading(page, 'Gönderimler')).toBeVisible();
    await page.getByRole('button', { name: 'Bekleyenler' }).click();
    await expect(page).toHaveURL(/\/notify\/sends\?filtre=bekleyen$/);
  });

  test('göremeyen kişi ile bilinmeyen adres aynı ekranı ve 404’ü görür; dosya istenmez', async ({
    page,
  }) => {
    live = undefined;
    for (const path of ['/notify', '/notify/sends/1', '/boyle-bir-sayfa-yok']) {
      const answer = await page.goto(path);
      expect(answer?.status(), path).toBe(404);
      await expect(heading(page, NOT_FOUND)).toBeVisible();
      await expect(nav(page).getByRole('link', { name: 'Özet' })).toBeVisible();
      await expect(nav(page).getByText('Notify', { exact: true })).toHaveCount(0);
    }
    expect(asked).toEqual([]);
  });

  test('panelin kendi adresi hiçbir önekle örtülmez', async ({ page }) => {
    live = record(undefined, { prefix: '/users' });
    await page.goto('/users');
    await expect(heading(page, 'Kullanıcılar')).toBeVisible();
    await expect(failedMenu(page)).toBeVisible();
    expect(asked).toEqual([]);
  });

  test('dosyası gelmeyen modül kart gösterir, yeniden denenince açılır; panel çalışır', async ({
    page,
  }) => {
    let broken = true;
    await page.route('**/_mf/**/remoteEntry.js', (route) =>
      broken ? route.abort() : route.fallback(),
    );
    await page.goto('/notify');
    const card = page.getByRole('alert').filter({ hasText: 'Notify yüklenemedi' });
    await expect(card).toBeVisible();
    await expect(failedMenu(page)).toBeVisible();

    // Again in vain: the keyboard is on the new card's button
    await expect(card.getByRole('heading', { level: 1 })).toBeVisible();
    const retry = card.getByRole('button', { name: 'Yeniden dene' });
    await retry.focus();
    const before = await card.elementHandle();
    await page.keyboard.press('Enter');
    await expect.poll(() => before!.evaluate((element) => element.isConnected)).toBe(false);
    await expect(retry).toBeFocused();

    broken = false;
    await page.keyboard.press('Enter');
    await expect(heading(page, 'Özet')).toBeVisible();
    // The keyboard goes on from the page, not from the top of the panel
    await expect
      .poll(() =>
        page.evaluate(() => document.activeElement?.contains(document.querySelector('h1'))),
      )
      .toBe(true);
    await failedMenu(page).click();
    await expect(nav(page).getByRole('link', { name: 'Gönderimler' })).toBeVisible();

    await nav(page).getByRole('link', { name: 'Kullanıcılar' }).click();
    await expect(heading(page, 'Kullanıcılar')).toBeVisible();
  });

  test('core’un eksik cevabı erişim yok demek değildir; sonraki cevapla menü ve sayfa gelir', async ({
    page,
  }) => {
    unread = true;
    const answer = await page.goto('/notify');
    expect(answer?.status()).toBe(200);
    await expect(page.getByRole('alert').filter({ hasText: 'Sayfa yüklenemedi' })).toBeVisible();
    await expect(nav(page).getByText('Notify', { exact: true })).toHaveCount(0);
    unread = false;
    // By itself, once the incomplete answer has run out
    await expect(heading(page, 'Özet')).toBeVisible({ timeout: 15_000 });
    await expect(nav(page).getByRole('link', { name: 'Gönderimler' })).toBeVisible();
  });

  test('hazır olmadan bırakılan modülün stili panelde açık kalmaz', async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/_mf/**/*.css', async (route) => {
      await held;
      await route.fallback();
    });
    await page.goto('/notify');
    const styles = page.locator('link[rel="stylesheet"][href*="/_mf/notify/"]');
    await expect(styles).toHaveCount(1);
    await nav(page).getByRole('link', { name: 'Kullanıcılar' }).click();
    const users = heading(page, 'Kullanıcılar');
    await expect(users).toBeVisible();
    const arrived = page.waitForResponse('**/_mf/**/*.css');
    release();
    await (await arrived).finished();
    await expect(styles).toHaveAttribute('media', 'not all');
    await expect(users).not.toHaveCSS('letter-spacing', '7px');

    await nav(page).getByRole('link', { name: 'Gönderimler' }).click();
    await expect(heading(page, 'Gönderimler')).toBeVisible();
    await expect(styles).toHaveAttribute('media', 'all');
  });

  test('cevap vermeyen modül beklenmez', async ({ page }) => {
    await page.clock.install();
    await page.route('**/_mf/**/remoteEntry.js', () => new Promise(() => {}));
    await page.goto('/notify');
    await expect.poll(() => asked.length).toBeGreaterThan(0);
    await page.clock.fastForward(21_000);
    await expect(page.getByRole('alert').filter({ hasText: 'Notify yüklenemedi' })).toBeVisible();
    await expect(failedMenu(page)).toBeVisible();
  });

  for (const [what, change] of [
    ['başka kökenden', { entry: 'https://evil.example/_mf/notify/sha-1b2c3d4/remoteEntry.js' }],
    ['başka yoldan', { entry: '/api/bff/core/v1/media/x/remoteEntry.js' }],
    ['özetsiz', { integrity: undefined }],
    ['taşınmayan sözleşmeli', { contract: 2 }],
  ] as const) {
    test(`${what} modül hiç istenmez, yüklenemeyenle aynı kartı gösterir`, async ({ page }) => {
      const outside: string[] = [];
      page.on('request', (request) => {
        if (request.url().includes('remoteEntry')) outside.push(request.url());
      });
      live = record(undefined, change);
      await page.goto('/notify');
      await expect(page.getByRole('alert').filter({ hasText: 'Notify yüklenemedi' })).toBeVisible();
      await expect(failedMenu(page)).toBeVisible();
      expect(outside).toEqual([]);
    });
  }

  test('özeti tutmayan dosya çalışmaz', async ({ page }) => {
    live = record(undefined, { integrity: digest(Buffer.from('başka bir dosya')) });
    const reported = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/module-reports') &&
        response.request().postDataJSON().stage === 'app',
    );
    await page.goto('/notify');
    await expect(page.getByRole('alert').filter({ hasText: 'Notify yüklenemedi' })).toBeVisible();
    expect(asked.some((path) => path.endsWith('/remoteEntry.js'))).toBe(true);
    // Its own site is a way out
    await switcher(page).click();
    await expect(page.getByRole('menuitem', { name: /Notify/ })).toHaveAttribute(
      'href',
      'https://notify.example.com',
    );
    expect(await page.evaluate(() => 'skynotify' in globalThis)).toBe(false);
    // The panel's server hears which build did not load, and why
    const report = await reported;
    expect(report.status()).toBe(204);
    expect(report.request().postDataJSON()).toEqual({
      module: 'notify',
      version: 'sha-1b2c3d4',
      stage: 'app',
      ms: expect.any(Number),
      error: 'script',
    });
  });

  test('ürünün API’sine ulaşılamazsa menüsü kart olur, sonra yeniden denenir', async ({ page }) => {
    access = { status: 503, body: { status: 503, code: 'module_unreachable' } };
    await page.goto('/users');
    await expect(failedMenu(page)).toBeVisible();
    await expect(heading(page, 'Kullanıcılar')).toBeVisible();
    access = { status: 200, body: { can: {} } };
    await failedMenu(page).focus();
    await page.keyboard.press('Enter');
    await expect(nav(page).getByRole('link', { name: /Özet/ }).last()).toBeFocused();
    await expect(nav(page).getByRole('link', { name: 'Kişiler' })).toHaveCount(0);
  });

  test('çizerken bozulan sayfa yalnız kendi yerini kaybeder', async ({ page }) => {
    await page.goto('/notify/broken');
    await expect(page.getByRole('alert').filter({ hasText: 'Notify yüklenemedi' })).toBeVisible();
    // The card is the panel's: the module's styles are off under it
    await expect(heading(page, 'Notify yüklenemedi')).not.toHaveCSS('letter-spacing', '7px');
    await nav(page).getByRole('link', { name: 'Gönderimler' }).click();
    await expect(heading(page, 'Gönderimler')).toBeVisible();
  });

  test('kapanırken bozulan modül paneli götürmez; stili ve adı arkasında kalmaz', async ({
    page,
  }) => {
    const logged: string[] = [];
    page.on('console', (message) => logged.push(message.text()));
    await page.goto('/notify/breaks-when-left');
    await expect(page).toHaveTitle('Notify · Bırakırken bozulan · SKY LAB');
    await expect(page.locator('link[rel="stylesheet"][href*="/_mf/notify/"]')).toHaveCount(1);
    await nav(page).getByRole('link', { name: 'Kullanıcılar' }).click();
    const users = heading(page, 'Kullanıcılar');
    await expect(users).toBeVisible();
    await expect(nav(page).getByRole('link', { name: 'Gönderimler' })).toBeVisible();
    await expect(page).toHaveTitle(/^Kullanıcılar/);
    await expect(users).not.toHaveCSS('letter-spacing', '7px');
    await expect(page.getByText('Beklenmeyen bir hata oluştu')).toHaveCount(0);
    expect(logged.some((line) => line.includes('failed while closing'))).toBe(true);

    await nav(page).getByRole('link', { name: 'Gönderimler' }).click();
    await expect(heading(page, 'Gönderimler')).toBeVisible();
    await expect(page.locator('link[rel="stylesheet"][href*="/_mf/notify/"]')).toHaveAttribute(
      'media',
      'all',
    );
  });

  test('yeni sürüm açık sayfadaki işi bozmaz, sayfa yüklenince gelir', async ({ page }) => {
    await page.goto('/notify');
    await page.getByRole('button', { name: 'Sayaç 0' }).click();
    live = record('sha-9f8e7d6');
    await nav(page).getByRole('link', { name: 'Gönderimler' }).click();
    await expect(heading(page, 'Gönderimler')).toBeVisible();
    expect(asked.some((path) => path.includes('sha-9f8e7d6'))).toBe(false);
    await page.reload();
    await expect(heading(page, 'Gönderimler')).toBeVisible();
    expect(asked.some((path) => path.includes('sha-9f8e7d6'))).toBe(true);
  });

  test('açık sayfada bozulan modül, yeni sürüm varsa onunla yeniden açılır', async ({ page }) => {
    await page.goto('/notify/broken');
    const card = page.getByRole('alert').filter({ hasText: 'Notify yüklenemedi' });
    await expect(card).toBeVisible();
    live = record('sha-9f8e7d6');
    await card.getByRole('button', { name: 'Yeniden dene' }).click();
    await expect.poll(() => asked.some((path) => path.includes('sha-9f8e7d6'))).toBe(true);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`kart ve menü erişilebilir (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
      page,
    }) => {
      await prefer(page, theme);
      const violations = async () => {
        await settle(page);
        const { violations: found } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        return (
          found
            .flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`))
            // skylcn-ui's own switcher, as a11y.spec.ts knows it
            .filter((line) => !line.includes('aria-label="Kulüp konsolları"'))
        );
      };
      await page.goto('/notify/sends/0');
      await expect(nav(page).getByRole('link', { name: 'Kişiler' })).toBeVisible();
      await expect(heading(page, 'Bahar tanışması')).toBeVisible();
      expect(await violations()).toEqual([]);

      live = record(undefined, { contract: 2 });
      await page.reload();
      await expect(page.getByRole('alert').filter({ hasText: 'Notify yüklenemedi' })).toBeVisible();
      await expect(failedMenu(page)).toBeVisible();
      expect(await violations()).toEqual([]);
    });
  }

  test('modülü olmayan kişi modül çalıştırıcısını indirmez', async ({ page }) => {
    live = undefined;
    const scripts: string[] = [];
    page.on('response', async (response) => {
      if (!response.url().includes('/_next/static/') || !response.url().endsWith('.js')) return;
      scripts.push(await response.text().catch(() => ''));
    });
    await page.goto('/users');
    await expect(heading(page, 'Kullanıcılar')).toBeVisible();
    await page.waitForLoadState('networkidle');
    expect(scripts.length).toBeGreaterThan(0);
    expect(scripts.some((script) => script.includes('__FEDERATION__'))).toBe(false);
  });
});
