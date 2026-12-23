import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import http from 'node:http';
import type { Refusal } from '../../src/test/competition-core';
import { scoreCore } from '../../src/test/score-core';
import {
  APP_ALL,
  close,
  commandsFit,
  decisions,
  listen,
  prefer,
  settle,
  signIn,
  standInCore,
  TEAM_ALL,
  TEAM_KEYS,
  VIEWER_ALL,
  VIEWER_KEYS,
} from './support/stand-in';

/**
 * Results from a file against a stand-in core that keeps what reaches it: the file goes through the
 * panel's server twice byte for byte, a lost answer is asked for again with the same key, a file of
 * ten thousand results is read on a phone (375) and by keyboard, with axe (WCAG 2.2 AA, dark and
 * light). Runs like questions.spec.ts.
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: 'off',
});

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/** The shell around the page is skylcn-ui's to change (questions.spec.ts). */
const SHELL = [
  { rule: 'label-content-name-mismatch', html: 'aria-label="Kulüp konsolları"' },
  { rule: 'target-size', html: '<a title="Etkinlikler"' },
];

const EVENT = {
  id: 'e1',
  name: 'CTF Gecesi',
  description: '',
  location: 'YTÜ Davutpaşa',
  ownerTeam: 'SKYSEC',
  status: 'published',
  active: true,
  capacity: 40,
  ranked: true,
  startDate: '2026-10-02T18:00:00+03:00',
  endDate: '2026-10-02T21:00:00+03:00',
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  viewer: { via: 'privileged', can: VIEWER_ALL },
};
const COMPETITION = {
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'SKYSEC',
  name: 'CTF',
  description: '',
  entrantMode: 'individual',
  teamMin: 0,
  teamMax: 0,
  status: 'closed',
  stages: [
    {
      id: 'st1',
      position: 1,
      strategy: 'manual',
      config: { tieChain: ['shared'] },
      configVersion: 1,
    },
  ],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: null,
  unpublishedChanges: false,
  seriesId: null,
  scorePresets: [],
  can: { publish: true, attachSeries: true, assignStaff: true, archive: true },
};
const NAMES = ['Abdurrahman Karaoğlu-Büyükçekmecelioğlu', 'Bora Örnek'];
const PREVIEW = {
  stageId: 'st1',
  format: 'csv',
  fileSha256: 'f',
  basedOn: 'digest-1',
  rows: 10_000,
  written: 2,
  entrants: NAMES.map((displayName, at) => ({
    entrantId: `n${at + 1}`,
    kind: 'individual',
    displayName,
    source: `${displayName[0].toLowerCase()}***@example.com`,
    rows: 1,
    points: 1500 - at * 100,
    externalRank: at + 1,
  })),
  refused: Array.from({ length: 9_997 }, (_, at) => ({
    code: at === 0 ? 'own_entrant' : 'entrant_not_found',
    source: 'x***@example.com',
    line: at + 4,
    rows: 1,
  })),
  skipped: [{ code: 'already_recorded', rows: 1 }],
  warnings: [
    { code: 'submissions_same_minute', count: 2 },
    { code: 'external_rank_unused', count: 2 },
    { code: 'entrants_missing', count: 3 },
  ],
};
const IMPORT = {
  id: 'i1',
  competitionId: 'c1',
  stageId: 'st1',
  format: 'csv',
  rows: 10_000,
  written: 2,
  live: 2,
  recordedAt: '2026-10-02T19:00:00Z',
};
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000053',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

/** Just under core's 5 MiB. */
const FILE = Buffer.from(
  'eposta;puan\n' +
    Array.from(
      { length: 10_000 },
      (_, at) => `kisi${at}@example.com;${at};${'ş'.repeat(244)}`,
    ).join('\n'),
);
const sha = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

type Received = { path: string; key?: string; form: FormData };

test.describe('Dış sonuç içe aktarma', () => {
  let core: http.Server;
  let received: Received[] = [];
  let imports: object[] = [];

  test.afterEach(async () => {
    if (core?.listening) await close(core);
  });

  async function start(
    page: Page,
    baseURL: string,
    theme: 'dark' | 'light',
    {
      reads = {},
      lose = 0,
      refusals = [],
      who = YK,
    }: {
      reads?: Parameters<typeof standInCore>[0];
      lose?: number;
      /** What the uploads are refused with, first come first served; null is answered. */
      refusals?: Array<{ status: number; code: string; reason?: string } | null>;
      who?: typeof YK;
    } = {},
  ) {
    received = [];
    imports = [];
    let left = lose;
    const refused = [...refusals];
    const rest = standInCore({
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
      },
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/events': [EVENT],
      '/v1/events/e1': EVENT,
      '/v1/events/e1/competitions': (query: URLSearchParams) =>
        query.get('lifecycle') ? [] : [COMPETITION],
      '/v1/competitions/c1': COMPETITION,
      '/v1/competitions/c1/leaderboard': {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'manual',
        rows: NAMES.map((displayName, at) => ({
          rank: null,
          entrantId: `n${at + 1}`,
          displayName,
          members: [],
          score: null,
          rawScore: null,
          entryId: null,
        })),
      },
      '/v1/competitions/c1/imports': () => imports,
      ...reads,
    });
    core = http.createServer((req, res) => {
      const path = new URL(req.url ?? '/', 'http://stand-in').pathname;
      if (path === '/v1/competitions/c1/leaderboard.csv') {
        req.resume();
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': 'attachment; filename="ctf-siralama.csv"',
        });
        return res.end('\ufeffSıra;Ad\r\n');
      }
      if (req.method !== 'POST' || !path.startsWith('/v1/competitions/c1/imports'))
        return rest.emit('request', req, res);
      const parts: Buffer[] = [];
      req.on('data', (part: Buffer) => parts.push(part));
      req.on('end', async () => {
        const form = await new Response(Buffer.concat(parts), {
          headers: { 'Content-Type': req.headers['content-type'] ?? '' },
        }).formData();
        received.push({ path, key: req.headers['idempotency-key'] as string | undefined, form });
        const refusal = refused.shift();
        if (refusal) {
          res.writeHead(refusal.status, { 'Content-Type': 'application/problem+json' });
          return res.end(JSON.stringify({ title: 'Core title', ...refusal }));
        }
        if (path.endsWith('/preview')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify(PREVIEW));
        }
        // Written, and its answer lost on the way
        imports = [IMPORT];
        if (left > 0) {
          left -= 1;
          return req.socket.destroy();
        }
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(IMPORT));
      });
    });
    await listen(core, PORT);
    await prefer(page, theme);
    await signIn(page, baseURL, who);
  }

  const sound = async (page: Page) => {
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
    await settle(page);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
    expect(
      violations.flatMap((violation) =>
        violation.nodes
          .filter(
            (node) => !SHELL.some((k) => k.rule === violation.id && node.html.includes(k.html)),
          )
          .map((node) => `${violation.id}: ${node.html.slice(0, 200)}`),
      ),
    ).toEqual([]);
  };

  /** Picks a command of the competition's "Diğer" menu by keyboard; the event has its own. */
  async function pick(page: Page, name: string) {
    await page
      .getByRole('group', { name: 'Yarışma komutları' })
      .getByRole('button', { name: 'Diğer eylemler' })
      .focus();
    await page.keyboard.press('Enter');
    const item = page.getByRole('menuitem', { name, exact: true });
    await expect(async () => {
      await page.keyboard.press('ArrowDown');
      await expect(item).toBeFocused({ timeout: 100 });
    }).toPass();
    await page.keyboard.press('Enter');
  }

  for (const theme of ['dark', 'light'] as const) {
    test(`dosya önizlenir, aynısı bir kez yazılır, ${theme}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await start(page, baseURL!, theme, { lose: 1 });
      await page.goto('/events/e1/competition');
      await expect(page.getByLabel('Bora Örnek: puan')).toBeVisible();
      await pick(page, 'Dış sonuç içe aktar…');
      const drawer = page.getByRole('dialog', { name: 'Dış sonuç içe aktar' });
      await expect(drawer.getByText('Bir yarışmayı hep aynı biçimden aktar.')).toBeVisible();
      await sound(page);
      await drawer
        .getByLabel('Sonuç dosyası')
        .setInputFiles({ name: 'sonuc.csv', mimeType: 'text/csv', buffer: FILE });
      await expect(drawer.getByText('Seçilen: sonuc.csv')).toBeVisible();
      await drawer.getByRole('button', { name: 'Önizle' }).focus();
      await page.keyboard.press('Enter');

      const write = drawer.getByRole('button', { name: 'Kalan 2 sonucu aktar' });
      await expect(write).toBeInViewport({ ratio: 1 });
      await expect(drawer.getByText(/^2 gönderim, aynı dakikada/)).toBeInViewport({ ratio: 1 });
      const refused = drawer.getByRole('region', { name: /Yazılamayanlar/ });
      await expect(refused.getByRole('listitem')).toHaveCount(50);
      await expect(refused.getByText(/Kendi sonucunu aktaramazsın/)).toBeVisible();
      await sound(page);
      // The page goes on answering: the next rows come at once, and focus is not under the bar
      const more = refused.getByRole('button', { name: /daha fazla/ });
      await more.focus();
      await page.keyboard.press('Enter');
      await expect(refused.getByRole('listitem')).toHaveCount(100);
      expect(received.map(({ path }) => path)).toEqual(['/v1/competitions/c1/imports/preview']);

      await write.focus();
      await page.keyboard.press('Enter');
      await expect(drawer.getByRole('alert')).toContainText('Yeniden denemek iki kez yazmaz.');
      await expect(write).toBeFocused();
      await expect(drawer.getByText('Henüz hiçbiri yazılmadı')).toHaveCount(0);
      await page.keyboard.press('Enter');
      await expect(drawer).toBeHidden();
      const card = page.getByRole('heading', { name: 'İçe aktarılan sonuçlar' });
      await expect(card).toBeVisible();
      await expect(page.getByText('2 satır yazıldı, bugün geçerli 2')).toBeVisible();
      await sound(page);

      expect(received).toHaveLength(3);
      for (const { form } of received) {
        const file = form.get('file') as File;
        expect(file.size).toBe(FILE.length);
        expect(sha(new Uint8Array(await file.arrayBuffer()))).toBe(sha(FILE));
        expect([form.get('format'), form.get('stageId')]).toEqual(['csv', 'st1']);
      }
      const [preview, first, again] = received;
      expect(preview.key).toBeUndefined();
      expect(first.key).toBeTruthy();
      expect(again.key).toBe(first.key);
      expect([again.form.get('basedOn'), again.form.get('skipRefused')]).toEqual([
        'digest-1',
        'true',
      ]);
    });
  }

  test('telefonda ret, altındaki düğmeyle birlikte görünür', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await start(page, baseURL!, 'dark', {
      refusals: [
        { status: 400, code: 'competition_invalid', reason: 'import_result_columns_missing' },
        null,
        { status: 409, code: 'import_changed' },
        { status: 503, code: 'unavailable' },
      ],
    });
    await page.goto('/events/e1/competition');
    await expect(page.getByLabel('Bora Örnek: puan')).toBeVisible();
    await pick(page, 'Dış sonuç içe aktar…');
    const drawer = page.getByRole('dialog', { name: 'Dış sonuç içe aktar' });
    await drawer
      .getByLabel('Sonuç dosyası')
      .setInputFiles({ name: 'sonuc.csv', mimeType: 'text/csv', buffer: Buffer.from('ad;puan') });
    const again = drawer.getByRole('button', { name: 'Önizle' });
    const why = drawer.getByRole('alert');
    await again.click();
    await expect(why).toContainText('gereken sütunlar yok');
    await expect(why).toBeInViewport({ ratio: 1 });
    await expect(again).toBeInViewport({ ratio: 1 });

    await again.click();
    await drawer.getByRole('button', { name: 'Kalan 2 sonucu aktar' }).click();
    // Changed meanwhile, and the new preview does not come: back on the form, at its end
    await expect(why).toContainText('Dosyayı yeniden önizle.');
    await expect(again).toBeFocused();
    await expect(why).toBeInViewport({ ratio: 1 });
    await expect(again).toBeInViewport({ ratio: 1 });
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`geri alınmış puan klavyeyle geri gelir, 375, ${theme}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      const revoked = {
        recordedAt: '2026-10-02T18:00:00Z',
        revokedAt: '2026-10-02T18:30:00Z',
        revokeReason: 'Yanlış satıra yazılmış; kâğıttaki sıralamayla karşılaştırılacak',
      };
      const ledger = scoreCore(
        NAMES.map((displayName, at) => ({ entrantId: `n${at + 1}`, displayName })),
        [
          { id: 'x1', entrantId: 'n1', points: 1500, ...revoked },
          { id: 'x2', entrantId: 'n2', points: 1400, ...revoked },
        ],
      );
      await start(page, baseURL!, theme, {
        reads: {
          '/v1/competition-strategies': [
            { key: 'manual', title: 'Elle puan', presets: [], configSchema: {} },
            { key: 'problems', title: 'Sorular', presets: [], configSchema: {} },
          ],
          '/v1/competitions/c1/leaderboard': ledger.leaderboard,
          '/v1/competitions/c1/entries': ledger.entries,
        },
      });
      await page.route(
        (url) => /\/v1\/competitions\/c1\/entries\/x\d\/restore$/.test(url.pathname),
        (route) => {
          const id = new URL(route.request().url()).pathname.split('/').at(-2)!;
          try {
            const json = ledger.restore(id, route.request().postDataJSON());
            return route.fulfill({ status: 201, json });
          } catch (err) {
            const refusal = err as Refusal;
            return route.fulfill({
              status: refusal.status,
              contentType: 'application/problem+json',
              json: { type: 'about:blank', title: 'Refused', ...refusal },
            });
          }
        },
      );
      await page.goto('/events/e1/competition');
      await pick(page, 'Geçmiş');
      const first = page.getByRole('button', { name: `${NAMES[0]}, 1.500 puan: geri getir` });
      await expect(first).toBeVisible();
      await sound(page);

      await first.focus();
      await page.keyboard.press('Enter');
      const question = page.getByRole('alertdialog', { name: /1\.500 puan geri getirilsin mi\?$/ });
      await question.getByLabel('Neden').focus();
      await page.keyboard.type('Kâğıtla aynı');
      await sound(page);
      const send = question.getByRole('button', { name: 'Geri getir' });
      await send.focus();
      await page.keyboard.press('Enter');
      await expect(question).toBeHidden();
      await expect(first).toHaveCount(0);
      await expect(page.getByLabel(`${NAMES[0]}: puan`)).toHaveValue('1500');

      // Another organizer wrote one meanwhile: said, and left as it is
      await page.getByRole('button', { name: `${NAMES[1]}, 1.400 puan: geri getir` }).focus();
      await page.keyboard.press('Enter');
      const second = page.getByRole('alertdialog', { name: /1\.400 puan geri getirilsin mi\?$/ });
      await second.getByLabel('Neden').fill('Kâğıtla aynı');
      ledger.score('n2', 1450);
      await second.getByRole('button', { name: 'Geri getir' }).click();
      await expect(second.getByRole('alert')).toContainText('Bu arada 1.450 puan yazılmış');
      await expect(second.getByRole('alert')).toBeInViewport({ ratio: 1 });
      await sound(page);
      await page.keyboard.press('Escape');
      await expect(second).toBeHidden();
      await expect(page.getByLabel(`${NAMES[1]}: puan`)).toHaveValue('1450');
    });
  }

  test('yalnız okuyan sıralamayı e-postasız indirir', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const read = { publish: false, attachSeries: false, assignStaff: false, archive: false };
    const event = {
      ...EVENT,
      viewer: { via: 'team', can: decisions(VIEWER_KEYS, ['competition.read']) },
    };
    const competition = { ...COMPETITION, can: read };
    await start(page, baseURL!, 'dark', {
      who: { ...YK, groups: ['/UYELER/DK'] },
      reads: {
        '/v1/users/me/capabilities': {
          can: {},
          otherTeams: { can: decisions(TEAM_KEYS, []) },
          noOwnerTeam: { can: decisions(TEAM_KEYS, []) },
        },
        '/v1/events': [event],
        '/v1/events/e1': event,
        '/v1/events/e1/competitions': (query: URLSearchParams) =>
          query.get('lifecycle') ? [] : [competition],
        '/v1/competitions/c1': competition,
      },
    });
    await page.goto('/events/e1/competition');
    const bar = page.getByRole('group', { name: 'Yarışma komutları' });
    const save = bar.getByRole('button', { name: 'CSV indir', exact: true });
    await expect(save).toBeVisible();
    await expect(bar.getByRole('button', { name: 'E-postalarla indir' })).toHaveCount(0);
    await expect(bar.getByRole('button', { name: 'Diğer eylemler' })).toHaveCount(0);
    await commandsFit(page);
    const [file] = await Promise.all([page.waitForEvent('download'), save.click()]);
    expect(file.suggestedFilename()).toBe('ctf-siralama.csv');
  });
});
