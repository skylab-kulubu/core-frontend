import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { coreCallUrl } from '../../src/test/core-call';
import { judgeOf, judgingCore } from '../../src/test/judging-core';
import { versionOf } from '../../src/test/submission-core';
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
 * How judges score a Stage, against a stand-in core, on a narrow phone (320) by keyboard with axe
 * (WCAG 2.2 AA, dark and light): the scoring is handed to them, the criteria are written, and one is
 * changed with its reason once they have scored; then a judge is assigned and another left out.
 * Runs like a11y.spec.ts:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/competition-judging.spec.ts --project=chromium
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
const YK = {
  id: 'aaaaaaaa-0000-4000-8000-000000000073',
  first: 'Yasemin',
  last: 'Kurul',
  groups: ['/UYELER/YK'],
};

for (const theme of ['dark', 'light'] as const) {
  test(`puanlamayı jüriye ver, kriter yaz, sırala; 320, klavyeyle, ${theme}`, async ({
    page,
    baseURL,
  }) => {
    // axe on every step
    test.slow();
    const judging = judgingCore({
      people: [
        { id: 'n1', displayName: LONG },
        { id: 'n2', displayName: 'Bora Örnek' },
      ],
      versions: [versionOf('n1'), versionOf('n2')],
      stage: { strategy: 'manual', config: {} },
      judges: [judgeOf('j1', 'Bir Önceki Jüri', { revokedAt: '2026-12-21T09:00:00Z' })],
      accounts: [{ userId: 'u8', name: 'Grace Deneme', email: 'g***@std.yildiz.edu.tr' }],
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
        (url) =>
          /\/v1\/(competitions\/c1|competition-strategies|events\/e1\/competitions)(\/|$)/.test(
            url.pathname,
          ),
        async (route) => {
          const request = route.request();
          const { pathname, search } = new URL(request.url());
          const { status, json } = judging.answer(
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
      const drawer = page.locator('[data-slot="drawer-content"]');
      const question = page.getByRole('alertdialog');
      const commands = page.getByRole('group', { name: 'Yarışma komutları' });
      const pick = async (button: string, item: string, within: Page | Locator = page) => {
        await within.getByRole('button', { name: button }).press('Enter');
        await page.getByRole('menuitem', { name: item }).press('Enter');
      };

      await pick('Diğer eylemler', 'Puanlama…', commands);
      await drawer.getByLabel('Yöntem').selectOption('Jüri: ağırlıklı kriterler');
      await drawer.getByLabel('Neden').fill('Puanı jüri verecek');
      await sound('[role=dialog]');
      await drawer.getByRole('button', { name: 'Kaydet' }).press('Enter');
      await expect(drawer).toBeHidden();
      await expect(page.getByText('Henüz kriter yok; jüri puan veremez')).toBeVisible();

      await page.getByRole('button', { name: 'Kriter ekle' }).press('Enter');
      await drawer.getByLabel('Ad').fill('Oynanış');
      await drawer.getByLabel('Ağırlık').fill('3');
      await sound('[role=dialog]');
      await drawer.getByLabel('Ağırlık').press('Enter');
      await expect(drawer.getByLabel('Ad')).toHaveValue('');
      await expect(drawer.getByLabel('Ad')).toBeFocused();
      await page.keyboard.type('Görsel ve işitsel sanat yönetmenliği');
      await page.keyboard.press('Enter');
      await expect(drawer.getByLabel('Ad')).toHaveValue('');
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();

      const [first, second] = judging.items();
      judging.gives({
        judgeId: 'j1',
        submissionId: 'n1-v1',
        points: { [first.id]: 8.5, [second.id]: 7 },
      });
      judging.gives({ judgeId: 'j1', submissionId: 'n2-v1', points: { [first.id]: 6 } });
      await pick('Diğer eylemler', 'Yenile', commands);
      await expect(page.getByText('Eksik puanlandı')).toBeVisible();
      await sound();

      await pick(`${second.name} kriteri: eylemler`, 'Yukarı taşı');
      await question.getByLabel('Neden').fill('Eşitliği o bozsun');
      await sound('[role=alertdialog]');
      await question.getByRole('button', { name: 'Taşı' }).press('Enter');
      await expect(question).toBeHidden();
      await expect(
        page.getByRole('list', { name: 'Kriterler' }).getByRole('listitem').first(),
      ).toContainText(second.name);

      await pick('Oynanış kriteri: eylemler', 'Düzenle');
      await drawer.getByLabel('En yüksek puan').fill('5');
      await expect(drawer.getByText(/dışında kalan puan sayılmaz/)).toBeVisible();
      await drawer.getByLabel('Neden').fill('5 üzerinden');
      await sound('[role=dialog]');
      await drawer.getByRole('button', { name: 'Kaydet' }).press('Enter');
      await expect(drawer).toBeHidden();
      await expect(page.getByText('Ağırlık 3 · 1–5')).toBeVisible();

      await page.getByRole('button', { name: 'Jüri ekle' }).press('Enter');
      await drawer.getByRole('searchbox').fill('grace');
      await sound('[role=dialog]');
      await drawer.getByRole('button', { name: /Grace Deneme/ }).press('Enter');
      await sound('[role=alertdialog]');
      await question.getByRole('button', { name: 'Jüri yap' }).press('Enter');
      await expect(drawer).toBeHidden();
      await expect(page.getByText('0 / 2 puanladı')).toBeVisible();
      await pick('Bir Önceki Jüri: eylemler', 'Puanları sayılmasın…');
      await question.getByLabel('Neden').fill('Herkese aynı puanı verdi');
      await sound('[role=alertdialog]');
      await question.getByRole('button', { name: 'Sayılmasın' }).press('Enter');
      await expect(question).toBeHidden();
      await expect(page.getByText('Puanları sayılmıyor', { exact: true })).toBeVisible();
      await sound();
      await page
        .getByRole('group', { name: 'Jüriyi göster' })
        .getByRole('button', { name: /^Teslimler/ })
        .press('Enter');
      await page.getByRole('button', { name: `${LONG}: 1 jüriden 0 puanladı` }).press('Enter');
      await expect(drawer.getByText('Bekliyor')).toBeVisible();
      await sound('[role=dialog]');
      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await sound();

      await page.getByRole('button', { name: `${LONG}: bekliyor` }).press('Enter');
      await expect(drawer.getByText(/teslimin jüri puanı sayılmaz/)).toBeVisible();
      await sound('[role=dialog]');
    } finally {
      await close(core);
    }
  });
}
