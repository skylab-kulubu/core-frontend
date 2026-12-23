import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import http from 'node:http';
import { APP_ALL, TEAM_ALL, close, listen, prefer, settle, signIn } from './support/stand-in';

/**
 * "Yarışma kopyala…" on a phone, with the keyboard, in both themes: axe on each step, nothing
 * wider than the screen, and the copy's request. Run like a11y.spec.ts, against a stand-in core.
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

const event = (id: string, name: string) => ({
  id,
  name,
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
});
const competition = (id: string, eventId: string, name: string, status: string) => ({
  id,
  eventId,
  ownerTeam: 'WEBLAB',
  name,
  description: '',
  entrantMode: 'individual',
  status,
  stages: [],
  createdAt: '',
  updatedAt: '',
});

const HERE = 'eeeeeeee-0000-4000-8000-000000000001';
const THERE = 'eeeeeeee-0000-4000-8000-000000000002';
const LONG = 'Algoritma ve Veri Yapıları Haftalık Kodlama Yarışması, İkinci Hafta';

const reads: Record<string, unknown> = {
  '/v1/users/me/capabilities': {
    can: APP_ALL,
    otherTeams: { can: TEAM_ALL },
    noOwnerTeam: { can: TEAM_ALL },
    managedTeams: [],
    features: { competitionCopy: true },
  },
  '/v1/users/me': {},
  '/v1/users/me/shell': { products: [] },
  '/v1/events': [event(HERE, 'Hafta 3'), event(THERE, LONG)],
  [`/v1/events/${HERE}`]: event(HERE, 'Hafta 3'),
  [`/v1/events/${THERE}/competitions`]: [
    competition('k1', THERE, LONG, 'closed'),
    competition('k2', THERE, 'Takım yarışı', 'cancelled'),
  ],
};

let core: http.Server;
let sent: Record<string, unknown>[];

test.beforeEach(async () => {
  sent = [];
  core = http.createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://stand-in').pathname;
    let text = '';
    req.on('data', (part) => (text += part));
    req.on('end', () => {
      const copy = req.method === 'POST' && path === `/v1/events/${HERE}/competitions/copy`;
      if (copy) sent.push(JSON.parse(text) as Record<string, unknown>);
      const status = copy ? 201 : req.method === 'GET' ? 200 : 404;
      res.writeHead(status, { 'Content-Type': 'application/json' });
      if (status >= 400) return res.end(JSON.stringify({ status }));
      res.end(
        JSON.stringify(copy ? competition('yeni', HERE, 'Hafta 3', 'draft') : (reads[path] ?? [])),
      );
    });
  });
  await listen(core, PORT);
});

test.afterEach(async () => {
  await close(core);
});

for (const theme of ['dark', 'light'] as const) {
  test(`yarışma kopyala, telefonda ve klavyeyle (${theme})`, async ({ page, baseURL }) => {
    await prefer(page, theme);
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      first: 'Deneme',
      last: 'Yönetici',
      groups: ['/ADMIN'],
    });
    await page.goto(`/events/${HERE}/competition`);
    const drawer = page.getByRole('dialog', { name: 'Yarışma kopyala' });
    const check = async () => {
      await settle(page);
      const { violations } = await new AxeBuilder({ page })
        .include('[role=dialog]')
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
        .analyze();
      expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      expect(await drawer.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
    };

    await page.getByRole('button', { name: 'Yarışma kopyala…' }).press('Enter');
    await expect(drawer.getByRole('button', { name: LONG })).toBeVisible();
    await check();
    await expect(drawer.getByRole('searchbox', { name: 'Etkinlik ara' })).toBeFocused();
    await drawer.getByRole('button', { name: LONG }).press('Enter');
    await expect(drawer.getByRole('radio').first()).toBeFocused();
    await page.keyboard.press('Space');
    await check();
    await drawer.getByRole('button', { name: 'Kopyala', exact: true }).press('Enter');

    await expect(
      page.getByRole('heading', { name: 'Hafta 3', level: 2, exact: true }),
    ).toBeVisible();
    await expect(drawer).toBeHidden();
    expect(sent).toEqual([{ id: expect.any(String), sourceCompetitionId: 'k1' }]);
  });
}
