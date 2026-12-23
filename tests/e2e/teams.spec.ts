import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import type http from 'node:http';
import {
  APP_ALL,
  close,
  listen,
  prefer,
  settle,
  signIn,
  standInCore,
  TEAM_ALL,
  VIEWER_ALL,
} from './support/stand-in';

/**
 * A Competition of teams against a stand-in core: its ranking with who is in each team, a team by
 * hand, teams from a list, a team's edit and its publication; on a phone (375) by keyboard and with
 * axe (WCAG 2.2 AA, dark and light), and at 768, 1024 and 1280. Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/teams.spec.ts --project=chromium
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
/** skylcn-ui's console switcher, as a11y.spec.ts KNOWN explains it. */
const SHELL = 'aria-label="Kulüp konsolları"';

const LONG_TEAM = 'Yıldız Teknik Üniversitesi Algoritma ve Yarışmacı Programlama Takımı';
const LONG_NAME = 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu';
const EVENT = {
  id: 'e1',
  name: 'Takım Gecesi',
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
const competition = (values = {}) => ({
  id: 'c1',
  eventId: 'e1',
  ownerTeam: 'AIRLAB',
  name: 'Takım yarışı',
  description: '',
  entrantMode: 'team',
  teamMin: 2,
  teamMax: 3,
  status: 'running',
  stages: [],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: null,
  unpublishedChanges: false,
  can: { publish: true, attachSeries: true },
  seriesId: null,
  scorePresets: [],
  ...values,
});
const member = (ticketId: string, displayName: string) => ({
  ticketId,
  ticketType: 'REGISTERED',
  displayName,
});
const team = (id: string, displayName: string, members: ReturnType<typeof member>[]) => ({
  id,
  competitionId: 'c1',
  kind: 'team',
  teamName: displayName,
  status: 'active',
  nameHidden: false,
  displayName,
  members,
  createdAt: '2026-10-02T15:00:00Z',
});
const KULUP = team('n1', LONG_TEAM, [member('t1', LONG_NAME), member('t2', 'Bora Örnek')]);
const KEDILER = team('n2', 'Kediler', [member('t3', 'Ceyda Örnek')]);
const candidate = (ticketId: string, displayName: string, entrant = false) => ({
  ticketId,
  displayName,
  ticketType: 'REGISTERED',
  checkedIn: true,
  entrant,
});
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000031',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

test.describe('Takımlar', () => {
  let core: http.Server;
  let entrants = [KULUP, KEDILER];

  async function open(
    page: Page,
    baseURL: string,
    { theme = 'dark', of = competition() }: { theme?: 'dark' | 'light'; of?: object } = {},
  ) {
    entrants = [KULUP, KEDILER];
    core = standInCore({
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
      },
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/owner-teams': [
        { team: 'AIRLAB', path: '/UYELER/ARGE/AIRLAB', displayName: { tr: 'Air Lab' } },
      ],
      '/v1/events': [EVENT],
      '/v1/events/e1': EVENT,
      '/v1/events/e1/competitions': (query: URLSearchParams) =>
        query.get('lifecycle') ? [] : [of],
      '/v1/competitions/c1': of,
      '/v1/competitions/c1/entrants': () => entrants,
      '/v1/competitions/c1/entrant-candidates': [
        candidate('t1', LONG_NAME, true),
        candidate('t5', 'Deniz Örnek'),
        candidate('t6', 'Emre Örnek'),
      ],
      '/v1/competitions/c1/leaderboard': () => ({
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'manual',
        rows: entrants.map((one, at) => ({
          rank: at < 2 ? at + 1 : null,
          entrantId: one.id,
          kind: 'team',
          displayName: one.displayName,
          members: one.members,
          score: at < 2 ? 1140.5 - at * 40 : null,
          rawScore: at < 2 ? 1140.5 - at * 40 : null,
          entryId: at < 2 ? `x${at}` : null,
        })),
      }),
      '/v1/competitions/c1/results/preview': {
        basedOn: 'ozet-1',
        version: 1,
        nothingToPublish: false,
        rows: entrants.map((one, at) => ({
          rank: at + 1,
          entrantId: one.id,
          displayName: one.displayName,
          nameState: 'shown',
          teamName: one.displayName,
          members: one.members.map(({ ticketId, displayName }) => ({
            ticketId,
            displayName,
            nameState: 'shown',
          })),
          score: 1140.5 - at * 40,
          rawScore: 1140.5 - at * 40,
        })),
        warnings: [{ code: 'team_too_small', entrantIds: ['n2'] }],
      },
    });
    await listen(core, PORT);
    await prefer(page, theme);
    await signIn(page, baseURL, YK);
    await page.goto('/events/e1/competition');
    await expect(page.getByRole('group', { name: 'Yarışma komutları' })).toBeVisible();
  }

  test.afterEach(async () => {
    if (core?.listening) await close(core);
  });

  const problems = async (page: Page) => {
    await settle(page);
    const { violations } = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
    return violations.flatMap((violation) =>
      violation.nodes
        .filter((node) => !node.html.includes(SHELL))
        .map((node) => `${violation.id}: ${node.html.slice(0, 200)}`),
    );
  };
  const fits = async (page: Page) =>
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  const sound = async (page: Page) => {
    await fits(page);
    expect(await problems(page)).toEqual([]);
  };
  const press = async (page: Page, name: string) => {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    await button.focus();
    await page.keyboard.press('Enter');
  };
  /** core's answers to one write, in turn; what was sent. */
  const answers = async (
    page: Page,
    path: string,
    method: string,
    turns: ((route: Route, sent: unknown) => Promise<void>)[],
  ) => {
    const sent: unknown[] = [];
    await page.route(
      (url) => url.pathname.endsWith(path),
      async (route) => {
        if (route.request().method() !== method) return route.fallback();
        const body: unknown = route.request().postDataJSON();
        sent.push(body);
        return turns[Math.min(sent.length, turns.length) - 1](route, body);
      },
    );
    return sent;
  };
  const refuse = (status: number, body: object) => (route: Route) =>
    route.fulfill({
      status,
      contentType: 'application/problem+json',
      body: JSON.stringify({ status, title: 'Refused', ...body }),
    });

  for (const [who, values] of [
    ['yalnız takım', {}],
    ['yalnız takım, bitmiş', { status: 'closed' }],
  ] as const) {
    test(`1280: komutlar bir satıra sığar, ${who}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width: 1280, height: 820 });
      const latestResult = { version: 1, publishedAt: '2026-10-02T19:00:00Z' };
      await open(page, baseURL!, { of: competition({ latestResult, ...values }) });
      const bar = page.getByRole('group', { name: 'Yarışma komutları' });
      // The longer of its two names
      await bar.getByRole('button', { name: 'Geçmiş' }).click();
      await expect(bar.getByRole('button', { name: 'Geçmişi gizle' })).toBeVisible();
      await settle(page);
      const { needs, has } = await bar.evaluate((box) => ({
        needs: box.scrollWidth,
        has: box.clientWidth,
      }));
      expect(needs, `${needs} px, yer ${has} px`).toBeLessThanOrEqual(has);
    });
  }

  for (const theme of ['dark', 'light'] as const) {
    test.describe(theme === 'dark' ? 'koyu tema, 375' : 'açık tema, 375', () => {
      test.use({ viewport: { width: 375, height: 812 } });

      test('takım klavyeyle eklenir, reddedilince yazılan kalır', async ({ page, baseURL }) => {
        await open(page, baseURL!, { theme });
        const table = page.getByRole('table').first();
        for (const text of [LONG_TEAM, `${LONG_NAME}, Bora Örnek`]) {
          const box = await table.getByText(text).first().boundingBox();
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.width).toBeLessThanOrEqual(375);
        }
        await sound(page);

        const sent = await answers(page, '/v1/competitions/c1/entrants', 'POST', [
          refuse(409, { code: 'team_name_taken' }),
          (route) => {
            const added = team('n3', 'Van Kedileri', [
              member('t5', 'Deniz Örnek'),
              member('t6', 'Emre Örnek'),
            ]);
            entrants = [...entrants, added];
            return route.fulfill({ json: [added] });
          },
        ]);
        await press(page, 'Takım ekle');
        const drawer = page.getByRole('dialog', { name: 'Takım ekle', exact: true });
        const name = drawer.getByLabel('Takım adı');
        await expect(name).toBeVisible();
        await name.focus();
        await page.keyboard.type('Kediler');
        for (const who of ['Deniz Örnek', 'Emre Örnek']) {
          await drawer.getByRole('checkbox', { name: who }).focus();
          await page.keyboard.press('Space');
        }
        const members = drawer.getByRole('region', { name: 'Üyeler' });
        await expect(members).toContainText('2 kişi');
        await sound(page);

        await press(page, 'Kaydet');
        await expect(drawer.getByRole('alert')).toHaveText(
          'Bu yarışmada aynı adda bir takım var; başka bir ad yaz.',
        );
        await expect(name).toHaveValue('Kediler');
        await expect(members).toContainText('Emre Örnek');
        await sound(page);

        await name.focus();
        await page.keyboard.press('ControlOrMeta+a');
        await page.keyboard.type('Van Kedileri');
        await press(page, 'Kaydet');
        await expect(drawer).toBeHidden();
        await expect(table.getByText('Deniz Örnek, Emre Örnek')).toBeVisible();
        expect(sent).toEqual(
          ['Kediler', 'Van Kedileri'].map((teamName) => ({
            kind: 'team',
            teamName,
            ticketIds: ['t5', 't6'],
          })),
        );
      });

      test('listeden takım: hatalı satır hiçbirini yazmaz, düzelen liste yazılır', async ({
        page,
        baseURL,
      }) => {
        await open(page, baseURL!, { theme });
        const found = (dryRun: boolean, errors: object[]) => ({
          dryRun,
          teams: [
            {
              teamName: LONG_TEAM,
              members: [{ line: 2, ticketId: 't5', displayName: LONG_NAME }],
            },
          ],
          errors,
        });
        const sent = await answers(page, '/v1/competitions/c1/entrants/import', 'POST', [
          (route) => route.fulfill({ json: found(true, [{ line: 3, code: 'ticket_invalid' }]) }),
          (route) => route.fulfill({ json: found(true, []) }),
          (route) => route.fulfill({ json: found(false, []) }),
        ]);
        const bar = page.getByRole('group', { name: 'Yarışma komutları' });
        await bar.getByRole('button', { name: 'Diğer eylemler' }).focus();
        await page.keyboard.press('Enter');
        // The first in the menu, so the one with the focus
        await expect(page.getByRole('menuitem', { name: 'Listeden takım ekle…' })).toBeFocused();
        await page.keyboard.press('Enter');
        const drawer = page.getByRole('dialog', { name: 'Listeden takım ekle' });
        const list = drawer.getByRole('textbox', { name: 'Liste' });
        await expect(list).toBeVisible();
        await sound(page);
        const good = `Takım;E-posta\n${LONG_TEAM};deniz@example.com`;
        const bad = `${good}\n${LONG_TEAM};adresi-cok-uzun-olan-bir-uye.yanlis@example.com`;
        await list.fill(bad);
        await press(page, 'Önizle');
        await expect(drawer.getByRole('list', { name: 'Hatalı satırlar' })).toContainText(
          'Satır 3: Bu e-postayla geçerli bilet bulunamadı',
        );
        await expect(drawer.getByRole('button', { name: /takımı ekle$/ })).toHaveCount(0);
        await sound(page);

        await press(page, 'Listeye dön');
        await expect(list).toHaveValue(bad);
        await expect(list).toBeFocused();
        await list.fill(good);
        await press(page, 'Önizle');
        await expect(drawer.getByRole('list', { name: 'Takımlar' })).toContainText(
          '1 kişi, en az 2 olmalı',
        );
        await sound(page);
        await press(page, '1 takımı ekle');
        await expect(drawer).toBeHidden();
        await expect(page.getByText('1 takım eklendi').first()).toBeVisible();
        expect(sent).toEqual([{ text: bad }, { text: good }, { text: good }]);
      });

      test('takım düzenlenir; önizleme üyeleri ve küçük takımı yazar', async ({
        page,
        baseURL,
      }) => {
        await open(page, baseURL!, { theme });
        const sent = await answers(page, '/v1/competitions/c1/entrants/n1', 'PATCH', [
          (route) => {
            entrants = [
              { ...KULUP, members: [KULUP.members[0], member('t5', 'Deniz Örnek')] },
              KEDILER,
            ];
            return route.fulfill({ json: entrants[0] });
          },
        ]);
        await press(page, `${LONG_TEAM}: eylemler`);
        const item = page.getByRole('menuitem', { name: 'Takımı düzenle…' });
        await expect(item).toBeVisible();
        await item.focus();
        await page.keyboard.press('Enter');
        const drawer = page.getByRole('dialog', { name: `${LONG_TEAM}: düzenle` });
        await expect(drawer).toBeVisible();
        await press(page, 'Bora Örnek: çıkar');
        await expect(page.getByRole('button', { name: 'Bora Örnek: kalsın' })).toBeFocused();
        await drawer.getByRole('checkbox', { name: 'Deniz Örnek' }).focus();
        await page.keyboard.press('Space');
        await sound(page);
        await press(page, 'Kaydet');
        await expect(drawer).toBeHidden();
        await expect(
          page.getByRole('table').first().getByText(`${LONG_NAME}, Deniz Örnek`),
        ).toBeVisible();
        expect(sent).toEqual([{ addTicketIds: ['t5'], removeTicketIds: ['t2'] }]);

        await press(page, 'İlan et…');
        const publish = page.getByRole('dialog', { name: 'Sonuç ilanı' });
        await expect(publish.getByRole('table', { name: 'Önizleme' })).toContainText(LONG_NAME);
        await expect(publish).toContainText('Üyesi 2 kişiden az olan 1 takım var: Kediler.');
        await sound(page);
      });
    });
  }

  for (const width of [768, 1024, 1280]) {
    test(`taşma yok, ${width}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, baseURL!, { of: competition({ entrantMode: 'both', status: 'open' }) });
      const name = page.getByRole('table').first().getByText(LONG_TEAM);
      await expect(name).toBeVisible();
      // Its words are whole
      expect((await name.boundingBox())!.width).toBeGreaterThan(90);
      await fits(page);
      await press(page, 'Takım ekle');
      await expect(page.getByRole('checkbox', { name: 'Deniz Örnek' })).toBeVisible();
      await fits(page);
      await page.keyboard.press('Escape');
      await page
        .getByRole('group', { name: 'Yarışma komutları' })
        .getByRole('button', { name: 'Diğer eylemler' })
        .click();
      await page.getByRole('menuitem', { name: 'Düzenle' }).click();
      const form = page.getByRole('dialog', { name: 'Yarışmayı düzenle' });
      await expect(form.getByLabel('En çok üye')).toHaveValue('3');
      await fits(page);
    });
  }

  test('takımı olmayan core: yarışmada iz yok', async ({ page, baseURL }) => {
    const {
      teamMin: _min,
      teamMax: _max,
      ...before
    } = competition({
      entrantMode: 'individual',
      status: 'open',
    });
    await open(page, baseURL!, { of: before });
    await expect(page.getByRole('button', { name: 'Katılımcı ekle' })).toBeVisible();
    await expect(page.getByRole('button', { name: /akım ekle/ })).toHaveCount(0);
    await page
      .getByRole('group', { name: 'Yarışma komutları' })
      .getByRole('button', { name: 'Diğer eylemler' })
      .click();
    await page.getByRole('menuitem', { name: 'Düzenle' }).click();
    const form = page.getByRole('dialog', { name: 'Yarışmayı düzenle' });
    await expect(form.getByLabel('Açıklama')).toBeVisible();
    await expect(form.getByText('Kim yarışır')).toHaveCount(0);
  });
});
