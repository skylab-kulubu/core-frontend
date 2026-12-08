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
} from './support/stand-in';

/**
 * DENEME (ADR 0108, .scratch/mikro-on-yuz bilet 15): the panel loads SkyNotify's sidebar section at
 * runtime from SkyNotify's own build, and the module runs on the panel's React.
 *
 *   (module) cd skynotify-frontend/module && npx rsbuild build && npx rsbuild preview
 *   (panel)  NEXT_PUBLIC_API_URL=http://127.0.0.1:48701 AUTH_COOKIE_SECURE=false \
 *            NEXT_PUBLIC_DENEME_MODUL_GIRIS=/_mf/notify/0.0.0-deneme/remoteEntry.js \
 *            NEXT_PUBLIC_DENEME_MODUL_OZET=sha384-… pnpm dev
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/panel-modulu-deneme.spec.ts --project=chromium --workers=1
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: 'off',
});

const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000011',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

let core: http.Server;

test.beforeEach(async () => {
  core = standInCore({
    '/v1/users/me': {},
    '/v1/users/me/shell': { apps: [] },
    '/v1/users/me/capabilities': {
      can: APP_ALL,
      otherTeams: { can: TEAM_ALL },
      noOwnerTeam: { can: TEAM_ALL },
    },
    '/v1/users/me/managed-groups': [],
    '/v1/dashboard/summary': {
      generatedAt: new Date().toISOString(),
      timeZone: 'Europe/Istanbul',
      ownerTeams: [],
      events: { total: 0, upcoming: 0, live: 0, byMonth: [] },
      applications: { total: 0, members: 0, guests: 0, checkedIn: 0, daily: [] },
      eventStats: [],
      members: null,
    },
  });
  await listen(core, PORT);
});

test.afterEach(async () => {
  if (core?.listening) await close(core);
});

async function openAsYk(page: Page, baseURL: string, overrides: Record<string, string> = {}) {
  await prefer(page, 'dark');
  await page.addInitScript((values) => {
    for (const [key, value] of Object.entries(values)) window.localStorage.setItem(key, value);
  }, overrides);
  await signIn(page, baseURL, YK);
  await page.goto('/dashboard');
}

const sidebar = (page: Page) => page.getByRole('complementary', { name: 'Gezinme' });

test('kabuk SkyNotify modülünü çalışma anında yükler, React tek kopya', async ({
  page,
  baseURL,
}) => {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  const moduleFiles: string[] = [];
  page.on('response', async (response) => {
    const url = new URL(response.url());
    if (url.pathname.startsWith('/_mf/')) moduleFiles.push(`${response.status()} ${url.pathname}`);
  });

  // Each module <script> as it is added: its address and whether it carries an integrity digest
  await page.addInitScript(() => {
    const seen: { src: string; integrity: string }[] = [];
    (window as unknown as { __mfScripts: typeof seen }).__mfScripts = seen;
    new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node instanceof HTMLScriptElement && node.src.includes('/_mf/')) {
            seen.push({ src: new URL(node.src).pathname, integrity: node.integrity });
          }
        }
      }
    }).observe(document, { childList: true, subtree: true });
  });
  await openAsYk(page, baseURL!);

  const slot = sidebar(page).getByTestId('mf-module-slot');
  await expect(slot).toBeVisible({ timeout: 20_000 });
  // The module's own React would fail its hooks ("Invalid hook call"); the same function proves it
  await expect(slot).toHaveAttribute('data-react-tek-kopya', 'evet');
  await expect(slot.getByText('Notify (modül)')).toBeVisible();
  await expect(slot.getByRole('link', { name: 'Gönderimler' })).toHaveAttribute(
    'href',
    '/notify/gonderimler',
  );

  // State lives in the panel's React: the module's counter answers clicks
  const counter = slot.getByTestId('mf-notify-sayac');
  await counter.click();
  await counter.click();
  await expect(counter).toHaveText('Modül sayacı: 2');

  // The panel's own menu is still there, above the module's section
  await expect(sidebar(page).getByRole('link', { name: 'Etkinlikler' }).first()).toBeVisible();

  // Every module file came from the panel's own origin, under /_mf/; none of them is React
  expect(moduleFiles.length).toBeGreaterThan(0);
  for (const file of moduleFiles) expect(file).toMatch(/^200 \/_mf\/notify\/0\.0\.0-deneme\//);
  const bodies = await page.evaluate(async (paths) => {
    const texts = await Promise.all(
      paths.map((path) => fetch(path.split(' ')[1]).then((answer) => answer.text())),
    );
    return texts.map((text) =>
      /__CLIENT_INTERNALS_DO_NOT_USE|react\.(production|development)/.test(text),
    );
  }, moduleFiles);
  expect(bodies.every((hasReact) => !hasReact)).toBe(true);
  expect(
    errors.filter((text) => /Invalid hook call|more than one copy of React/i.test(text)),
  ).toEqual([]);
  // The panel's Content Security Policy (nonce + 'strict-dynamic') lets the module in unchanged
  expect(
    errors.filter((text) => /Content Security Policy/i.test(text) && /_mf/.test(text)),
  ).toEqual([]);

  await settle(page);
  const dir = process.env.EKRAN_DIR;
  if (dir) await sidebar(page).screenshot({ path: `${dir}/kenar-cubugu-modul.png` });
  const scripts = await page.evaluate(
    () => (window as unknown as { __mfScripts: { src: string; integrity: string }[] }).__mfScripts,
  );
  // The container carries the registry's digest (the panel's createScript plugin); its chunks carry
  // the digests the module's build wrote into the container (rspack SubresourceIntegrityPlugin)
  expect(scripts.length).toBeGreaterThan(1);
  for (const script of scripts) expect(script.integrity).toMatch(/^sha384-/);
  console.log(`modül dosyaları: ${moduleFiles.join(', ')}`);
  console.log(`modül betikleri: ${JSON.stringify(scripts)}`);
});

test('bütünlük özeti tutmazsa modül çalışmaz, kenar çubuğu çalışır', async ({ page, baseURL }) => {
  // The swapped digest and address are read by `next dev` only (ModuleMenuSlot)
  test.skip(process.env.DENEME_URETIM === '1', 'yalnız next dev');
  await openAsYk(page, baseURL!, {
    'deneme:modul-ozet': 'sha384-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
  });
  await expect(sidebar(page).getByTestId('mf-module-failed')).toBeVisible({ timeout: 25_000 });
  await expect(sidebar(page).getByTestId('mf-module-slot')).toHaveCount(0);
  await expect(sidebar(page).getByRole('link', { name: 'Etkinlikler' }).first()).toBeVisible();
});

test('başka kökenden modül yüklenmez', async ({ page, baseURL }) => {
  // The swapped digest and address are read by `next dev` only (ModuleMenuSlot)
  test.skip(process.env.DENEME_URETIM === '1', 'yalnız next dev');
  const outside: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).port === '3101') outside.push(request.url());
  });
  await openAsYk(page, baseURL!, {
    'deneme:modul-giris': 'http://127.0.0.1:3101/remoteEntry.js',
    'deneme:modul-ozet': '',
  });
  await expect(sidebar(page).getByTestId('mf-module-failed')).toBeVisible({ timeout: 25_000 });
  expect(outside).toEqual([]);
  await expect(sidebar(page).getByRole('link', { name: 'Etkinlikler' }).first()).toBeVisible();
});
