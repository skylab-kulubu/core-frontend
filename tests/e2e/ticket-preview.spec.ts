import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import http from 'node:http';
import { APP_ALL, TEAM_ALL, close, listen, prefer, settle, signIn } from './support/stand-in';

/**
 * "Örnek bileti gör" on a phone, in both themes, through the panel's own server: core's wait on a
 * 503 (its `Retry-After` header) reaches the reader, then the PDF opens in a tab. Run like
 * a11y.spec.ts, against a stand-in core.
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  viewport: { width: 375, height: 812 },
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: 'off',
});

const ID = 'eeeeeeee-0000-4000-8000-000000000001';
const event = {
  id: ID,
  name: 'Hafta 3',
  description: '',
  location: 'YTÜ',
  ownerTeam: 'WEBLAB',
  capacity: 0,
  active: true,
  ranked: false,
  status: 'published',
  startDate: '2026-12-12T18:00:00+03:00',
  createdAt: '',
  updatedAt: '',
};
const reads: Record<string, unknown> = {
  '/v1/users/me/capabilities': {
    can: APP_ALL,
    otherTeams: { can: TEAM_ALL },
    noOwnerTeam: { can: TEAM_ALL },
    managedTeams: [],
  },
  '/v1/users/me': {},
  '/v1/users/me/shell': { products: [] },
  '/v1/events': [event],
  [`/v1/events/${ID}`]: event,
  '/v1/event-themes': [{ key: 'kurumsal', name: 'SKY LAB (Kurumsal)' }],
};

let core: http.Server;
let asked: number;

test.beforeEach(async () => {
  asked = 0;
  core = http.createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://stand-in').pathname;
    if (req.method === 'POST' && path === `/v1/events/${ID}/ticket-preview`) {
      asked += 1;
      if (asked === 1) {
        res.writeHead(503, { 'Content-Type': 'application/problem+json', 'Retry-After': '30' });
        return res.end(JSON.stringify({ status: 503, code: 'ticket_pdf_unavailable' }));
      }
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'inline; filename="ornek-bilet-hafta-3.pdf"',
      });
      return res.end('%PDF-1.4\n%%EOF\n');
    }
    const status = req.method === 'GET' ? 200 : 404;
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(status === 200 ? (reads[path] ?? []) : { status }));
  });
  await listen(core, PORT);
});

test.afterEach(async () => {
  await close(core);
});

for (const theme of ['dark', 'light'] as const) {
  test(`örnek bilet, telefonda (${theme})`, async ({ page, baseURL }) => {
    await prefer(page, theme);
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      first: 'Deneme',
      last: 'Yönetici',
      groups: ['/ADMIN'],
    });
    await page.goto(`/events/${ID}/settings/appearance`);
    const button = page.getByRole('button', { name: 'Örnek bileti gör' });
    const check = async () => {
      await settle(page);
      const { violations } = await new AxeBuilder({ page })
        .include('#tema')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
      ).toBe(0);
    };

    await button.click();
    await expect(page.getByText('Bilet şu an çizilemiyor; 30 saniye sonra dene.')).toBeVisible();
    await check();

    const tab = page.waitForEvent('popup');
    await button.click();
    await tab;
    await expect(button).toBeEnabled();
    expect(asked).toBe(2);

    await page.getByRole('textbox', { name: 'Vurgu rengi', exact: true }).fill('#112233');
    await expect(button).toBeDisabled();
    await expect(page.getByText('Önce kaydet: örnek, kayıtlı hâliyle çizilir.')).toBeVisible();
    await check();
  });
}
