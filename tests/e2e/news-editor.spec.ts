import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import * as shared from './support/stand-in';

/**
 * The haber editor in a real browser, its calls going through the panel's own server
 * (`/api/bff/core`, ADR-0058) to a stand-in core: the server puts the session's token on each
 * call and passes the revision (`If-Match`) and core's 412 on, and the browser never calls core
 * nor sees the token. Runs only with the stand-in's port, against a panel built with
 * `NEXT_PUBLIC_API_URL=http://127.0.0.1:<port>`:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/news-editor.spec.ts --project=chromium
 *
 * `PW_CHROMIUM_PATH` points at a browser when the installed one is not Playwright's own.
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT ile açılan panel gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  // Its own browser has no recorder beside it
  video: process.env.PW_CHROMIUM_PATH ? 'off' : 'retain-on-failure',
});

const TEAM = {
  id: 'g-airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'Yapay Zekâ' },
};
const NEWS_ID = '11111111-2222-3333-4444-555555555555';
const SEASON_ID = '66666666-7777-4888-8999-000000000000';

type Seen = {
  /** Every call core received, with the Authorization it carried. */
  calls: { method: string; path: string; authorization?: string }[];
  writes: { method: string; path: string; ifMatch?: string; body: unknown }[];
};

/** A stand-in core: a News that keeps its revision, and a record of what reached it. */
function standIn(seen: Seen, conflictOnSubmit = false) {
  let revision = 0;
  let draft: Record<string, unknown> = {};
  const view = () => ({
    id: NEWS_ID,
    kind: 'haber',
    ownerTeamId: TEAM.id,
    ownerTeam: TEAM,
    slug: null,
    source: 'panel',
    createdAt: '2026-12-04T09:00:00Z',
    updatedAt: '2026-12-04T09:00:00Z',
    revision,
    draft: {
      id: 'v1',
      newsId: NEWS_ID,
      number: 1,
      state: 'draft',
      surfaces: ['ana-site'],
      ...draft,
    },
    pending: null,
    live: null,
    inscribed: { state: 'none' },
    state: 'draft',
    publication: 'none',
    can: { read: true, write: true, submit: true, trash: true },
  });
  const answers = (method: string, path: string): unknown => {
    if (path === '/v1/users/me/capabilities')
      return {
        managedTeams: [TEAM],
        news: {
          mode: 'on',
          writableTeams: [{ ...TEAM, basis: 'leader' }],
          reviewTeams: [TEAM],
          canApprove: false,
          canManage: false,
          canReadAll: false,
          surfaces: [{ key: 'ana-site', name: 'Ana site' }],
        },
      };
    if (path === '/v1/users/me') return {};
    if (
      [
        '/v1/door/events',
        '/v1/events',
        '/v1/seasons',
        '/v1/teams',
        '/v1/owner-teams',
        '/v1/users/me/managed-groups',
      ].includes(path)
    )
      return [];
    if (path === `/v1/news/${NEWS_ID}` && method === 'GET') return view();
    return undefined;
  };
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    seen.calls.push({
      method: req.method ?? 'GET',
      path: url.pathname,
      authorization: req.headers.authorization,
    });
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json', ETag: `"${revision}"` });
        res.end(JSON.stringify(body));
      };
      const method = req.method ?? 'GET';
      if (method !== 'GET') {
        const ifMatch = req.headers['if-match'] as string | undefined;
        const body = raw ? JSON.parse(raw) : null;
        seen.writes.push({ method, path: url.pathname, ifMatch, body });
        if (method === 'POST' && url.pathname === '/v1/news') {
          revision = 1;
          draft = { ...body };
          delete draft.kind;
          delete draft.ownerTeamId;
          return send(201, view());
        }
        if (ifMatch !== `"${revision}"` || (conflictOnSubmit && url.pathname.endsWith('/submit'))) {
          return send(412, {
            status: 412,
            title: 'Precondition Failed',
            code: 'news_version_conflict',
          });
        }
        if (method === 'PATCH' && url.pathname === `/v1/news/${NEWS_ID}/draft`) {
          revision += 1;
          draft = { ...draft, ...body };
          return send(200, view());
        }
        if (url.pathname === `/v1/news/${NEWS_ID}/submit`) {
          revision += 1;
          return send(200, {
            ...view(),
            draft: null,
            pending: { ...view().draft, state: 'in_review' },
          });
        }
        return send(404, { status: 404 });
      }
      const body = answers(method, url.pathname);
      return body === undefined ? send(404, { status: 404 }) : send(200, body);
    });
  });
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A Leader's session in the panel: the panel reads its token's claims, core alone checks it. */
async function signIn(page: Page, baseURL: string): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const token = `${b64({ alg: 'none', typ: 'JWT' })}.${b64({
    sub: 'aaaaaaaa-0000-4000-8000-000000000002',
    given_name: 'Deneme',
    family_name: 'Lider',
    email: 'deneme@example.com',
    preferred_username: 'deneme',
    groups: ['/UYELER/ARGE/AIRLAB/LIDERLER'],
    auth_time: now,
    iat: now,
    exp: now + 3600,
  })}.x`;
  const domain = new URL(baseURL).hostname;
  await page.context().addCookies([
    { name: 'auth_token', value: token, domain, path: '/', httpOnly: true },
    { name: 'session_auth_time', value: String(now), domain, path: '/', httpOnly: true },
  ]);
  return token;
}

async function withStandIn(
  run: (seen: Seen) => Promise<void>,
  { conflictOnSubmit = false }: { conflictOnSubmit?: boolean } = {},
) {
  const seen: Seen = { calls: [], writes: [] };
  const server = standIn(seen, conflictOnSubmit);
  // A port still held (a stand-in left open) fails at once instead of waiting out the test
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve());
  });
  try {
    await run(seen);
  } finally {
    // The panel's server keeps its connections to the stand-in open (keep-alive, an autosave
    // retrying): close stops taking new ones and waits for those, so they are cut first
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

/** Every request the browser sends, to tell its own calls from the server's. */
function browserRequests(page: Page) {
  const sent: { url: string; authorization?: string }[] = [];
  page.on('request', (request) => {
    sent.push({ url: request.url(), authorization: request.headers().authorization });
  });
  return sent;
}

test.describe('Haber editörü, panelin sunucusu üzerinden', () => {
  test.describe.configure({ mode: 'serial' });

  test('taslak kaydedilir ve sürümüyle onaya sunulur; token yalnız sunucudan core’a gider', async ({
    page,
    baseURL,
  }) => {
    await withStandIn(async (seen) => {
      const token = await signIn(page, baseURL!);
      const sent = browserRequests(page);
      await page.goto('/news/new');
      await page.getByRole('textbox', { name: 'Başlık', exact: true }).fill('Atölyeden notlar');
      await expect.poll(() => seen.writes.filter((w) => w.path === '/v1/news').length).toBe(1);
      await page.getByRole('textbox', { name: 'Özet', exact: true }).fill('Kısa özet');
      await page.getByRole('textbox', { name: 'İçerik' }).click();
      await page.keyboard.type('Gövde metni');
      await expect
        .poll(() => seen.writes.filter((w) => w.method === 'PATCH').map((w) => w.ifMatch))
        .toContain('"1"');
      await expect(page.getByText('Kaydedildi')).toBeVisible();
      const patches = seen.writes.filter((w) => w.method === 'PATCH');
      const revision = patches.length + 1;
      await page.getByRole('button', { name: 'Onaya sun' }).click();
      await expect(page.getByText('Onaya sunuldu')).toBeVisible();
      const submit = seen.writes.find((w) => w.path.endsWith('/submit'));
      expect(submit?.ifMatch).toBe(`"${revision}"`);

      // core got every call with the session's token, from the panel's server
      expect(seen.calls.length).toBeGreaterThan(0);
      for (const call of seen.calls) expect(call.authorization).toBe(`Bearer ${token}`);
      // The browser called only the panel, never core, and never sent a token itself
      const own = new URL(baseURL!).origin;
      expect(sent.filter((r) => new URL(r.url).port === String(PORT))).toEqual([]);
      expect(sent.filter((r) => r.authorization !== undefined)).toEqual([]);
      expect(sent.some((r) => r.url.startsWith(`${own}/api/bff/core/v1/news`))).toBe(true);
      expect(sent.filter((r) => r.url.includes('/api/auth/token'))).toEqual([]);
    });
  });

  test('core’ün sürüm çatışması (412) sayfaya ulaşır', async ({ page, baseURL }) => {
    await withStandIn(
      async (seen) => {
        await signIn(page, baseURL!);
        await page.goto('/news/new');
        await page.getByRole('textbox', { name: 'Başlık', exact: true }).fill('Atölyeden notlar');
        await expect.poll(() => seen.writes.filter((w) => w.path === '/v1/news').length).toBe(1);
        await page.getByRole('textbox', { name: 'Özet', exact: true }).fill('Kısa özet');
        await page.getByRole('textbox', { name: 'İçerik' }).click();
        await page.keyboard.type('Gövde metni');
        await expect
          .poll(() => seen.writes.filter((w) => w.method === 'PATCH').length)
          .toBeGreaterThan(0);
        await expect(page.getByText('Kaydedildi')).toBeVisible();
        await page.getByRole('button', { name: 'Onaya sun' }).click();
        await expect
          .poll(() => seen.writes.filter((w) => w.path.endsWith('/submit')).length)
          .toBe(1);
        await expect(
          page.getByText('Bu kayıt başka bir yerde değişti. Yenileyip devam et.').first(),
        ).toBeVisible();
      },
      { conflictOnSubmit: true },
    );
  });
});

/** "Instagram için hazırla" on a phone: the files the browser makes, under the binding policy. */
test.describe('Instagram için hazırla', () => {
  const CDN = 'https://cdn.yildizskylab.com';
  // 400 × 200, transparent but for a red middle: a wide picture is cut to its middle
  const PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect x="180" y="80" width="40" height="40" fill="#f00"/></svg>`;
  const TEXTS = { title: 'Bahar şenliği', summary: 'Program belli oldu', tags: ['şenlik'] };
  const target = 'https://yildizskylab.com/haberler/bahar';
  const news = {
    ...TEXTS,
    id: 'v1',
    newsId: NEWS_ID,
    number: 1,
    state: 'live',
    body: '<p>Metin</p>',
    cover: { mediaId: 'm1', alt: 'Sahne' },
    gallery: [],
    surfaces: ['ana-site'],
  };
  let core: http.Server;
  let made: unknown[];

  test.beforeEach(async () => {
    made = [];
    const reads: Record<string, unknown> = {
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/users/me/capabilities': {
        can: shared.APP_ALL,
        otherTeams: { can: shared.TEAM_ALL },
        noOwnerTeam: { can: shared.TEAM_ALL },
        managedTeams: [],
        news: {
          mode: 'on',
          writableTeams: [],
          reviewTeams: [],
          canApprove: true,
          canManage: true,
          canReadAll: true,
          surfaces: [{ key: 'ana-site', name: 'Ana site' }],
        },
      },
      [`/v1/news/${NEWS_ID}`]: {
        id: NEWS_ID,
        kind: 'haber',
        ownerTeamId: null,
        ownerTeam: null,
        slug: 'bahar',
        source: 'panel',
        createdAt: '2026-12-04T09:00:00Z',
        updatedAt: '2026-12-04T09:00:00Z',
        revision: 1,
        draft: null,
        pending: null,
        live: news,
        state: 'live',
        publication: 'live',
        can: { read: true },
      },
      [`/v1/news/${NEWS_ID}/preview`]: { ...news, slug: 'bahar', canonicalUrl: target },
      '/v1/media/m1': { id: 'm1', name: 'sahne', type: 'image/png', url: `${CDN}/images/m1` },
      '/v1/urls/availability': { alias: 'bahar', available: true },
    };
    core = http.createServer((req, res) => {
      const path = new URL(req.url ?? '/', 'http://stand-in').pathname;
      let raw = '';
      req.on('data', (part) => (raw += part));
      req.on('end', () => {
        const create = req.method === 'POST' && path === '/v1/urls';
        if (create) made.push(JSON.parse(raw));
        // An older core: it keeps no shared link of the News
        const known = req.method === 'GET' && !path.endsWith('/short-link');
        res.writeHead(create ? 201 : known ? 200 : 404, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify(
            create ? { id: 'u1', ...JSON.parse(raw), clickCount: 0 } : (reads[path] ?? []),
          ),
        );
      });
    });
    await shared.listen(core, PORT);
  });
  test.afterEach(async () => {
    await shared.close(core);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`görsel, metin ve kısa link (${theme})`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await page.route(`${CDN}/**`, (route) =>
        route.fulfill({
          contentType: 'image/svg+xml',
          headers: { 'access-control-allow-origin': '*' },
          body: PICTURE,
        }),
      );
      await shared.prefer(page, theme);
      await shared.signIn(page, baseURL!, {
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        first: 'Deneme',
        last: 'Yönetici',
        groups: ['/ADMIN'],
      });
      await page.goto(`/news/${NEWS_ID}`);
      await page.getByRole('button', { name: 'Instagram için hazırla' }).press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Instagram için hazırla' });
      await expect(drawer.getByRole('button', { name: 'Kısa link oluştur' })).toBeEnabled();
      await expect(drawer.getByText('Uygun')).toBeVisible();
      await shared.settle(page);
      const { violations } = await new AxeBuilder({ page })
        .include('[role=dialog]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      expect(await drawer.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);

      for (const [shape, height] of [
        ['portrait', 1350],
        ['square', 1080],
      ] as const) {
        await drawer.getByLabel('Biçim').selectOption(shape);
        const saved = page.waitForEvent('download');
        await drawer.getByRole('button', { name: 'İndir: 1. görsel' }).press('Enter');
        const file = await saved;
        expect(file.suggestedFilename()).toBe(`bahar-1-1080x${height}.jpg`);
        const bytes = await readFile(await file.path());
        expect(bytes.subarray(0, 3).toString('hex')).toBe('ffd8ff');
        expect(bytes.includes('Exif')).toBe(false);
        const picture = await page.evaluate(async (base64) => {
          const image = new Image();
          image.src = `data:image/jpeg;base64,${base64}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const ctx = canvas.getContext('2d')!;
          ctx.drawImage(image, 0, 0);
          const at = (x: number, y: number) => [...ctx.getImageData(x, y, 1, 1).data];
          return {
            size: [canvas.width, canvas.height],
            corner: at(5, 5),
            middle: at(canvas.width / 2, canvas.height / 2),
          };
        }, bytes.toString('base64'));
        expect(picture.size).toEqual([1080, height]);
        // What was transparent is white; the middle of the picture is the middle of the file
        expect(Math.min(...picture.corner)).toBeGreaterThan(250);
        expect(picture.middle[0]).toBeGreaterThan(240);
        expect(picture.middle[1]).toBeLessThan(20);
      }

      await drawer.getByRole('button', { name: 'Kısa link oluştur' }).press('Enter');
      await expect(drawer.getByLabel('Kısa link')).toHaveValue(/\/bahar$/);
      expect(made).toEqual([
        {
          url: `${target}?utm_source=instagram&utm_medium=social&utm_campaign=bahar`,
          alias: 'bahar',
        },
      ]);
    });
  }
});

/** "Haberi yayınla ve e-postala" on a phone, by keyboard: the audience and its count before YK's answer. */
test.describe('Haber e-postası', () => {
  const WEB = { id: 'g-web', team: 'WEBLAB', path: '/UYELER/WEBLAB', displayName: { tr: 'Web' } };
  const email = {
    requested: true,
    audience: { teamIds: [WEB.id] },
    format: 'full',
    commercialContentAbsent: true,
  };
  const version = {
    id: 'v1',
    newsId: NEWS_ID,
    number: 1,
    state: 'in_review',
    title: 'Hackathon sonuçları',
    summary: 'Kazananlar belli oldu',
    body: '<p>Metin</p>',
    surfaces: ['ana-site'],
    submittedAt: '2026-12-04T09:00:00Z',
    email,
  };
  let core: http.Server;
  let view: Record<string, unknown>;
  let writes: { path: string; body: unknown }[];
  let answers: Record<string, [number, unknown]>;
  /** Holds the count back until it is let go. */
  let counted: Promise<void>;
  let letCount: () => void;

  test.beforeEach(async () => {
    writes = [];
    answers = {};
    counted = new Promise((resolve) => (letCount = resolve));
    view = {
      id: NEWS_ID,
      kind: 'haber',
      ownerTeamId: null,
      ownerTeam: null,
      slug: 'hackathon',
      source: 'panel',
      createdAt: '2026-12-04T09:00:00Z',
      updatedAt: '2026-12-04T09:00:00Z',
      revision: 1,
      draft: null,
      pending: version,
      live: null,
      state: 'in_review',
      pendingState: 'in_review',
      publication: 'none',
      can: { read: true, write: true, decide: true, approve: true },
    };
    const news = `/v1/news/${NEWS_ID}`;
    core = http.createServer((req, res) => {
      const path = new URL(req.url ?? '/', 'http://stand-in').pathname;
      let raw = '';
      req.on('data', (part) => (raw += part));
      req.on('end', async () => {
        const send = (status: number, body: unknown) => {
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(body));
        };
        if (req.method !== 'GET') {
          writes.push({ path, body: raw ? JSON.parse(raw) : null });
          const [status, body] = answers[path] ?? [200, view];
          return send(status, body);
        }
        if (path === `${news}/email/count`) {
          await counted;
          return send(200, {
            audience: email.audience,
            counts: { members: 42, followers: 0, total: 42 },
            skipped: { optedOut: 3 },
            format: 'full',
            sentFormat: 'full',
            alreadySent: false,
          });
        }
        const reads: Record<string, unknown> = {
          '/v1/users/me': {},
          '/v1/users/me/shell': { products: [] },
          '/v1/users/me/capabilities': {
            can: shared.APP_ALL,
            otherTeams: { can: shared.TEAM_ALL },
            noOwnerTeam: { can: shared.TEAM_ALL },
            managedTeams: [],
            news: {
              mode: 'on',
              writableTeams: [],
              reviewTeams: [],
              canApprove: true,
              canManage: true,
              canReadAll: true,
              surfaces: [{ key: 'ana-site', name: 'Ana site' }],
              email: {
                enabled: true,
                summary: false,
                yearMembers: { seasonId: SEASON_ID, label: '2026–2027' },
              },
            },
          },
          '/v1/owner-teams': [WEB],
          '/v1/news/featured': { limit: 5, items: [] },
          [news]: view,
        };
        return send(200, reads[path] ?? []);
      });
    });
    await shared.listen(core, PORT);
  });
  test.afterEach(async () => {
    letCount();
    await shared.close(core);
  });

  async function open(page: Page, baseURL: string, theme: 'dark' | 'light') {
    await page.setViewportSize({ width: 375, height: 812 });
    await shared.prefer(page, theme);
    await shared.signIn(page, baseURL, {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      first: 'Deneme',
      last: 'Yönetici',
      groups: ['/ADMIN'],
    });
    await page.goto(`/news/${NEWS_ID}`);
  }

  async function clean(page: Page, part: string) {
    await shared.settle(page);
    const { violations } = await new AxeBuilder({ page })
      .include(part)
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(wide).toBe(0);
  }

  for (const theme of ['dark', 'light'] as const) {
    test(`kitle ve kişi sayısı görünmeden e-postayla onaylanmaz (${theme})`, async ({
      page,
      baseURL,
    }) => {
      await open(page, baseURL!, theme);
      const panel = page.getByRole('region', { name: 'Karar' });
      await expect(panel).toContainText('E-posta istiyor: Web · Tam metin');
      await panel.getByRole('button', { name: 'Onayla' }).press('Enter');
      const dialog = page.getByRole('alertdialog');
      const withMail = dialog.getByRole('radio', { name: 'E-postayla yayınla' });
      const without = dialog.getByRole('radio', { name: 'Postasız yayınla' });
      const approve = dialog.getByRole('button', { name: 'Onayla' });
      await expect(dialog.getByText('Sayılıyor…')).toBeVisible();
      await expect(withMail).toBeDisabled();
      await expect(without).toBeEnabled();
      letCount();
      await expect(dialog.getByText('42 kişi (3 kişi e-posta almıyor)')).toBeVisible();
      await expect(withMail).toBeEnabled();
      await clean(page, '[role=alertdialog]');

      await approve.press('Enter');
      await expect(dialog.getByRole('alert')).toContainText('E-posta için karar ver');
      expect(writes).toEqual([]);

      await withMail.press('Space');
      await expect(withMail).toBeChecked();
      const live = { ...version, state: 'live', approval: 'approved', approvedEmail: email };
      view = {
        ...view,
        pending: null,
        pendingState: undefined,
        live,
        state: 'live',
        publication: 'live',
        can: { read: true, restrict: true, unpublish: true },
        emailSends: [
          {
            versionNumber: 1,
            state: 'pending',
            audience: email.audience,
            format: 'full',
            createdAt: '2026-12-04T10:00:00Z',
          },
        ],
      };
      await approve.press('Enter');
      await expect(page.getByText("SkyNotify'a veriliyor.")).toBeVisible();
      expect(writes).toEqual([
        {
          path: `/v1/news/${NEWS_ID}/approve`,
          body: { versionId: 'v1', email: { approved: true } },
        },
      ]);
      await clean(page, 'main');

      // Too late to take it back: SkyNotify is being asked
      answers[`/v1/news/${NEWS_ID}/restrict`] = [
        409,
        { status: 409, title: 'Conflict', code: 'news_email_sending' },
      ];
      await page.getByRole('button', { name: 'E-postayı geri çek' }).press('Enter');
      const question = page.getByRole('alertdialog');
      await question.getByRole('button', { name: 'E-postayı geri çek' }).press('Enter');
      await expect(question.getByRole('alert')).toContainText('geri çekilemez');
      expect(writes.at(-1)?.body).toEqual({ withdrawEmail: true });
      await question.getByRole('button', { name: 'Vazgeç' }).press('Enter');
      await expect(question).toBeHidden();
      await page.getByRole('button', { name: 'Yayından kaldır' }).press('Enter');
      await expect(question).toContainText("SkyNotify'a verilen e-posta durmaz.");
    });
  }

  test('sürüm değişmişken verilen onay kaydı yeniden açar', async ({ page, baseURL }) => {
    letCount();
    answers[`/v1/news/${NEWS_ID}/approve`] = [
      409,
      { status: 409, title: 'Conflict', code: 'news_version_changed' },
    ];
    await open(page, baseURL!, 'dark');
    await page
      .getByRole('region', { name: 'Karar' })
      .getByRole('button', { name: 'Onayla' })
      .click();
    const dialog = page.getByRole('alertdialog');
    await dialog.getByRole('radio', { name: 'Postasız yayınla' }).click();
    view = { ...view, pending: { ...version, id: 'v2', number: 2, title: 'Yeni sonuçlar' } };
    await dialog.getByRole('button', { name: 'Onayla' }).click();
    await expect(
      page.getByText('Bekleyen sürüm değişti. Güncel hâli yüklendi; yeniden bak.'),
    ).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Yeni sonuçlar' }).first()).toBeVisible();
    expect(writes[0].body).toEqual({ versionId: 'v1', email: { approved: false } });
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`editörde e-posta isteği (${theme})`, async ({ page, baseURL }) => {
      letCount();
      view = {
        ...view,
        draft: { ...version, state: 'draft' },
        pending: null,
        pendingState: undefined,
        state: 'draft',
        can: { read: true, write: true, submit: true },
      };
      await open(page, baseURL!, theme);
      const asks = page.getByRole('checkbox', { name: 'E-postayla da gönder' });
      await expect(asks).toBeChecked();
      await expect(page.getByText('42 kişi (3 kişi e-posta almıyor)')).toBeVisible();
      await clean(page, 'main');
      await page.getByRole('radio', { name: 'Kayıtlı herkes' }).press('Space');
      await expect.poll(() => writes.length).toBe(1);
      expect(writes[0].body).toMatchObject({
        email: { requested: true, audience: { all: true, teamIds: null } },
      });
      await page.getByRole('radio', { name: '2026–2027 yılı üyeleri' }).press('Space');
      await expect.poll(() => writes.length).toBe(2);
      expect(writes[1].body).toMatchObject({
        email: { audience: { all: false, yearMembers: true, seasonId: SEASON_ID } },
      });
      await asks.press('Space');
      await expect.poll(() => writes.length).toBe(3);
      expect(writes[2].body).toEqual({ email: null });
    });
  }
});
