import { expect, test, type Page } from '@playwright/test';
import http from 'node:http';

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
