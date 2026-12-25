import { expect, test } from '@playwright/test';
import http from 'node:http';
import { close, listen, signIn, standInCore } from './support/stand-in';

/**
 * A product module's calls in a real browser: the page calls the product only through the panel's
 * own server, which trades the session's token at Keycloak for one meant for that product; neither
 * token reaches the browser. One stand-in on E2E_PRODUCT_PORT plays Keycloak's token endpoint and
 * SkyNotify; the panel runs with OAUTH2_ISSUER, OAUTH2_CLIENT_ID and SKYNOTIFY_API_URL pointing at
 * it (.github/workflows/e2e.yml).
 */
const CORE_PORT = Number(process.env.E2E_CORE_PORT ?? 0);
const PORT = Number(process.env.E2E_PRODUCT_PORT ?? 0);
test.skip(!CORE_PORT || !PORT, 'E2E_CORE_PORT ve E2E_PRODUCT_PORT gerekir');

const PERSON = 'aaaaaaaa-0000-4000-8000-000000000003';
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

const SEND = 'bbbbbbbb-0000-4000-8000-000000000001';
const CSV_START = '\uFEFFTarih;Şablon\r\n';
/** Over 8 MiB: more than a call to a product may send. */
const CSV_REST = '23.12.2026;Bülten\r\n'.repeat(500_000);

type Call = { path: string; authorization?: string; body: string };

function standInProduct(calls: Call[], keycloakKnowsTheScope: () => boolean) {
  const now = Math.floor(Date.now() / 1000);
  const claims = { sub: PERSON, aud: 'skynotify', azp: 'admin', exp: now + 300 };
  const token = `${b64({ alg: 'none' })}.${b64(claims)}.product`;
  let finishFile: (() => void) | undefined;
  const server = http.createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://stand-in').pathname;
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      calls.push({ path, authorization: req.headers.authorization, body });
      const send = (status: number, value: unknown) => {
        res.writeHead(status, {
          'Content-Type': 'application/json',
          'X-Total-Count': '7',
          'Set-Cookie': 'product=1',
        });
        res.end(JSON.stringify(value));
      };
      if (path === '/realms/e2e/protocol/openid-connect/token') {
        if (!keycloakKnowsTheScope()) return send(400, { error: 'invalid_request' });
        return send(200, { access_token: token, expires_in: 300, id_token: 'the.id.token' });
      }
      if (path === '/notify/v1/mail_tasks') return send(200, [{ id: 't1' }]);
      const startFile = () => {
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="gonderimler-20261223-1504.csv"',
        });
        res.write(CSV_START);
      };
      if (path === '/notify/v1/mail_tasks.csv') {
        startFile();
        // The rest goes once the page, which has read the start, asks for something else
        finishFile = () => res.end(CSV_REST);
        return;
      }
      if (path === '/notify/v1/mail_tasks/summary') {
        finishFile?.();
        return send(200, {});
      }
      if (path === '/notify/v1/suppressions.csv') {
        startFile();
        // As SkyNotify does when it cannot read a later page
        setTimeout(() => res.destroy(), 100);
        return;
      }
      if (path === `/notify/v1/mail_tasks/${SEND}/recipients.csv`) {
        res.writeHead(429, { 'Content-Type': 'application/problem+json', 'Retry-After': '10' });
        return res.end(JSON.stringify({ status: 429, code: 'csv.download_limit' }));
      }
      return send(404, { status: 404 });
    });
  });
  return { server, token };
}

test.describe('Ürün modülünün çağrıları', () => {
  test.describe.configure({ mode: 'serial' });

  for (const known of [true, false]) {
    test(
      known
        ? 'ürüne yalnız onun için alınmış token gider, tarayıcı token görmez'
        : 'Keycloak token vermezse yalnız modüle ulaşılamaz',
      async ({ page, baseURL }) => {
        const calls: Call[] = [];
        const core = standInCore({});
        const { server, token } = standInProduct(calls, () => known);
        await listen(core, CORE_PORT);
        await listen(server, PORT);
        try {
          await signIn(page, baseURL!, {
            id: PERSON,
            first: 'Deneme',
            last: known ? 'Üye' : 'Kişi',
            groups: [],
          });
          const direct: string[] = [];
          page.on('request', (request) => {
            if (new URL(request.url()).port === String(PORT)) direct.push(request.url());
          });
          await page.goto('/login?error=access_denied');
          const answers = await page.evaluate(async () => {
            const ask = async (url: string) => {
              const response = await fetch(url, { headers: { 'X-Admin-Request': '1' } });
              return {
                status: response.status,
                headers: JSON.stringify([...response.headers]),
                total: response.headers.get('x-total-count'),
                body: await response.text(),
              };
            };
            return {
              sends: await ask('/api/bff/skynotify/v1/mail_tasks?_start=0&_end=20'),
              inbox: await ask('/api/bff/skynotify/v1/me/inbox'),
              core: await ask('/api/bff/core/v1/events'),
              cookies: document.cookie,
            };
          });

          expect(answers.core.status).toBe(200);
          expect(answers.inbox.status).toBe(404);
          expect(direct).toEqual([]);
          const product = calls.filter((call) => call.path.startsWith('/notify/'));
          if (known) {
            expect(answers.sends).toMatchObject({ status: 200, total: '7', body: '[{"id":"t1"}]' });
            expect(product.map((call) => call.authorization)).toEqual([`Bearer ${token}`]);
            const asked = new URLSearchParams(calls[0].body);
            expect(asked.get('audience')).toBe('skynotify');
            expect(asked.get('scope')).toContain('admin-panel-skynotify-audience');
          } else {
            expect(answers.sends.status).toBe(503);
            expect(JSON.parse(answers.sends.body).code).toBe('module_unreachable');
            expect(product).toEqual([]);
          }
          const seen = JSON.stringify(answers);
          expect(seen).not.toContain(token);
          expect(seen).not.toContain('the.id.token');
          expect(seen).not.toContain('auth_token');
          expect(await page.context().cookies()).not.toContainEqual(
            expect.objectContaining({ name: 'product' }),
          );
        } finally {
          await close(server);
          await close(core);
        }
      },
    );
  }

  test('CSV dosyası beklemeden akar, yarıda kesilen dosya tarayıcıda da hatadır', async ({
    page,
    baseURL,
  }) => {
    const core = standInCore({});
    const { server } = standInProduct([], () => true);
    await listen(core, CORE_PORT);
    await listen(server, PORT);
    try {
      await signIn(page, baseURL!, { id: PERSON, first: 'Deneme', last: 'Üye', groups: [] });
      await page.goto('/login?error=access_denied');
      const seen = await page.evaluate(async (send) => {
        const ask = (path: string) =>
          fetch(`/api/bff/skynotify/v1/${path}`, { headers: { 'X-Admin-Request': '1' } });

        const file = await ask('mail_tasks.csv?kind=bulk%2Csingle');
        const reader = file.body!.getReader();
        const start = (await reader.read()).value!;
        // Only now does the product write the rest: a server that held the file would hang here
        await ask('mail_tasks/summary');
        let size = start.byteLength;
        for (let read = await reader.read(); !read.done; read = await reader.read()) {
          size += read.value.byteLength;
        }

        const cut = await ask('suppressions.csv');
        const limit = await ask(`mail_tasks/${send}/recipients.csv`);
        return {
          status: file.status,
          type: file.headers.get('content-type'),
          name: file.headers.get('content-disposition'),
          firstBytes: [...start.slice(0, 3)],
          size,
          cut: await cut.blob().then(
            () => 'whole',
            (error: Error) => error.name,
          ),
          limit: {
            status: limit.status,
            retryAfter: limit.headers.get('retry-after'),
            code: (await limit.json()).code,
          },
        };
      }, SEND);
      expect(seen).toEqual({
        status: 200,
        type: 'text/csv; charset=utf-8',
        name: 'attachment; filename="gonderimler-20261223-1504.csv"',
        firstBytes: [0xef, 0xbb, 0xbf],
        size: Buffer.byteLength(CSV_START + CSV_REST),
        cut: 'TypeError',
        limit: { status: 429, retryAfter: '10', code: 'csv.download_limit' },
      });
    } finally {
      await close(server);
      await close(core);
    }
  });
});
