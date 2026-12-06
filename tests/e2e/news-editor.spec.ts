import { expect, test, type Page } from '@playwright/test';
import http from 'node:http';

/**
 * The haber editor against a stand-in core on another origin, as the panel meets the real one:
 * the browser asks the API's CORS rule before every write that names a revision (`If-Match`),
 * so this sees what a jsdom test cannot. Runs only with the stand-in's port, and with
 * `next dev` started with `NEXT_PUBLIC_API_URL=http://127.0.0.1:<port>`:
 *
 *   E2E_NEWS_API_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/news-editor.spec.ts --project=chromium
 *
 * `PW_CHROMIUM_PATH` points at a browser when the installed one is not Playwright's own.
 */
const PORT = Number(process.env.E2E_NEWS_API_PORT ?? 0);
test.skip(!PORT, 'E2E_NEWS_API_PORT ile açılan next dev gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  // Its own browser has no recorder beside it
  video: process.env.PW_CHROMIUM_PATH ? 'off' : 'retain-on-failure',
});

/** The edge's list (cors-pub) as production answers it on 2026-12-04, If-Match not yet in it. */
const PRODUCTION_HEADERS = [
  'Authorization',
  'Content-Type',
  'Accept',
  'Origin',
  'X-CMS-Client-Id',
  'X-Guest-Upload-Session',
  'X-Requested-With',
  'X-SignalR-User-Agent',
  'Idempotency-Key',
];

const TEAM = {
  id: 'g-airlab',
  code: 'AIRLAB',
  path: '/UYELER/ARGE/AIRLAB',
  displayName: { tr: 'Yapay Zekâ' },
};
const NEWS_ID = '11111111-2222-3333-4444-555555555555';

type Seen = {
  preflights: { method: string; path: string; headers: string }[];
  writes: { method: string; path: string; ifMatch?: string; body: unknown }[];
};

/** A stand-in core: its own CORS rule, and a News that keeps its revision. */
function standIn(allowHeaders: string[], origin: string, seen: Seen) {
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
        '/v1/users/me/managed-groups',
      ].includes(path)
    )
      return [];
    if (path === `/v1/news/${NEWS_ID}` && method === 'GET') return view();
    return undefined;
  };
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    const cors: Record<string, string> =
      req.headers.origin === origin
        ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' }
        : {};
    if (req.method === 'OPTIONS') {
      seen.preflights.push({
        method: String(req.headers['access-control-request-method'] ?? ''),
        path: url.pathname,
        headers: String(req.headers['access-control-request-headers'] ?? ''),
      });
      res.writeHead(200, {
        ...cors,
        'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,HEAD,OPTIONS',
        'Access-Control-Allow-Headers': allowHeaders.join(','),
      });
      res.end();
      return;
    }
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const send = (status: number, body: unknown) => {
        res.writeHead(status, {
          ...cors,
          'Content-Type': 'application/json',
          ETag: `"${revision}"`,
        });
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
        if (ifMatch !== `"${revision}"`) {
          return send(412, { status: 412, code: 'news_version_conflict' });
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
async function signIn(page: Page, baseURL: string) {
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
    { name: 'auth_token', value: token, domain, path: '/' },
    { name: 'session_auth_time', value: String(now), domain, path: '/' },
  ]);
  // No page.route here: with interception on, Playwright answers the CORS preflights itself,
  // and the edge's rule would go untested. /api/auth/token hands back the cookie's token.
}

async function withStandIn(
  allowHeaders: string[],
  baseURL: string,
  run: (seen: Seen) => Promise<void>,
) {
  const seen: Seen = { preflights: [], writes: [] };
  const server = standIn(allowHeaders, new URL(baseURL).origin, seen);
  // A port still held (a stand-in left open) fails at once instead of waiting out the test
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve());
  });
  try {
    await run(seen);
  } finally {
    // The page keeps its connections to the stand-in open (keep-alive, an autosave retrying):
    // close stops taking new ones and waits for those, so they are cut first
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test.describe('Haber editörü, ayrı kökendeki core ile', () => {
  test.describe.configure({ mode: 'serial' });

  test('If-Match izinliyken: taslak kaydedilir ve sürümüyle onaya sunulur', async ({
    page,
    baseURL,
  }) => {
    await withStandIn([...PRODUCTION_HEADERS, 'If-Match'], baseURL!, async (seen) => {
      await signIn(page, baseURL!);
      await page.goto('/news/new');
      await page.getByRole('textbox', { name: 'Başlık', exact: true }).fill('Atölyeden notlar');
      await expect.poll(() => seen.writes.filter((w) => w.path === '/v1/news').length).toBe(1);
      await page.getByRole('textbox', { name: 'Özet', exact: true }).fill('Kısa özet');
      await page.getByRole('textbox', { name: 'İçerik' }).click();
      await page.keyboard.type('Gövde metni');
      await expect
        .poll(() => seen.writes.filter((w) => w.method === 'PATCH').map((w) => w.ifMatch))
        .toContain('"1"');
      // The browser asked the edge before naming the revision
      expect(seen.preflights).toContainEqual(
        expect.objectContaining({ method: 'PATCH', headers: expect.stringContaining('if-match') }),
      );
      await expect(page.getByText('Kaydedildi')).toBeVisible();
      const patches = seen.writes.filter((w) => w.method === 'PATCH');
      const revision = patches.length + 1;
      await page.getByRole('button', { name: 'Onaya sun' }).click();
      await expect(page.getByText('Onaya sunuldu')).toBeVisible();
      const submit = seen.writes.find((w) => w.path.endsWith('/submit'));
      expect(submit?.ifMatch).toBe(`"${revision}"`);
    });
  });

  test('bugünkü üretim listesiyle (If-Match yok): tarayıcı yazmayı keser, panel söyler', async ({
    page,
    baseURL,
  }) => {
    await withStandIn(PRODUCTION_HEADERS, baseURL!, async (seen) => {
      await signIn(page, baseURL!);
      await page.goto('/news/new');
      await page.getByRole('textbox', { name: 'Başlık', exact: true }).fill('Atölyeden notlar');
      // The first write names no revision: it passes
      await expect.poll(() => seen.writes.filter((w) => w.path === '/v1/news').length).toBe(1);
      await page.getByRole('textbox', { name: 'Özet', exact: true }).fill('Kısa özet');
      await expect
        .poll(() => seen.preflights.filter((p) => p.method === 'PATCH').length)
        .toBeGreaterThan(0);
      await expect(page.getByText(/Sunucuya ulaşılamadı/).first()).toBeVisible();
      expect(seen.writes.filter((w) => w.method === 'PATCH')).toHaveLength(0);
    });
  });
});
