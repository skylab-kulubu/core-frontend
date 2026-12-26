import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { coreCallUrl } from '../../src/test/core-call';
import { fileOf, settingsOf, submissionCore, versionOf } from '../../src/test/submission-core';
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
 * What the Entrants hand in, against a stand-in core, on a narrow phone (320) by keyboard with axe
 * (WCAG 2.2 AA, dark and light): one is refused with its reason and the next that waits opens, one
 * is sent for who sent nothing, a version is emptied with where else its file stays, and the close
 * is moved. Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/competition-submissions.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  timezoneId: 'Europe/Istanbul',
  video: 'off',
});

const EVENT = {
  id: 'e1',
  name: 'Oyun Geliştirme Yarışması',
  description: '',
  location: 'YTÜ Davutpaşa',
  ownerTeam: 'GAMELAB',
  status: 'published',
  active: true,
  capacity: 40,
  ranked: true,
  startDate: '2026-12-20T18:00:00+03:00',
  endDate: '2026-12-27T21:00:00+03:00',
  createdAt: '2026-09-20T10:00:00Z',
  updatedAt: '2026-09-20T10:00:00Z',
  viewer: { via: 'privileged', can: VIEWER_ALL },
};
const LONG = 'Abdurrahman Karaoğlu-Büyükçekmecelioğlu';
const FILE = fileOf('m1', 'karaoglu_buyukcekmecelioglu_oyun_son_surum_v2_final.zip', 'clean');
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000073',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

for (const theme of ['dark', 'light'] as const) {
  test(`teslimleri karara bağla, adına gönder, kaldır, uzat; 320, klavyeyle, ${theme}`, async ({
    page,
    baseURL,
  }) => {
    // axe on every step
    test.slow();
    const submissions = submissionCore({
      people: [
        { id: 'n1', displayName: LONG },
        { id: 'n2', displayName: 'Bora Örnek' },
        { id: 'n3', displayName: 'Ceyda Örnek' },
      ],
      settings: settingsOf({ closesAt: '2026-12-21T20:59:00Z' }),
      versions: [
        versionOf('n1', 1, { files: [FILE] }),
        versionOf('n1', 2, { files: [FILE, fileOf('m2', 'sunum.pdf', 'rejected')] }),
        versionOf('n2', 1),
      ],
    });
    const core = standInCore({
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
      },
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/events': [EVENT],
      '/v1/events/e1': EVENT,
    });
    await listen(core, PORT);
    try {
      await page.route(
        (url) => /\/v1\/(competitions\/c1|events\/e1\/competitions)(\/|$)/.test(url.pathname),
        async (route) => {
          const request = route.request();
          const { pathname, search } = new URL(request.url());
          const { status, json } = submissions.answer(
            request.method(),
            coreCallUrl(pathname + search),
            request.postData() ? request.postDataJSON() : undefined,
          );
          await (status === 204 ? route.fulfill({ status }) : route.fulfill({ status, json }));
        },
      );
      const sound = async (within = 'main') => {
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        ).toBeLessThanOrEqual(0);
        await settle(page);
        const { violations } = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .include(within)
          .analyze();
        expect(violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
      };

      await page.setViewportSize({ width: 320, height: 720 });
      await prefer(page, theme);
      await signIn(page, baseURL!, YK);
      await page.goto('/events/e1/competition');
      await expect(page.getByText(/^Teslim 21 Ara.* kapandı\./)).toBeVisible();
      const drawer = page.locator('[data-slot="drawer-content"]');
      const rowOf = (name: string, state: string) =>
        page.getByRole('button', { name: `${name}: ${state}` });
      /** Once their versions are read: it starts from the newest. */
      const sendFor = async () => {
        const button = drawer.getByRole('button', { name: 'Adına teslim et…' });
        await expect(button).not.toHaveAttribute('aria-disabled', 'true');
        await button.press('Enter');
      };
      await sound();

      await rowOf(LONG, 'bekliyor').press('Enter');
      await expect(drawer).toHaveAccessibleName(LONG);
      await drawer.getByLabel('Neden').fill('Oyun açılmıyor');
      await sound('[role=dialog]');
      await drawer.getByRole('button', { name: 'Reddet' }).press('Enter');
      await expect(drawer).toHaveAccessibleName('Bora Örnek');
      await expect(drawer.getByRole('region', { name: 'Bora Örnek, 1. sürüm' })).toBeFocused();
      expect(submissions.versions('n1')[0]).toMatchObject({
        status: 'rejected',
        statusReason: 'Oyun açılmıyor',
      });
      await drawer.getByRole('button', { name: 'Önceki' }).press('Enter');

      await drawer.getByRole('button', { name: 'İçeriği kaldır: 2. sürüm' }).press('Enter');
      const question = page.getByRole('alertdialog');
      await expect(question).toContainText(`${FILE.name}: 1. sürümde de var.`);
      await sound('[role=alertdialog]');
      await question.getByRole('button', { name: 'İçeriği kaldır' }).press('Enter');
      await expect(question).toBeHidden();
      await expect(drawer.getByText('İçeriği kaldırıldı.')).toBeVisible();
      await sound('[role=dialog]');
      await drawer.getByRole('button', { name: 'Sonraki' }).press('Enter');
      await expect(drawer).toHaveAccessibleName('Bora Örnek');
      await drawer.getByLabel('Neden').fill('Sunum eksik');
      await sendFor();
      await question.getByRole('button', { name: 'Değişiklikleri sil' }).press('Enter');
      await expect(
        drawer.getByRole('form', { name: 'Bora Örnek: adına teslim' }).locator(':focus'),
      ).toHaveCount(1);
      submissions.sends(versionOf('n2', 2));
      await drawer.getByRole('button', { name: 'Adına teslim et' }).press('Enter');
      await expect(drawer.getByText('2. sürüm geldi')).toBeVisible();
      await sound('[role=dialog]');
      await drawer.getByRole('button', { name: 'Son sürüme bak' }).press('Enter');
      await expect(drawer.getByRole('region', { name: 'Bora Örnek, 2. sürüm' })).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();

      await page.getByRole('button', { name: /^Teslim yok/ }).press('Enter');
      await rowOf('Ceyda Örnek', 'teslim yok').press('Enter');
      await sendFor();
      await drawer.getByLabel('Bağlantı 1').fill('https://oyun.example.org/ceyda');
      await sound('[role=dialog]');
      await drawer.getByLabel('Bağlantı 1').press('Enter');
      await expect(drawer.getByRole('region', { name: 'Ceyda Örnek, 1. sürüm' })).toBeFocused();
      await expect(drawer.getByText(/geç · düzenleyici gönderdi/)).toBeVisible();
      await page.keyboard.press('Escape');

      await page.getByRole('button', { name: 'Teslim ayarı' }).press('Enter');
      await drawer.getByLabel('Son teslim', { exact: true }).fill('25.12.2099 23:59');
      await expect(drawer.getByText(/Teslim yeniden açılır/)).toBeVisible();
      await sound('[role=dialog]');
      await drawer.getByRole('button', { name: 'Kaydet' }).press('Enter');
      await expect(drawer).toBeHidden();
      await expect(page.getByText(/^Teslim açık, 25 Ara.* biter\./)).toBeVisible();
      await sound();
    } finally {
      await close(core);
    }
  });
}
