import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import http from 'node:http';
import * as shared from './support/stand-in';

/**
 * Another Team's site in the news area, on a phone, by keyboard and with axe, against a stand-in
 * core that answers as core does: 404 for the News itself to the site's Leader, 409 once the
 * version changed. The Leader answers from the queue (where the notice's link leads) and tends
 * their site; YK accepts for a site nobody asked, and approves with the sites' answers and the
 * e-mail in one question. What the approval does with each site is core's word (surfaceOutcomes).
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/news-sites.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT ile açılan panel gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: process.env.PW_CHROMIUM_PATH ? 'off' : 'retain-on-failure',
});

const NEWS_ID = '11111111-2222-3333-4444-555555555555';
const WEB = {
  id: 'g-web',
  code: 'WEBLAB',
  path: '/UYELER/ARGE/WEBLAB',
  displayName: { tr: 'Web' },
};
const ART = { id: 'g-art', code: 'ARTLAB', path: '/UYELER/ARGE/ARTLAB' };
const ANA = { key: 'ana-site', name: 'Ana site' };
const ARTLAB = { key: 'artlab', name: 'ARTLAB' };
const SKYDAYS = { key: 'skydays', name: 'SkyDays' };
const BASE = `/v1/news/${NEWS_ID}`;

const LEADER = {
  id: 'aaaaaaaa-0000-4000-8000-000000000002',
  first: 'Deneme',
  last: 'Lider',
  groups: [`${ART.path}/LIDERLER`],
};
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  first: 'Deneme',
  last: 'Yönetici',
  groups: ['/ADMIN'],
};
const leaderNews = {
  mode: 'on',
  writableTeams: [{ ...ART, basis: 'leader', surfaces: ['ana-site', 'artlab'] }],
  reviewTeams: [ART],
  canApprove: false,
  canManage: false,
  canReadAll: false,
  surfaces: [ANA, ARTLAB],
  requestableSurfaces: [ARTLAB, SKYDAYS],
  sites: [ARTLAB],
};
const ykNews = {
  mode: 'on',
  writableTeams: [],
  reviewTeams: [],
  canApprove: true,
  canManage: true,
  canReadAll: true,
  surfaces: [ANA, ARTLAB, SKYDAYS],
  requestableSurfaces: [],
  sites: [ARTLAB, SKYDAYS],
  email: { enabled: true, summary: false },
};

const REQUEST = {
  newsId: NEWS_ID,
  versionId: 'v1',
  versionNumber: 1,
  kind: 'haber',
  title: 'Kış sergisinin kazananları',
  summary: 'Sergide üç iş ödül aldı.',
  ownerTeam: WEB,
  site: ARTLAB,
  state: 'waiting',
  askedAt: '2026-12-20T09:00:00Z',
  onSite: false,
  canAnswer: true,
};

type Answer = [number, unknown];
let core: http.Server;
let news: unknown;
let reads: Record<string, unknown>;
/** The answers of the writes by "METHOD path"; 204 without one. */
let answers: Record<string, () => Answer>;
let writes: { call: string; body: unknown }[];

test.beforeEach(async () => {
  writes = [];
  answers = {};
  reads = {};
  core = http.createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://stand-in').pathname;
    let raw = '';
    req.on('data', (part) => (raw += part));
    req.on('end', () => {
      const send = ([status, body]: Answer) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(body === undefined ? undefined : JSON.stringify(body));
      };
      if (req.method !== 'GET') {
        const call = `${req.method} ${path}`;
        writes.push({ call, body: raw ? JSON.parse(raw) : null });
        return send(answers[call]?.() ?? [204, undefined]);
      }
      const all: Record<string, unknown> = {
        '/v1/users/me': {},
        '/v1/users/me/shell': { products: [] },
        '/v1/users/me/capabilities': {
          can: news === ykNews ? shared.APP_ALL : {},
          otherTeams: { can: news === ykNews ? shared.TEAM_ALL : {} },
          noOwnerTeam: { can: news === ykNews ? shared.TEAM_ALL : {} },
          managedTeams: [],
          news,
        },
        '/v1/news': { items: [], nextCursor: null, people: {} },
        '/v1/news/surfaces': { items: [ANA, ARTLAB, SKYDAYS] },
        '/v1/news/featured': { limit: 5, items: [] },
        ...reads,
      };
      // The site's Leaders may not read the News itself
      if (path === BASE && !reads[BASE]) return send([404, { status: 404, title: 'Not Found' }]);
      return send([200, all[path] ?? []]);
    });
  });
  await shared.listen(core, PORT);
});
test.afterEach(() => shared.close(core));

async function open(page: Page, baseURL: string, theme: 'dark' | 'light', who: typeof YK) {
  await page.setViewportSize({ width: 375, height: 812 });
  await shared.prefer(page, theme);
  await shared.signIn(page, baseURL, who);
}

async function clean(page: Page, part: string) {
  await shared.settle(page);
  const { violations } = await new AxeBuilder({ page })
    .include(part)
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
}

for (const theme of ['dark', 'light'] as const) {
  test(`Lider sitesine gelen isteği önizler ve yanıtlar (${theme})`, async ({ page, baseURL }) => {
    news = leaderNews;
    let request: Record<string, unknown> = REQUEST;
    const list = () => {
      reads['/v1/news/surface-requests'] = {
        items: [request],
        people: { u1: { displayName: 'Deneme Lider' } },
      };
    };
    list();
    reads[`${BASE}/surface-requests/artlab/preview`] = {
      title: REQUEST.title,
      summary: REQUEST.summary,
      body: '<p>Sergi bir hafta açık kaldı.</p>',
      cover: null,
      gallery: null,
      attachments: null,
      links: null,
      cta: null,
      author: 'Web',
      surfaces: [ANA, ARTLAB],
      canonicalUrl: '',
    };
    await open(page, baseURL!, theme, LEADER);
    await page.goto('/news/queue');
    const row = page.getByRole('button', { name: `${REQUEST.title} · ARTLAB` });
    await expect(row).toBeVisible();
    await expect(page.getByText('Onay bekleyen haber ya da duyuru yok')).toBeHidden();
    await clean(page, 'main');

    await row.press('Enter');
    const side = page.getByRole('dialog', { name: 'ARTLAB isteği' });
    await expect(side.getByText('Sergi bir hafta açık kaldı.')).toBeVisible();
    await expect(side.getByRole('link')).toHaveCount(0);
    await clean(page, '[role=dialog]');
    const close = side.getByRole('button', { name: 'Paneli kapat' });
    await expect(close).toBeInViewport({ ratio: 0.99 });
    await close.click();
    await expect(side).toBeHidden();
    await row.press('Enter');

    // Refused without a reason, and what is typed stays when the version changed no further
    await side.getByRole('button', { name: 'Geri çevir' }).press('Enter');
    const question = page.getByRole('alertdialog');
    await question.getByRole('button', { name: 'Geri çevir' }).press('Enter');
    await expect(question.getByRole('alert')).toHaveText('Gerekçe yaz.');
    await question.getByRole('textbox', { name: 'Gerekçe' }).fill('Afiş eksik');
    await clean(page, '[role=alertdialog]');
    answers[`POST ${BASE}/surface-requests/artlab/decline`] = () => {
      request = {
        ...request,
        state: 'declined',
        note: 'Afiş eksik',
        decidedBy: 'u1',
        decidedAt: '2026-12-21T09:00:00Z',
      };
      list();
      return [200, request];
    };
    await question.getByRole('button', { name: 'Geri çevir' }).press('Enter');
    await expect(side.getByText('Gerekçe: Afiş eksik')).toBeVisible();
    await expect(side.locator('p[tabindex]')).toBeFocused();
    expect(writes).toEqual([
      {
        call: `POST ${BASE}/surface-requests/artlab/decline`,
        body: { versionId: 'v1', note: 'Afiş eksik' },
      },
    ]);

    // Another version waits by the time they change their mind: it is shown, and answered
    answers[`POST ${BASE}/surface-requests/artlab/accept`] = () => {
      if (request.versionId === 'v2') {
        request = { ...request, state: 'accepted' };
        list();
        return [200, request];
      }
      request = { ...REQUEST, versionId: 'v2', versionNumber: 2 };
      list();
      return [409, { status: 409, title: 'Conflict', code: 'news_version_changed' }];
    };
    await side.getByRole('button', { name: 'Kabul et' }).press('Enter');
    await expect(side.getByRole('status')).toContainText('Bekleyen sürüm değişti');
    await expect(side.getByRole('status')).toBeInViewport();
    await side.getByRole('button', { name: 'Kabul et' }).press('Enter');
    await expect(side.getByText('Kabul etti')).toBeVisible();
    expect(writes.at(-1)?.body).toEqual({ versionId: 'v2' });
    await page.keyboard.press('Escape');
    await expect(side).toBeHidden();
    await expect(row).toBeFocused();
  });

  test(`Lider sitesinde sabitler ve siteden kaldırır (${theme})`, async ({ page, baseURL }) => {
    news = leaderNews;
    let items: Record<string, unknown>[] = [
      {
        newsId: NEWS_ID,
        kind: 'haber',
        title: REQUEST.title,
        ownerTeam: WEB,
        live: true,
        publishedAt: '2026-12-20T09:00:00Z',
      },
    ];
    const show = () => {
      const pinned = items.filter((item) => item.pinnedUntil);
      reads['/v1/news/sites/artlab'] = {
        site: ARTLAB,
        items,
        pinned: { limit: 3, items: pinned.map((item) => ({ ...item, id: item.newsId })) },
        canManage: true,
        nextCursor: null,
      };
    };
    show();
    await open(page, baseURL!, theme, LEADER);
    await page.goto('/news');
    await page
      .getByRole('navigation', { name: 'Haberler ve duyurular' })
      .getByRole('link', { name: 'Sitemiz' })
      .press('Enter');
    await expect(page).toHaveURL(/\/news\/site$/);
    await expect(page.getByText('ARTLAB: 0/3 sabit haber')).toBeVisible();
    await expect(page.getByRole('link', { name: REQUEST.title })).toHaveCount(0);
    const menu = page.getByRole('button', { name: `${REQUEST.title}: eylemler` });
    const question = page.getByRole('alertdialog');
    await menu.press('Enter');
    await page.getByRole('menuitem', { name: 'Sabitle' }).press('Enter');
    await expect(question).toContainText('En çok 3 haber, her biri en çok 30 gün.');
    await clean(page, '[role=alertdialog]');
    answers[`PUT ${BASE}/surfaces/artlab/pin`] = () => {
      items = items.map((item) => ({ ...item, pinnedUntil: '2026-12-30T09:00:00Z' }));
      show();
      return [204, undefined];
    };
    await question.getByRole('button', { name: 'Sabitle', exact: true }).press('Enter');
    await expect(page.getByText('ARTLAB: 1/3 sabit haber')).toBeVisible();
    await expect(page.getByText('Sabit · 30 Ara 2026').filter({ visible: true })).toHaveCount(1);
    const name = page.locator('[data-slot=data-list-title] p', { hasText: REQUEST.title });
    expect(await name.evaluate((one) => one.scrollWidth <= one.clientWidth)).toBe(true);
    await expect(menu).toBeFocused();
    expect(Object.keys(writes[0].body as object)).toEqual(['until']);
    await clean(page, 'main');

    await menu.press('Enter');
    await page.getByRole('menuitem', { name: 'Siteden kaldır' }).press('Enter');
    await clean(page, '[role=alertdialog]');
    answers[`POST ${BASE}/surfaces/artlab/remove`] = () => {
      items = [];
      show();
      return [204, undefined];
    };
    await question.getByRole('button', { name: 'Siteden kaldır' }).press('Enter');
    await expect(page.getByText('Bu sitede haber ya da duyuru yok')).toBeVisible();
    expect(writes.at(-1)).toEqual({ call: `POST ${BASE}/surfaces/artlab/remove`, body: {} });
    // The row is gone with its menu: the keyboard goes on from the list's search
    await expect(page.getByRole('searchbox', { name: 'Sitedeki haberlerde ara' })).toBeFocused();
  });

  test(`YK site yanıtlarını ve e-postayı aynı soruda karara bağlar (${theme})`, async ({
    page,
    baseURL,
  }) => {
    news = ykNews;
    const email = { requested: true, audience: { all: true }, format: 'full' };
    const requests: Record<string, unknown>[] = [
      {
        surface: 'artlab',
        state: 'declined',
        askedAt: '2026-12-20T09:00:00Z',
        decidedAt: '2026-12-21T09:00:00Z',
        note: 'Afiş eksik',
      },
    ];
    const surfaces = ['ana-site', 'artlab', 'skydays'];
    // core's rule: another Team's site that did not accept is left out, one nobody asked included
    const drops = (surface: string) =>
      surface !== 'ana-site' &&
      !requests.some((row) => row.surface === surface && row.state === 'accepted');
    const asked = () => ({
      surfaceRequests: requests,
      surfaceOutcomes: surfaces.map((surface) => ({
        surface,
        answer:
          surface === 'ana-site'
            ? 'not_needed'
            : (requests.find((row) => row.surface === surface)?.state ?? 'not_asked'),
        drops: drops(surface),
        canAnswer: surface !== 'ana-site',
      })),
    });
    const pending = {
      id: 'v1',
      newsId: NEWS_ID,
      number: 1,
      state: 'in_review',
      createdAt: '2026-12-20T09:00:00Z',
      updatedAt: '2026-12-20T09:00:00Z',
      submittedAt: '2026-12-20T09:00:00Z',
      title: REQUEST.title,
      summary: REQUEST.summary,
      body: '<p>Sergi bir hafta açık kaldı.</p>',
      surfaces,
      email,
    };
    const view: Record<string, unknown> = {
      id: NEWS_ID,
      kind: 'haber',
      ownerTeamId: WEB.id,
      ownerTeam: WEB,
      slug: null,
      source: 'panel',
      createdAt: '2026-12-20T09:00:00Z',
      updatedAt: '2026-12-20T09:00:00Z',
      revision: 3,
      draft: null,
      pending,
      live: null,
      state: 'in_review',
      pendingState: 'in_review',
      publication: 'none',
      can: { read: true, decide: true, approve: true },
    };
    const waits = () => {
      reads[BASE] = { ...view, pending: { ...pending, ...asked() } };
    };
    waits();
    reads[`${BASE}/email/count`] = {
      audience: email.audience,
      counts: { members: 42, followers: 0, total: 42 },
      format: 'full',
      sentFormat: 'full',
      alreadySent: false,
    };
    await open(page, baseURL!, theme, YK);
    await page.goto(`/news/${NEWS_ID}`);
    const card = page.getByRole('region', { name: 'Site yanıtları' });
    await expect(card).toContainText('Afiş eksik');
    await expect(card.getByText('Sorulmadı')).toBeVisible();
    await clean(page, 'main');
    await page
      .getByRole('region', { name: 'Karar' })
      .getByRole('button', { name: 'Onayla' })
      .press('Enter');
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByText(/Onaylarsan burada yayımlanmaz/)).toBeVisible();
    await expect(
      dialog.getByText('Bu siteye sorulmadı. Kabul etmezsen burada yayımlanmaz.'),
    ).toBeVisible();
    await clean(page, '[role=alertdialog]');
    await page.keyboard.press('Escape');
    // While it closes it still gives focus back to its button, over the row focused below
    await expect(dialog).toBeHidden();
    // YK accepts in the Team's place, and the approval no longer leaves the site out
    const accept = `POST ${BASE}/surface-requests/skydays/accept`;
    answers[accept] = () => {
      const row = {
        surface: 'skydays',
        state: 'accepted',
        askedAt: '2026-12-22T09:00:00Z',
        decidedAt: '2026-12-22T09:00:00Z',
      };
      requests.push(row);
      waits();
      return [200, { ...REQUEST, ...row, site: SKYDAYS }];
    };
    await card.getByRole('button', { name: 'SkyDays: kabul et' }).press('Enter');
    await expect(card.getByText('Kabul etti')).toBeVisible();
    await expect(card.locator('p[tabindex]').filter({ hasText: 'SkyDays' })).toBeFocused();
    expect(writes).toEqual([{ call: accept, body: { versionId: 'v1' } }]);
    writes = [];
    await page
      .getByRole('region', { name: 'Karar' })
      .getByRole('button', { name: 'Onayla' })
      .press('Enter');
    await expect(dialog.getByText('Site kabul etti.')).toBeVisible();
    const note = dialog.getByRole('textbox', { name: 'Not (isteğe bağlı)' });
    await note.fill('Uygun');
    const approve = dialog.getByRole('button', { name: 'Onayla' });
    await approve.press('Enter');
    await expect(dialog.getByRole('alert')).toContainText('E-posta için karar ver');
    await expect(dialog.getByRole('alert')).toBeInViewport();
    expect(writes).toEqual([]);
    await dialog.getByRole('radio', { name: 'Postasız yayınla' }).press('Space');
    let refused = false;
    answers[`POST ${BASE}/approve`] = () => {
      if (!refused) {
        refused = true;
        return [409, { status: 409, title: 'Conflict', code: 'news_surface_not_accepted' }];
      }
      const kept = surfaces.filter((surface) => !drops(surface));
      const live = { ...pending, state: 'live', approvedSurfaces: kept };
      const after = { ...view, pending: null, pendingState: undefined, live, state: 'live' };
      reads[BASE] = { ...after, publication: 'live', can: { read: true } };
      return [
        200,
        {
          ...after,
          warnings: [
            {
              code: 'news_surfaces_dropped',
              field: 'surfaces',
              count: 1,
              detail: 'approved without the sites whose Leaders did not accept it: artlab',
            },
          ],
        },
      ];
    };
    await approve.press('Enter');
    await expect(dialog.getByRole('alert')).toContainText('Kabul eden yayın yeri yok');
    await expect(note).toHaveValue('Uygun');
    await approve.press('Enter');
    await expect(
      page.getByText('Kabul edilmediği için şu sitede yayımlanmaz: ARTLAB'),
    ).toBeVisible();
    expect(writes.at(-1)?.body).toEqual({
      versionId: 'v1',
      email: { approved: false },
      note: 'Uygun',
    });
  });
}
