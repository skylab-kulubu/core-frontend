import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import type { Competition } from '../../src/lib/api/competitions';
import { competitionCore, type Refusal } from '../../src/test/competition-core';
import {
  APP_ALL,
  close,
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
 * Who sees a Competition's table, against a stand-in core: the organizer lets everyone see it until
 * a moment, then shows what that keeps back, on a phone (375) by keyboard with axe (WCAG 2.2 AA,
 * dark and light); a member who is only its staff may too, a DK member only reads how it stands.
 * Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/table-visibility.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  timezoneId: 'Europe/Istanbul',
  permissions: ['clipboard-read', 'clipboard-write'],
  video: 'off',
});

const WCAG_22_AA = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/** skylcn-ui's console switcher and narrow rail, as a11y.spec.ts KNOWN explains them. */
const SHELL = [
  { rule: 'label-content-name-mismatch', html: 'aria-label="Kulüp konsolları"' },
  { rule: 'target-size', html: '<a title="Etkinlikler"' },
];

const EVENT = {
  id: 'e1',
  name: 'Algoritma Gecesi',
  description: '',
  location: 'YTÜ Davutpaşa',
  ownerTeam: 'AIRLAB',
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
// Microseconds, as core writes them: a Date in between would cut them, and core refuse the change
const READ_AT = '2026-10-02T15:10:11.123456Z';
const FROZEN_AT = '2026-10-02T17:30:00Z';
const SITE = 'https://yildizskylab.com/yarisma/final-1f9c2e';
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000061',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};
const DK = { ...YK, id: 'aaaaaaaa-0000-4000-8000-000000000062', groups: ['/UYELER/DK'] };
const MEMBER = {
  id: 'aaaaaaaa-0000-4000-8000-000000000063',
  first: 'Ada',
  last: 'Örnek',
  groups: ['/UYELER/ARGE/ROBOTLAB'],
};
const MANAGES = { publish: true, attachSeries: true, assignStaff: true, archive: true };
const STAFF = { publish: true, attachSeries: false, assignStaff: false, archive: false };
const READS = { publish: false, attachSeries: false, assignStaff: false, archive: false };

test.describe('Puan tablosunu kim görür', () => {
  let core: http.Server;
  let competition: ReturnType<typeof competitionCore>;
  let changes: unknown[] = [];
  let sent: Record<string, unknown>[] = [];

  test.beforeEach(() => {
    changes = [];
    sent = [];
  });
  test.afterEach(async () => {
    if (core?.listening) await close(core);
  });

  async function start(
    page: Page,
    baseURL: string,
    who: typeof YK,
    can: object,
    {
      theme = 'dark',
      stage = {},
      ...values
    }: Partial<Competition> & { theme?: 'dark' | 'light'; stage?: object } = {},
  ) {
    const reads = who === DK;
    competition = competitionCore(
      {
        id: 'c1',
        eventId: 'e1',
        ownerTeam: 'AIRLAB',
        name: 'Final',
        slug: 'final-1f9c2e',
        description: '',
        entrantMode: 'individual',
        teamMin: 0,
        teamMax: 0,
        status: 'running',
        stages: [
          {
            id: 'st1',
            position: 1,
            strategy: 'manual',
            config: {},
            configVersion: 1,
            startsAt: '2026-10-02T15:00:00Z',
            endsAt: '2026-10-02T18:00:00Z',
            visibility: 'hidden',
            updatedAt: READ_AT,
            ...stage,
          },
        ],
        createdAt: '2026-09-20T10:00:00Z',
        updatedAt: '2026-09-20T10:00:00Z',
        publicResults: true,
        latestResult: null,
        unpublishedChanges: false,
        seriesId: null,
        scorePresets: [],
        can,
        ...values,
      } as Competition,
      [
        {
          rank: 1,
          entrantId: 'n1',
          displayName: 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu',
          score: 40,
          rawScore: 40,
          entryId: 'x1',
        },
      ],
    );
    const event = reads
      ? { ...EVENT, viewer: { via: 'privileged', can: decisions(VIEWER_KEYS, ['ticket.read']) } }
      : EVENT;
    const team = reads ? decisions(TEAM_KEYS, ['ticket.read']) : TEAM_ALL;
    core = standInCore({
      '/v1/users/me/capabilities':
        who === MEMBER
          ? {}
          : {
              can: reads ? {} : APP_ALL,
              otherTeams: { can: team },
              noOwnerTeam: { can: team },
            },
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/events': [event],
      '/v1/events/e1': event,
      '/v1/events/e1/competitions': (query: URLSearchParams) =>
        query.get('lifecycle') ? [] : [competition.get()],
      '/v1/competitions/c1': competition.get,
      '/v1/competitions/c1/history': () => changes,
      '/v1/competitions/c1/leaderboard': competition.leaderboard,
    });
    await listen(core, PORT);
    await prefer(page, theme);
    await signIn(page, baseURL, who);
    await page.route(
      (url) => /\/v1\/competitions\/c1(\/|$)/.test(url.pathname),
      async (route) => {
        const request = route.request();
        if (request.method() === 'GET') return route.fallback();
        const path = new URL(request.url()).pathname.split('/v1/competitions/c1')[1];
        const body = request.postDataJSON();
        const writes: Record<string, () => Competition> = {
          '': () => competition.update(body),
          '/start': () => competition.move('start'),
          '/close': () => competition.move('close'),
          '/reopen': () => competition.move('reopen'),
          '/cancel': () => competition.cancel(body?.reason),
          '/stages/st1': () => {
            sent.push(body);
            return competition.updateStage(body);
          },
        };
        try {
          return await route.fulfill({ json: writes[path]() });
        } catch (err) {
          const { status, code, reason } = err as Refusal;
          return route.fulfill({
            status,
            contentType: 'application/problem+json',
            json: { type: 'about:blank', title: 'Refused', status, code, reason },
          });
        }
      },
    );
  }

  const fits = async (page: Page) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  const sound = async (page: Page) => {
    await fits(page);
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
  const bar = (page: Page) => page.getByRole('region', { name: 'Tablo dışarıda' });
  const change = (page: Page) => page.getByRole('button', { name: 'Değiştir: tabloyu kim görür' });

  for (const theme of ['dark', 'light'] as const) {
    test(`donar, sonra açılır; 375, klavyeyle, ${theme}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 375, height: 812 });
      await start(page, baseURL!, YK, MANAGES, { theme });
      await page.goto('/events/e1/competition');
      await expect(bar(page)).toContainText('Yalnız düzenleyenler görür.');
      await expect(bar(page)).toContainText('Bu tabloyu başkalarına gösterme');
      await expect(bar(page).getByRole('link')).toHaveCount(0);
      await sound(page);

      await change(page).focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Tabloyu kim görür' });
      await expect(drawer.getByRole('radio', { name: /^Kimse/ })).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(drawer.getByRole('radio', { name: /bir ana kadar/ })).toBeChecked();
      await drawer.getByLabel('Donma anı', { exact: true }).focus();
      await page.keyboard.type('02.10.2026 20:30');
      await sound(page);
      await drawer.getByLabel('Neden').focus();
      await page.keyboard.type('Son yarım saat sürpriz');
      const keep = drawer.getByRole('button', { name: 'Kaydet' });
      await keep.focus();
      await page.keyboard.press('Enter');
      await expect(drawer).toBeHidden();
      await expect(change(page)).toBeFocused();
      expect(sent).toEqual([
        {
          visibility: 'frozen',
          freezeAt: '2026-10-02T17:30:00.000Z',
          basedOn: READ_AT,
          reason: 'Son yarım saat sürpriz',
        },
      ]);
      await expect(bar(page)).toContainText('Herkes 2 Eki 20:30 anındaki hâlini görüyor.');
      await expect(page.getByRole('link', { name: 'Herkese açık sayfa' })).toHaveAttribute(
        'href',
        SITE,
      );
      await page.getByRole('button', { name: 'Bağlantıyı kopyala' }).click();
      await expect(page.getByText('Bağlantı kopyalandı')).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SITE);
      await sound(page);

      // Showing what the freeze keeps back is asked first, and cannot be taken back
      await change(page).focus();
      await page.keyboard.press('Enter');
      await expect(drawer.getByRole('radio', { name: /bir ana kadar/ })).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(drawer.getByRole('radio', { name: /Herkes, canlı/ })).toBeChecked();
      await drawer.getByLabel('Neden').focus();
      await page.keyboard.type('Ödül töreni');
      await keep.focus();
      await page.keyboard.press('Enter');
      const question = page.getByRole('alertdialog', { name: 'Saklanan puanlar gösterilsin mi?' });
      await expect(question).toContainText('geri alınamaz');
      await sound(page);
      expect(sent).toHaveLength(1);
      await page.keyboard.press('Escape');
      await expect(question).toBeHidden();
      await expect(drawer).toBeVisible();
      await expect(keep).toBeFocused();
      await page.keyboard.press('Enter');
      await question.getByRole('button', { name: 'Göster' }).focus();
      await page.keyboard.press('Enter');
      await expect(drawer).toBeHidden();
      expect(sent[1]).toMatchObject({
        visibility: 'live',
        basedOn: '2026-10-02T17:31:00.654321Z',
      });
      await expect(bar(page)).toContainText('Herkes görüyor.');
      await expect(page.getByText('Bu tabloyu başkalarına gösterme')).toHaveCount(0);
      await sound(page);
    });
  }

  for (const width of [375, 1280]) {
    test(`başkasının seçimi ezilmeden önce gösterilir, ${width}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: width === 375 ? 667 : 900 });
      await start(page, baseURL!, YK, MANAGES, { theme: 'light' });
      await page.goto('/events/e1/competition');
      await change(page).click();
      const drawer = page.getByRole('dialog', { name: 'Tabloyu kim görür' });
      await drawer.getByRole('radio', { name: /Herkes, canlı/ }).check();
      await drawer.getByLabel('Neden').fill('Salona yansıtılacak');
      const theirs = { visibility: 'frozen', freezeAt: FROZEN_AT, reason: 'Sürpriz' };
      const { stages } = competition.updateStage(theirs);
      const keep = drawer.getByRole('button', { name: 'Kaydet' });
      await keep.focus();
      await page.keyboard.press('Enter');
      const refusal = drawer.getByRole('alert');
      await expect(refusal).toContainText('bu arada değişti');
      await expect(refusal).toBeInViewport({ ratio: 1 });
      await expect(keep).toBeFocused();
      await expect(
        drawer.getByText('Şimdi kayıtlı: Herkes, bir ana kadar (2 Eki 20:30)'),
      ).toBeVisible();
      await sound(page);
      await keep.click();
      await page.getByRole('alertdialog').getByRole('button', { name: 'Göster' }).click();
      await expect(drawer).toBeHidden();
      expect(sent.map((one) => one.basedOn)).toEqual([READ_AT, stages![0].updatedAt]);
    });
  }

  test('başlayınca, kapanınca, yeniden açılınca ve gizlenince satır da değişir', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await start(page, baseURL!, YK, MANAGES, { status: 'open', stage: { visibility: 'live' } });
    await page.goto('/events/e1/competition');
    await expect(bar(page)).toContainText('Yarışma başlayınca herkes görür.');
    await page.getByRole('button', { name: 'Başlat', exact: true }).click();
    await expect(bar(page)).toContainText('Herkes görüyor.');
    await expect(bar(page).getByRole('link')).toHaveAttribute('href', SITE);
    await page.getByRole('switch', { name: /Herkese açık/ }).click();
    await expect(bar(page)).toContainText('"Herkese açık" kapalı; tabloyu kimse görmez.');
    await expect(bar(page).getByRole('link')).toHaveCount(0);
    await page.getByRole('switch', { name: /Herkese açık/ }).click();
    await expect(bar(page)).toContainText('Herkes görüyor.');
    await page.getByRole('button', { name: 'Kapat', exact: true }).click();
    await expect(bar(page)).toContainText('sonuç ilan edilmedi');
    await page.getByRole('button', { name: 'Yeniden aç', exact: true }).click();
    await expect(bar(page)).toContainText('Herkes görüyor.');
    await fits(page);
  });

  test('yalnız görevli olan üye de seçer', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await start(page, baseURL!, MEMBER, STAFF);
    await page.goto('/events/competitions/c1');
    await change(page).click();
    const drawer = page.getByRole('dialog', { name: 'Tabloyu kim görür' });
    await drawer.getByRole('radio', { name: /Herkes, canlı/ }).check();
    await drawer.getByLabel('Neden').fill('Salona yansıtılacak');
    await drawer.getByRole('button', { name: 'Kaydet' }).click();
    await expect(drawer).toBeHidden();
    await expect(bar(page)).toContainText('Herkes görüyor.');
    await fits(page);
  });

  test('yalnız okuyan durumu görür, seçemez; geçmişte eski ve yeni', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    changes = [
      {
        id: 'h1',
        kind: 'updated',
        at: '2026-10-02T16:00:00Z',
        actorName: 'Leyla Lider',
        data: {
          fields: ['visibility', 'freezeAt'],
          changes: [
            { field: 'visibility', from: 'hidden', to: 'frozen' },
            { field: 'freezeAt', from: null, to: FROZEN_AT },
          ],
          stageId: 'st1',
          reason: 'Son yarım saat sürpriz',
        },
      },
    ];
    await start(page, baseURL!, DK, READS, {
      stage: { visibility: 'frozen', freezeAt: FROZEN_AT },
    });
    await page.goto('/events/e1/competition');
    await expect(bar(page)).toContainText('Donmuş');
    await expect(bar(page)).toContainText('Bu tabloyu başkalarına gösterme');
    await expect(page.getByRole('link', { name: 'Herkese açık sayfa' })).toBeVisible();
    await expect(change(page)).toHaveCount(0);
    await page.getByRole('button', { name: 'Geçmiş', exact: true }).click();
    await expect(page.getByText('Tabloyu gören: Kimse → Herkes, bir ana kadar')).toBeVisible();
    await expect(page.getByText('Tablonun donma anı: yok → 2 Eki 20:30')).toBeVisible();
    await sound(page);
  });

  test('puan tablosunu göstermeyen core’da ekran eskisi gibi', async ({ page, baseURL }) => {
    await start(page, baseURL!, YK, MANAGES, { stage: { visibility: undefined } });
    await page.route(
      (url) => url.pathname.endsWith('/v1/competitions/c1/leaderboard'),
      (route) =>
        route.fulfill({
          json: { ...competition.leaderboard(), public: undefined, aheadOfPublic: undefined },
        }),
    );
    await page.goto('/events/e1/competition');
    await expect(page.getByRole('heading', { name: 'Sıralama' })).toBeVisible();
    await expect(page.getByLabel('Abdurrahman Karaoğlu-Büyükçekmecelioğlu: puan')).toBeVisible();
    await expect(bar(page)).toHaveCount(0);
  });
});
