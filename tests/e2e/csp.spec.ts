import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import { cdnOrigin } from '../../src/lib/event-media';
import {
  APP_ALL,
  close,
  listen,
  prefer,
  signIn,
  standInCore,
  TEAM_ALL,
  VIEWER_ALL,
} from './support/stand-in';

/**
 * The binding content security policy (CSP_ENFORCE=true, src/lib/security) on the four surfaces
 * that load more than the panel's own scripts: the map (WebGL, a worker, an archive on the CDN),
 * the door's camera reader (a blob worker), a certificate template's PDF (a frame of the CDN) and
 * the charts. Each must work and break no rule; the last two prove a broken rule would be seen.
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/csp.spec.ts --project=chromium
 *
 * The panel must be a production build started with CSP_ENFORCE=true.
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  permissions: ['camera'],
  launchOptions: {
    ...(process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {}),
    args: [
      // WebGL without a graphics card, and a camera that shows a test picture
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--use-fake-device-for-media-stream',
      '--use-fake-ui-for-media-stream',
    ],
  },
  video: 'off',
});

const CDN = cdnOrigin();
const BOX = [28.8, 41.0, 28.95, 41.1] as const;

const EVENT = {
  id: 'e1',
  name: 'LLM Atölyesi',
  description: '',
  location: 'YTÜ Davutpaşa',
  ownerTeam: 'AIRLAB',
  status: 'published',
  active: true,
  capacity: 40,
  startDate: '2027-03-12T18:00:00+03:00',
  endDate: '2027-03-12T21:00:00+03:00',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
  viewer: { via: 'privileged', can: VIEWER_ALL },
};

/** Days back from today, newest last, each with a few applications. */
const daily = Array.from({ length: 30 }, (_, index) => ({
  date: new Date(Date.now() - (29 - index) * 86_400_000).toISOString().slice(0, 10),
  count: (index % 5) + 1,
}));

function core() {
  return standInCore({
    '/v1/users/me': {},
    '/v1/users/me/shell': { products: [] },
    '/v1/users/me/capabilities': {
      can: APP_ALL,
      otherTeams: { can: TEAM_ALL },
      noOwnerTeam: { can: TEAM_ALL },
      managedTeams: [],
    },
    '/v1/events': [EVENT],
    '/v1/events/e1': EVENT,
    '/v1/map-regions': [
      { name: 'İstanbul', bbox: BOX, maxZoom: 14, status: 'ready', url: `${CDN}/maps/e2e.pmtiles` },
    ],
    '/v1/door/events': [
      { id: 'e1', name: EVENT.name, ownerTeam: 'AIRLAB', effectiveEntryMode: 'venue' },
    ],
    '/v1/certificate-templates/t1': {
      id: 't1',
      name: 'Katılım belgesi',
      ownerTeam: '',
      sourceKind: 'upload',
      sourceRef: '',
      sourceEditUrl: '',
      system: true,
      draftLayout: {
        width: 1123,
        height: 794,
        orientation: 'landscape',
        backgroundMediaId: 'bg',
        elements: [],
      },
    },
    '/v1/media/bg': {
      id: 'bg',
      name: 'belge.pdf',
      type: 'application/pdf',
      url: `${CDN}/files/belge.pdf`,
      kind: 'FILE',
    },
    '/v1/dashboard/summary': {
      generatedAt: new Date().toISOString(),
      timeZone: 'Europe/Istanbul',
      ownerTeams: ['AIRLAB'],
      events: { total: 1, upcoming: 1, live: 0, byMonth: [] },
      applications: { total: 90, members: 90, guests: 0, checkedIn: 0, daily },
      eventStats: [],
      members: null,
    },
  });
}

/** The smallest PMTiles v3 archive: its header and a directory without a tile. */
function emptyArchive(): Buffer {
  const file = Buffer.alloc(130);
  file.write('PMTiles', 0, 'latin1');
  file.writeUInt8(3, 7);
  const sections = [
    [127, 1], // the root directory: a count of 0
    [128, 2], // metadata: {}
    [130, 0],
    [130, 0],
  ];
  sections.forEach(([offset, length], index) => {
    file.writeBigUInt64LE(BigInt(offset), 8 + index * 16);
    file.writeBigUInt64LE(BigInt(length), 16 + index * 16);
  });
  file.writeUInt8(1, 97); // the directory is not compressed
  file.writeUInt8(1, 98); // nor the tiles
  file.writeUInt8(1, 99); // vector tiles
  file.writeUInt8(0, 100);
  file.writeUInt8(14, 101);
  BOX.forEach((degrees, index) => file.writeInt32LE(Math.round(degrees * 1e7), 102 + index * 4));
  file.write('{}', 128, 'latin1');
  return file;
}

/**
 * What the policy stopped: the violation events of the page and of its workers, and what the
 * console says of it. `seen` answers with what is there now, `rest` once the page has gone quiet,
 * so a violation just after the last thing a test waits for counts too.
 */
async function watch(page: Page) {
  const logged: string[] = [];
  page.on('console', (message) => {
    if (/content security policy/i.test(message.text())) logged.push(message.text());
  });
  // A blob worker keeps the page's policy, but its violations are its own: they reach neither the
  // page's events nor its console. This listener writes them to the console.
  page.on('worker', (worker) => {
    worker
      .evaluate(() =>
        self.addEventListener('securitypolicyviolation', (event) =>
          console.error(
            `Content Security Policy, worker: ${event.effectiveDirective} ${event.blockedURI}`,
          ),
        ),
      )
      // Closed before the listener was in
      .catch(() => undefined);
  });
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { broken: string[] }).broken = seen;
    document.addEventListener('securitypolicyviolation', (event) => {
      seen.push(`${event.effectiveDirective} ${event.blockedURI} ${event.sourceFile}`);
    });
  });
  const seen = async () => [
    ...(await page.evaluate(() => (window as unknown as { broken: string[] }).broken)),
    ...logged,
  ];
  const rest = async () => {
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(1000);
    return seen();
  };
  return { seen, rest };
}

test.describe('Bağlayıcı içerik güvenlik politikası', () => {
  let server: http.Server;
  let broken: Awaited<ReturnType<typeof watch>>;

  test.beforeEach(async ({ page, baseURL }) => {
    server = core();
    await listen(server, PORT);
    await prefer(page, 'dark');
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000031',
      first: 'Deneme',
      last: 'Yönetici',
      groups: ['/ADMIN'],
    });
    broken = await watch(page);
  });

  test.afterEach(async () => {
    await close(server);
  });

  /** Opens the page and checks that its policy binds, not only reports. */
  async function open(page: Page, path: string) {
    const answer = await page.goto(path);
    expect(answer?.headers()['content-security-policy']).toContain("script-src 'self' 'nonce-");
  }

  test('harita çizilir ve nokta alır', async ({ page }) => {
    const archive = emptyArchive();
    let read = 0;
    await page.route(`${CDN}/maps/**`, (route) => {
      read += 1;
      return route.fulfill({
        status: 206,
        body: archive,
        contentType: 'application/octet-stream',
        headers: {
          'access-control-allow-origin': '*',
          'content-range': `bytes 0-${archive.length - 1}/${archive.length}`,
        },
      });
    });
    const sprite = page.waitForResponse((answer) => answer.url().includes('/map/sprites/'));
    await open(page, '/events/e1/settings/schedule');
    const map = page.getByRole('application', { name: 'Harita' });
    await expect(map.locator('canvas')).toBeVisible();
    expect((await sprite).ok()).toBe(true);
    await expect.poll(() => read).toBeGreaterThan(0);
    await expect
      .poll(() => page.workers().map((worker) => worker.url()))
      .toContainEqual(expect.stringContaining('/map/maplibre-gl-worker.mjs'));
    await map.click({ position: { x: 80, y: 90 } });
    await expect(page.getByRole('button', { name: 'Noktayı kaldır' })).toBeVisible();
    await expect(map).toBeVisible();
    expect(await broken.rest()).toEqual([]);
  });

  test('kapı tarayıcısı kamerayı açar, okuyucusunu yükler', async ({ page }) => {
    // The reader most phones use: without the browser's own, qr-scanner in a worker
    await page.addInitScript(() => {
      delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector;
    });
    await open(page, '/events/e1/door');
    await page.getByRole('button', { name: 'Kamerayla tara' }).click();
    const camera = page.getByRole('region', { name: 'Kamerayla tara' });
    await expect
      .poll(() => camera.locator('video').evaluate((video: HTMLVideoElement) => video.videoWidth))
      .toBeGreaterThan(0);
    await expect
      .poll(() => page.workers().map((worker) => worker.url()))
      .toContainEqual(expect.stringMatching(/^blob:/));
    await expect(camera.getByRole('alert')).toHaveCount(0);
    expect(await broken.rest()).toEqual([]);
  });

  test('sertifika şablonunun PDF’i çerçevede açılır', async ({ page }) => {
    // Without pdf-tools the editor shows the file itself in a frame
    await page.route('**/v1/certificate-assets/**', (route) =>
      route.fulfill({
        status: 503,
        contentType: 'application/problem+json',
        body: '{"status":503,"title":"Service Unavailable","code":"pdf_tools_unavailable"}',
      }),
    );
    // The frame's address is what the policy judges; a page stands in for the browser's PDF reader
    await page.route(`${CDN}/files/**`, (route) =>
      route.fulfill({ contentType: 'text/html', body: '<p>belge</p>' }),
    );
    await open(page, '/certificates/templates/t1');
    const frame = page.frameLocator('iframe[title="PDF arka plan önizlemesi"]');
    await expect(frame.getByText('belge')).toBeVisible();
    expect(await broken.rest()).toEqual([]);
  });

  test('grafikler çizilir', async ({ page }) => {
    await open(page, '/dashboard');
    await expect(page.locator('.recharts-surface path.recharts-curve').first()).toBeVisible();
    expect(await broken.rest()).toEqual([]);
  });

  test('kural dışı bir yükleme durur ve görülür', async ({ page }) => {
    await open(page, '/dashboard');
    await page.evaluate(() => {
      const image = new Image();
      image.src = 'https://not-allowed.example/x.png';
      document.body.append(image);
    });
    await expect
      .poll(broken.seen)
      .toContainEqual(expect.stringContaining('img-src https://not-allowed.example'));
  });

  test('işçideki kural dışı istek de durur ve görülür', async ({ page }) => {
    await open(page, '/dashboard');
    await page.evaluate(() => {
      // Again and again: the first may run before the test listens
      const code = `setInterval(() => fetch('https://not-allowed.example/x').catch(() => {}), 200)`;
      new Worker(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })));
    });
    await expect
      .poll(broken.seen)
      .toContainEqual(expect.stringContaining('worker: connect-src https://not-allowed.example'));
  });
});
