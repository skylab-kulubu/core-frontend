import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import type http from 'node:http';
import type { Award as CoreAward } from '../../src/lib/api/competition-awards';
import type { Competition, Entrant, ResultRow } from '../../src/lib/api/competitions';
import { AWARD_TEMPLATE_ID } from '../../src/lib/certificate-layout';
import { awardCertificatesCore, type Reader } from '../../src/test/award-certificates-core';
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
 * A Competition's Awards against a stand-in core: making one, giving one by hand, the publication
 * that says who gets which, and their certificates; on a phone (375) by keyboard and with axe
 * (WCAG 2.2 AA, dark and light), and at 768, 1024 and 1280. Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/awards.spec.ts --project=chromium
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

const LONG_NAME = 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu';
const LONG_AWARD = 'Yıldız Teknik Üniversitesi Bilgisayar Mühendisliği Bölümü Özendirme Ödülü';
const EVENT = {
  id: 'e1',
  name: 'Ödül Gecesi',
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
  name: 'Kod yarışı',
  description: '',
  entrantMode: 'individual',
  teamMin: null,
  teamMax: null,
  status: 'closed',
  stages: [],
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  publicResults: true,
  latestResult: { version: 1, publishedAt: '2026-10-02T19:00:00Z' },
  unpublishedChanges: true,
  can: { publish: true, attachSeries: true },
  seriesId: null,
  scorePresets: [],
  ...values,
});
const PEOPLE = [
  ['n1', LONG_NAME, 1, 60],
  ['n2', 'Bora Örnek', 1, 60],
  ['n3', 'Ceyda Örnek', 3, 20],
  ['n4', 'Deniz Örnek', null, null],
] as const;
type Award = {
  id: string;
  title: string;
  kind: string;
  rankFrom: number | null;
  rankTo: number | null;
  position: number;
  recipients: string[];
  published: boolean;
  createdAt: string;
  updatedAt: string;
};
const award = (id: string, title: string, values: Partial<Award> = {}): Award => ({
  id,
  title,
  kind: 'rank_range',
  rankFrom: 1,
  rankTo: 1,
  position: 1,
  recipients: [],
  published: false,
  createdAt: '2026-10-02T15:00:00Z',
  updatedAt: '2026-10-02T15:00:00Z',
  ...values,
});
const FIRST = award('a1', 'Birincilik', { published: true });
const LONG = award('a2', LONG_AWARD, { rankFrom: 2, rankTo: 2, position: 2 });
const JURY = award('a3', 'Jüri özel ödülü', {
  kind: 'manual',
  rankFrom: null,
  rankTo: null,
  position: 3,
  recipients: ['n4'],
});
const ENTRANTS = PEOPLE.map(([id, displayName]) => ({
  id,
  competitionId: 'c1',
  kind: 'individual',
  status: 'active',
  nameHidden: false,
  displayName,
  members: [{ ticketId: `t-${id}`, ticketType: 'REGISTERED', displayName }],
  createdAt: '2026-10-02T15:00:00Z',
}));
const LONG_TEMPLATE = 'Yıldız Teknik Üniversitesi Uzun Adlı Altın Çerçeveli Derece Şablonu';
const TEMPLATES = [
  {
    id: AWARD_TEMPLATE_ID,
    name: 'SKY LAB Varsayılan Derece Sertifikası',
    ownerTeam: '',
    system: true,
    kinds: ['recipientName', 'awardTitle'],
  },
  {
    id: 'altin',
    name: LONG_TEMPLATE,
    ownerTeam: 'AIRLAB',
    system: false,
    kinds: ['recipientName', 'awardTitle'],
  },
  {
    id: 'katilim',
    name: 'Katılım sertifikası',
    ownerTeam: 'AIRLAB',
    system: false,
    kinds: ['recipientName'],
  },
];
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000047',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

test.describe('Ödüller', () => {
  let core: http.Server;
  let awards: Award[];
  /** core's own keeping of the certificates; `lose`: the next write is done, its answer lost. */
  let certificates: ReturnType<typeof awardCertificatesCore>;
  let lose: boolean;
  /** Whether the published version gives its first two an Award. */
  let awarded: boolean;

  async function open(
    page: Page,
    baseURL: string,
    {
      theme = 'dark',
      known = true,
      mailOn = true,
      reader,
    }: { theme?: 'dark' | 'light'; known?: boolean; mailOn?: boolean; reader?: Reader } = {},
  ) {
    awards = [FIRST, LONG, JURY];
    awarded = true;
    lose = false;
    certificates = awardCertificatesCore({
      competition: competition() as unknown as Competition,
      awards: [FIRST, LONG] as CoreAward[],
      entrants: ENTRANTS as Entrant[],
      rows: PEOPLE.slice(0, 3).map(
        ([entrantId, displayName, rank, score]) =>
          ({
            rank,
            entrantId,
            displayName,
            nameState: 'shown',
            score,
            rawScore: score,
            awards: rank === 1 ? [{ id: 'a1', title: 'Birincilik' }] : [],
          }) as ResultRow,
      ),
      templates: TEMPLATES,
      mailOn,
      reader,
    });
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
        query.get('lifecycle') ? [] : [competition()],
      '/v1/competitions/c1': competition(),
      '/v1/competitions/c1/entrants': ENTRANTS,
      '/v1/competitions/c1/leaderboard': {
        competitionId: 'c1',
        stageId: 'st1',
        strategy: 'manual',
        rows: PEOPLE.map(([entrantId, displayName, rank, score]) => ({
          rank,
          entrantId,
          kind: 'individual',
          displayName,
          score,
          rawScore: score,
          entryId: score === null ? null : `x-${entrantId}`,
        })),
      },
      '/v1/competitions/c1/results': [
        {
          competitionId: 'c1',
          version: 1,
          publishedAt: '2026-10-02T19:00:00Z',
          publishedByName: 'Yasemin Kurul',
          entrants: 3,
        },
      ],
      '/v1/competitions/c1/results/1': () => ({
        competitionId: 'c1',
        version: 1,
        publishedAt: '2026-10-02T19:00:00Z',
        publishedByName: 'Yasemin Kurul',
        entrants: 3,
        rows: PEOPLE.slice(0, 3).map(([entrantId, displayName, rank, score]) => ({
          rank,
          entrantId,
          displayName,
          nameState: 'shown',
          score,
          rawScore: score,
          awards: awarded && rank === 1 ? [{ id: 'a1', title: 'Birincilik' }] : [],
        })),
      }),
      '/v1/competitions/c1/results/preview': {
        basedOn: 'ozet-1',
        version: 2,
        nothingToPublish: false,
        rows: PEOPLE.slice(0, 3).map(([entrantId, displayName, rank, score]) => ({
          rank,
          entrantId,
          displayName,
          nameState: 'shown',
          score,
          rawScore: score,
          awards: rank === 1 ? [{ id: 'a1', title: 'Birincilik' }] : [],
        })),
        warnings: [
          { code: 'shared_ranks', entrantIds: ['n1', 'n2'] },
          { code: 'awards_without_entrant', entrantIds: [], awardIds: ['a2', 'a3'] },
          { code: 'recipients_not_in_result', entrantIds: ['n4'] },
        ],
      },
      '/v1/competitions/c1/awards': () => awards,
    });
    await page.route(
      (url) => /\/v1\/.*certificate/.test(url.pathname),
      async (route) => {
        const request = route.request();
        const path = new URL(request.url()).pathname.replace(/^.*?(\/v1\/)/, '$1');
        const answer = known
          ? certificates.answer(request.method(), path, request.postDataJSON() ?? undefined)
          : undefined;
        if (request.method() !== 'GET' && lose) {
          lose = false;
          return route.abort();
        }
        const { status, body } = answer ?? { status: 404, body: { status: 404, title: 'Refused' } };
        return route.fulfill({
          status,
          contentType: status < 400 ? 'application/json' : 'application/problem+json',
          body: body === undefined ? '' : JSON.stringify(body),
        });
      },
    );
    if (!known)
      await page.route(
        (url) => url.pathname.endsWith('/v1/competitions/c1/awards'),
        refuse(404, {}),
      );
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
    turns: ((route: Route) => Promise<void>)[],
  ) => {
    const sent: unknown[] = [];
    await page.route(
      (url) => url.pathname.endsWith(path),
      async (route) => {
        if (route.request().method() !== method) return route.fallback();
        sent.push(route.request().postDataJSON());
        return turns[Math.min(sent.length, turns.length) - 1](route);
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

  for (const theme of ['dark', 'light'] as const) {
    test.describe(theme === 'dark' ? 'koyu tema, 375' : 'açık tema, 375', () => {
      test.use({ viewport: { width: 375, height: 812 } });

      test('ödül klavyeyle eklenir, reddedilince yazılan kalır', async ({ page, baseURL }) => {
        await open(page, baseURL!, { theme });
        const list = page.getByRole('list', { name: 'Ödüller' });
        await expect(list).toContainText('Şu an 2 kişi');
        const title = await list.getByText(LONG_AWARD).boundingBox();
        expect(title!.x + title!.width).toBeLessThanOrEqual(375);
        await sound(page);

        const sent = await answers(page, '/v1/competitions/c1/awards', 'POST', [
          refuse(400, { code: 'competition_invalid', reason: 'too_many_awards' }),
          (route) => {
            const added = award('a4', 'Üçüncülük', { rankFrom: 3, rankTo: 3, position: 4 });
            awards = [...awards, added];
            return route.fulfill({ status: 201, json: added });
          },
        ]);
        await press(page, 'Ödül ekle');
        const drawer = page.getByRole('dialog', { name: 'Ödül ekle', exact: true });
        const name = drawer.getByLabel('Ödülün adı');
        await expect(name).toBeFocused();
        await expect(drawer.getByLabel('İlk derece')).toHaveValue('3');
        await sound(page);
        await page.keyboard.type('Üçüncülük');
        await page.keyboard.press('Enter');
        await expect(drawer.getByRole('alert')).toHaveText(
          'Bir yarışmada arşivdekilerle en çok 100 ödül olabilir.',
        );
        await expect(drawer.getByRole('alert')).toBeInViewport();
        await expect(name).toHaveValue('Üçüncülük');
        await sound(page);
        await press(page, 'Kaydet');
        await expect(drawer).toBeHidden();
        await expect(list.getByText('Üçüncülük')).toBeVisible();
        expect(sent).toEqual(
          [1, 2].map(() => ({
            title: 'Üçüncülük',
            kind: 'rank_range',
            rankFrom: 3,
            rankTo: 3,
          })),
        );
      });

      test('elle verilir ve geri alınır', async ({ page, baseURL }) => {
        await open(page, baseURL!, { theme });
        const given = page.getByRole('list', { name: 'Jüri özel ödülü: verilenler' });
        await expect(given).toContainText('puanı yok, sonuca girmez');
        const sent = await answers(page, '/v1/competitions/c1/awards/a3/recipients', 'POST', [
          refuse(403, { code: 'own_entrant' }),
          (route) => {
            awards = [FIRST, LONG, { ...JURY, recipients: ['n4', 'n1'] }];
            return route.fulfill({ json: awards[2] });
          },
        ]);
        await press(page, 'Jüri özel ödülü: ver');
        const drawer = page.getByRole('dialog', { name: 'Jüri özel ödülü: ver' });
        await expect(drawer.getByRole('button', { name: 'Deniz Örnek: ver' })).toHaveCount(0);
        await sound(page);
        await press(page, 'Bora Örnek: ver');
        await expect(drawer.getByRole('alert')).toContainText('başka bir yönetici yapar');
        await expect(drawer.getByRole('alert')).toBeInViewport();
        await sound(page);
        await press(page, `${LONG_NAME}: ver`);
        await expect(drawer.getByText(`Verildi: Deniz Örnek, ${LONG_NAME}`)).toBeVisible();
        await expect(drawer.getByRole('region', { name: 'Katılımcı' })).toBeFocused();
        expect(sent).toEqual([{ entrantId: 'n2' }, { entrantId: 'n1' }]);
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();

        await answers(page, '/v1/competitions/c1/awards/a3/recipients/n4', 'DELETE', [
          (route) => {
            awards = [FIRST, LONG, { ...JURY, recipients: ['n1'] }];
            return route.fulfill({ json: awards[2] });
          },
        ]);
        await press(page, 'Deniz Örnek: "Jüri özel ödülü" ödülünü geri al');
        await expect(given).not.toContainText('Deniz Örnek');
        await expect(given).toContainText(LONG_NAME);
        await sound(page);
      });

      test('önizleme kimin ne aldığını yazar', async ({ page, baseURL }) => {
        await open(page, baseURL!, { theme });
        await press(page, 'Yeniden ilan et…');
        const drawer = page.getByRole('dialog', { name: 'Sonuç ilanı' });
        await expect(
          drawer.getByRole('table', { name: 'Önizleme' }).getByText('Birincilik'),
        ).toHaveCount(2);
        const notes = drawer.getByRole('list', { name: 'İlandan önce' });
        await expect(notes).toContainText(`2 ödülü alan yok: ${LONG_AWARD}, Jüri özel ödülü.`);
        await expect(notes).toContainText('Elle ödül verilen 1 kişi sonuçta yok');
        await sound(page);
      });

      test('derece sertifikaları gönderilir, kayıp yanıt ikinci kez göndermez', async ({
        page,
        baseURL,
      }) => {
        await open(page, baseURL!, { theme });
        await press(page, 'Üret ve gönder…');
        const question = page.getByRole('alertdialog');
        await expect(question).toContainText(
          'En çok 2 kişiye 2 sertifika üretilir ve e-postayla gönderilir.',
        );
        await expect(question).toContainText('Sonraki sürümlerde yeniden sorulmaz');
        await expect(question).toContainText('İlan edilmemiş değişiklikler sertifikaya girmez.');
        await sound(page);
        lose = true;
        await press(page, 'Üret ve gönder');
        await expect(question.getByRole('alert')).toContainText('kimseye ikinci kez gönderilmez');
        await expect(question.getByRole('alert')).toBeInViewport();
        await sound(page);
        certificates.work();
        certificates.post();
        await press(page, 'Üret ve gönder');
        await expect(question).toBeHidden();
        await expect(page.getByRole('list', { name: 'Gönderimin sonucu' })).toContainText(
          '2 sertifika değişmedi',
        );
        certificates.work();
        certificates.post();
        expect([...certificates.mailed].sort()).toEqual(['t-n1', 't-n2']);
        await expect(page.getByRole('list', { name: 'Sertifika şablonları' })).toContainText(
          '2 geçerli · posta: 2 gönderildi',
        );
        const list = page.getByRole('region', { name: 'Verilen sertifikalar' });
        await list.getByRole('button', { name: 'Göster' }).focus();
        await page.keyboard.press('Enter');
        await expect(list).toContainText(LONG_NAME);
        await expect(list).toContainText('Posta: gönderildi');
        await sound(page);

        await press(page, `${LONG_NAME}, Birincilik: eylemler`);
        await page.getByRole('menuitem', { name: 'Yeniden ver…' }).press('Enter');
        await expect(question).toContainText('Eskisi iptal edilir.');
        await sound(page);
        await press(page, 'Yeniden ver');
        await expect(question).toBeHidden();
        await expect(page.getByText('2 geçerli · 1 hazırlanıyor').first()).toBeVisible();
      });

      test('üretilemeyenin nedeni yazar, ödülün şablonu seçilir', async ({ page, baseURL }) => {
        await open(page, baseURL!, { theme, mailOn: false });
        certificates.breakTicket('t-n1', 'invalid_input');
        certificates.issue();
        certificates.work();
        await page.reload();
        const failed = page.getByRole('list', { name: 'Üretilemeyen sertifikalar' });
        await expect(failed).toContainText(LONG_NAME);
        await expect(failed).toContainText('Kişinin bilgisi ya da şablon uygun değil');
        await expect(page.getByText('Derece sertifikası postası kapalı')).toBeVisible();
        await sound(page);

        await press(page, `${LONG_AWARD}: şablon seç`);
        const drawer = page.getByRole('dialog', { name: `${LONG_AWARD}: sertifika şablonu` });
        await expect(drawer.getByRole('radio', { name: /Varsayılan Derece/ })).toBeEnabled();
        await expect(drawer.getByRole('radio', { name: /Katılım/ })).toBeDisabled();
        await sound(page);
        await drawer.getByRole('radio', { name: new RegExp(LONG_TEMPLATE) }).check();
        lose = true;
        await press(page, 'Uygula');
        await expect(drawer.getByRole('alert')).toBeInViewport();
        await page.keyboard.press('Escape');
        await expect(drawer).toBeHidden();
        await expect(page.getByRole('list', { name: 'Sertifika şablonları' })).toContainText(
          `${LONG_TEMPLATE} · ödülün şablonu`,
        );
        await sound(page);
      });
    });
  }

  test('ödülsüz ilanda sertifika istenmez, nedeni yazar', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, baseURL!);
    awarded = false;
    await page.reload();
    await expect(page.getByText('İlan edilen sonuçta ödül yok.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Üret ve gönder…' })).toHaveCount(0);
    await sound(page);
  });

  for (const width of [768, 1024, 1280]) {
    test(`taşma yok, ${width}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, baseURL!);
      await expect(page.getByRole('list', { name: 'Ödüller' })).toContainText(LONG_AWARD);
      await expect(page.getByRole('list', { name: 'Sertifika şablonları' })).toBeVisible();
      await fits(page);
      await press(page, 'Jüri özel ödülü: ver');
      await expect(page.getByRole('button', { name: `${LONG_NAME}: ver` })).toBeVisible();
      await fits(page);
      await page.keyboard.press('Escape');
      await press(page, 'Ödül ekle');
      await expect(page.getByLabel('Ödülün adı')).toBeVisible();
      await fits(page);
    });
  }

  test('sertifikaları okuyamayan düzenleyici yalnız şablonları seçer', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await open(page, baseURL!, { reader: { edit: true } });
    const templates = page.getByRole('list', { name: 'Sertifika şablonları' });
    await expect(templates).toContainText('Varsayılan şablon');
    await expect(page.getByRole('button', { name: 'Üret ve gönder…' })).toHaveCount(0);
    await press(page, 'Hepsi için seç: bütün ödüllerin şablonu');
    const drawer = page.getByRole('dialog', { name: 'Bütün ödüller: sertifika şablonu' });
    await drawer.getByRole('radio', { name: new RegExp(LONG_TEMPLATE) }).check();
    await press(page, 'Uygula');
    await expect(drawer).toBeHidden();
    await expect(templates).toContainText(`${LONG_TEMPLATE} · yarışmanın şablonu`);
    await sound(page);
  });

  test('ödülü olmayan core: yarışmada iz yok', async ({ page, baseURL }) => {
    await open(page, baseURL!, { known: false });
    await expect(page.getByRole('list', { name: 'Sürümler' })).toBeVisible();
    await settle(page);
    await expect(page.getByRole('button', { name: 'Ödül ekle' })).toHaveCount(0);
    await expect(page.getByText('Derece sertifikaları')).toHaveCount(0);
  });
});
