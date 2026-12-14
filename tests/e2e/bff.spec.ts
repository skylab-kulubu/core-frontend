import { expect, test, type Page } from '@playwright/test';
import http from 'node:http';

/**
 * The panel as a BFF (ADR-0058) in a real browser: the page calls core only through the panel's
 * own server (`/api/bff/core`), which adds the session's token; the token never reaches the
 * browser; and another site cannot make the browser call core through the panel. A stand-in core
 * listens on E2E_CORE_PORT and the panel is built with `NEXT_PUBLIC_API_URL` pointing at it;
 * another stand-in on E2E_OTHER_SITE_PORT plays a page of another site (127.0.0.1 is not the
 * same site as localhost):
 *
 *   E2E_CORE_PORT=48701 E2E_OTHER_SITE_PORT=48703 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/bff.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
const OTHER_SITE_PORT = Number(process.env.E2E_OTHER_SITE_PORT ?? 0);
test.skip(!PORT || !OTHER_SITE_PORT, 'E2E_CORE_PORT ve E2E_OTHER_SITE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: process.env.PW_CHROMIUM_PATH ? 'off' : 'retain-on-failure',
});

type CoreCall = { method: string; path: string; authorization?: string };

/** A stand-in core that answers the news page's reads and a link's creation, and records calls. */
function standInCore(calls: CoreCall[]) {
  const team = {
    id: 'g-airlab',
    code: 'AIRLAB',
    path: '/UYELER/ARGE/AIRLAB',
    displayName: { tr: 'Yapay Zekâ' },
  };
  const reads: Record<string, unknown> = {
    '/v1/users/me/capabilities': {
      managedTeams: [team],
      news: {
        mode: 'on',
        writableTeams: [{ ...team, basis: 'leader' }],
        reviewTeams: [team],
        canApprove: false,
        canManage: false,
        canReadAll: false,
        surfaces: [{ key: 'ana-site', name: 'Ana site' }],
      },
    },
    '/v1/users/me': {},
    '/v1/door/events': [],
    '/v1/events': [],
    '/v1/seasons': [],
    '/v1/teams': [],
    '/v1/owner-teams': [],
    '/v1/users/me/managed-groups': [],
    '/v1/urls': [],
  };
  return http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://stand-in');
    calls.push({
      method: req.method ?? 'GET',
      path: url.pathname,
      authorization: req.headers.authorization,
    });
    req.resume();
    req.on('end', () => {
      const send = (status: number, body: unknown) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(body));
      };
      if (req.method === 'POST' && url.pathname === '/v1/urls') return send(201, { id: 'u1' });
      const body = req.method === 'GET' ? reads[url.pathname] : undefined;
      return body === undefined ? send(404, { status: 404 }) : send(200, body);
    });
  });
}

/** A page of another site that tries to make the browser write through the panel. */
function otherSite(panel: string) {
  const target = `${panel}/api/bff/core/v1/urls`;
  const page = `<!doctype html><meta charset="utf-8"><title>başka site</title>
<form id="f" method="POST" action="${target}" enctype="text/plain">
  <input name='{"url":"https://evil.test","x":"' value='"}'>
</form>
<script>
  window.tryFetch = (headers) =>
    fetch(${JSON.stringify(target)}, {
      method: 'POST',
      credentials: 'include',
      headers,
      body: JSON.stringify({ url: 'https://evil.test' }),
    }).then((r) => 'answered ' + r.status, () => 'blocked');
  window.tryNoCors = () =>
    fetch(${JSON.stringify(target)}, {
      method: 'POST',
      mode: 'no-cors',
      credentials: 'include',
      headers: { 'Content-Type': 'text/plain' },
      body: '{"url":"https://evil.test"}',
    }).then(() => 'sent', () => 'blocked');
</script>`;
  return http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page);
  });
}

async function listen(server: http.Server, port: number) {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });
}

async function close(server: http.Server) {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
}

const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

/** A Leader's session, as the callback leaves it: httpOnly cookies the page cannot read. */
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

test.describe('Panel BFF', () => {
  test.describe.configure({ mode: 'serial' });

  let calls: CoreCall[] = [];
  let core: http.Server;

  test.beforeEach(async () => {
    calls = [];
    core = standInCore(calls);
    await listen(core, PORT);
  });

  test.afterEach(async () => {
    await close(core);
  });

  test('token tarayıcıya hiç ulaşmaz; core çağrıları panelin sunucusundan token’la gider', async ({
    page,
    baseURL,
  }) => {
    const token = await signIn(page, baseURL!);
    const own = new URL(baseURL!).origin;
    const browserCalls: { url: string; headers: Record<string, string> }[] = [];
    const bodies: Promise<string>[] = [];
    page.on('request', (request) =>
      browserCalls.push({ url: request.url(), headers: request.headers() }),
    );
    page.on('response', (response) => {
      if (response.url().startsWith(own) && response.request().method() !== 'HEAD') {
        bodies.push(response.text().catch(() => ''));
      }
    });

    await page.goto('/news/new');
    await expect(page.getByRole('textbox', { name: 'Başlık', exact: true })).toBeVisible();
    await expect.poll(() => calls.some((c) => c.path === '/v1/users/me/capabilities')).toBe(true);

    // core saw the session's token on every call, put there by the panel's server
    for (const call of calls) expect(call.authorization).toBe(`Bearer ${token}`);
    // The browser called only the panel: its core calls under /api/bff/core with the BFF header
    expect(browserCalls.filter((c) => new URL(c.url).port === String(PORT))).toEqual([]);
    expect(browserCalls.filter((c) => c.headers.authorization !== undefined)).toEqual([]);
    const bff = browserCalls.filter((c) => c.url.startsWith(`${own}/api/bff/core/`));
    expect(bff.length).toBeGreaterThan(0);
    for (const c of bff) expect(c.headers['x-admin-request']).toBe('1');
    expect(browserCalls.filter((c) => c.url.includes('/api/auth/token'))).toEqual([]);
    // No page, script or answer the browser got carries the token
    for (const body of await Promise.all(bodies)) expect(body).not.toContain(token);
    // And the page's script cannot read the session cookies
    expect(await page.evaluate(() => document.cookie)).not.toContain('auth_token');
  });

  test('panelin kendi sayfası yazabilir', async ({ page, baseURL }) => {
    const token = await signIn(page, baseURL!);
    await page.goto('/news/new');
    const status = await page.evaluate(async () => {
      const response = await fetch('/api/bff/core/v1/urls', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Request': '1' },
        body: JSON.stringify({ url: 'https://example.test' }),
      });
      return response.status;
    });
    expect(status).toBe(201);
    expect(calls).toContainEqual({
      method: 'POST',
      path: '/v1/urls',
      authorization: `Bearer ${token}`,
    });
  });

  test('başka bir site tarayıcıya panel üzerinden yazdıramaz', async ({ page, baseURL }) => {
    await signIn(page, baseURL!);
    const site = otherSite(new URL(baseURL!).origin);
    await listen(site, OTHER_SITE_PORT);
    try {
      await page.goto(`http://127.0.0.1:${OTHER_SITE_PORT}/`);
      // With the BFF's header the browser asks first (CORS preflight); the panel answers no CORS
      expect(
        await page.evaluate(() =>
          (
            window as unknown as { tryFetch: (h: Record<string, string>) => Promise<string> }
          ).tryFetch({ 'Content-Type': 'application/json', 'X-Admin-Request': '1' }),
        ),
      ).toBe('blocked');
      // Without it the request goes out, and the panel refuses it before reading the session
      await page.evaluate(() =>
        (window as unknown as { tryNoCors: () => Promise<string> }).tryNoCors(),
      );
      // A form posted from there is refused too (Sec-Fetch-Site: cross-site)
      const refused = page.waitForResponse((r) => r.url().endsWith('/api/bff/core/v1/urls'));
      await page.evaluate(() => (document.getElementById('f') as HTMLFormElement).submit());
      expect((await refused).status()).toBe(403);
      expect(calls.filter((c) => c.method !== 'GET')).toEqual([]);
    } finally {
      await close(site);
    }
  });

  test('adres çubuğundan ya da başlıksız istekle core okunamaz', async ({
    page,
    baseURL,
    request,
  }) => {
    await signIn(page, baseURL!);
    // A typed address or a link: Sec-Fetch-Site none, no BFF header
    const typed = await page.goto('/api/bff/core/v1/users/me');
    expect(typed?.status()).toBe(403);
    // Without a session the server answers 401 and calls nothing
    const anonymous = await request.get('/api/bff/core/v1/users/me', {
      headers: { 'X-Admin-Request': '1' },
    });
    expect(anonymous.status()).toBe(401);
    expect(calls).toEqual([]);
  });

  test('token veren eski uç yok', async ({ page, baseURL }) => {
    const token = await signIn(page, baseURL!);
    await page.goto('/news/new');
    const answer = await page.evaluate(async () => {
      const response = await fetch('/api/auth/token', { cache: 'no-store' });
      return {
        status: response.status,
        type: response.headers.get('content-type'),
        cache: response.headers.get('cache-control'),
        body: await response.text(),
      };
    });
    // A plain 404 problem, not the panel's not-found page with 200
    expect(answer.status).toBe(404);
    expect(answer.type).toBe('application/problem+json');
    expect(answer.cache).toContain('no-store');
    expect(answer.body).not.toContain(token);
  });
});
