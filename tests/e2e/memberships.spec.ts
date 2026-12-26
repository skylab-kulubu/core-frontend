import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import { ADMIN, MEMBERSHIP_YEARS, OWN_UNPAID, PERSON, READS, TEAM } from './support/list-records';
import { close, listen, prefer, settle, signIn, standInCore } from './support/stand-in';

/**
 * The memberships page and its drawer on a phone, by keyboard and with axe, in both themes. Core
 * is a stand-in on the port the app's own server reads (see a11y.spec.ts for how to run it).
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: 'off',
});

const NAME = 'Ada Defne Örneksoyadoğlu';

test.describe('Üyelik (telefon, klavye, axe)', () => {
  let core: http.Server;
  test.beforeEach(async ({ page, baseURL }) => {
    core = standInCore({
      ...READS,
      '/v1/memberships/people': [
        { id: PERSON, name: NAME, email: 'a***@example.com', yearMember: false },
      ],
      '/v1/seasons': [{ id: MEMBERSHIP_YEARS[0].seasonId, name: '2026-2027' }],
    });
    await listen(core, PORT);
    await signIn(page, baseURL!, ADMIN);
    await page.setViewportSize({ width: 375, height: 812 });
  });
  test.afterEach(async () => {
    await close(core);
  });

  const problems = async (page: Page, within = 'main') => {
    await settle(page);
    const { violations } = await new AxeBuilder({ page })
      .include(within)
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze();
    return violations.flatMap((violation) =>
      violation.nodes.map((node) => `${violation.id}: ${node.html.slice(0, 200)}`),
    );
  };
  const overflow = (page: Page) =>
    page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

  for (const theme of ['dark', 'light'] as const) {
    test(`yanıt kaybolsa da tek kayıt (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
      page,
    }) => {
      await prefer(page, theme);
      const sent: { body: unknown; key: string | undefined }[] = [];
      await page.route(
        (url) => url.pathname.endsWith('/v1/memberships'),
        async (route) => {
          if (route.request().method() !== 'POST') return route.fallback();
          sent.push({
            body: route.request().postDataJSON(),
            key: route.request().headers()['idempotency-key'],
          });
          if (sent.length === 1) return route.abort('connectionreset');
          return route.fulfill({
            json: {
              replayed: true,
              membership: {
                id: 'm1',
                seasonId: MEMBERSHIP_YEARS[0].seasonId,
                state: 'active',
                userId: PERSON,
                name: NAME,
                email: 'a***@example.com',
                amountKurus: 2000,
                method: 'cash',
                receivedOn: MEMBERSHIP_YEARS[0].startsOn,
                recordedAt: new Date().toISOString(),
              },
            },
          });
        },
      );
      await page.goto('/memberships');
      await expect(page.getByRole('heading', { level: 1, name: 'Üyelik' })).toBeVisible();
      await expect(page.getByText(NAME)).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await problems(page)).toEqual([]);

      await page.getByRole('button', { name: 'Üye kaydet' }).focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Üye kaydet' });
      const search = drawer.getByRole('searchbox', { name: 'Kişi' });
      await expect(search).toBeFocused();
      expect(await problems(page, '[role=dialog]')).toEqual([]);
      await page.keyboard.type('ada');
      await expect(drawer.getByRole('button', { name: new RegExp(NAME) })).toBeVisible();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      const cash = drawer.getByRole('radio', { name: 'Elden' });
      await expect(cash).toBeFocused();
      await page.keyboard.press('Space');
      await expect(cash).toBeChecked();
      const save = drawer.getByRole('button', { name: 'Kaydet' });
      await save.focus();
      await page.keyboard.press('Enter');
      await expect(drawer.getByRole('alert')).toContainText('Yanıt gelmedi');
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await problems(page, '[role=dialog]')).toEqual([]);

      await drawer.getByRole('button', { name: 'Yeniden dene' }).focus();
      await page.keyboard.press('Enter');
      await expect(drawer.getByRole('status')).toContainText(`${NAME} kaydedildi`);
      await expect(search).toBeFocused();
      await expect(search).toHaveValue('');
      expect(await problems(page, '[role=dialog]')).toEqual([]);
      expect(sent).toHaveLength(2);
      expect(sent[0].key).toBeTruthy();
      expect(sent[1]).toEqual(sent[0]);

      await page.keyboard.press('Escape');
      await expect(drawer).toBeHidden();
      await expect(page.getByRole('button', { name: 'Üye kaydet' })).toBeFocused();
    });
  }

  test('aramada "Üye" etiketine basmak kişiyi seçer', async ({ page }) => {
    await page.route(
      (url) => url.pathname.endsWith('/v1/memberships/people'),
      (route) =>
        route.fulfill({
          json: [{ id: PERSON, name: NAME, email: 'a***@example.com', yearMember: true }],
        }),
    );
    await page.goto('/memberships');
    await page.getByRole('button', { name: 'Üye kaydet' }).click();
    const drawer = page.getByRole('dialog', { name: 'Üye kaydet' });
    await drawer.getByRole('searchbox', { name: 'Kişi' }).fill('ada');
    const tag = drawer.locator('[data-slot="list-item"]').getByText('Üye', { exact: true });
    await expect(tag).toBeVisible();
    await settle(page);
    // force: the press lands on the tag's place, whatever lies on top there
    await tag.click({ force: true });
    await expect(drawer.getByRole('button', { name: 'Kişiyi değiştir' })).toBeVisible();
  });

  test('yıl ayarı ve kayıt iptali klavyeyle sorulur', async ({ page }) => {
    await prefer(page, 'light');
    const writes: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET') writes.push(new URL(request.url()).pathname);
    });
    await page.goto('/memberships');
    await page.getByRole('button', { name: 'Yıl ayarı' }).focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog', { name: 'Yıl ayarı' });
    await expect(drawer.getByRole('combobox', { name: 'Yıl kaydı' })).toHaveValue(
      MEMBERSHIP_YEARS[0].seasonId,
    );
    const last = drawer.getByRole('textbox', { name: 'Son gün' });
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    await last.fill(soon.split('-').reverse().join('.'));
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(await problems(page, '[role=dialog]')).toEqual([]);
    await drawer.getByRole('button', { name: 'Kaydet' }).focus();
    await page.keyboard.press('Enter');
    const question = page.getByRole('alertdialog');
    await expect(question).toContainText(/^4 kişinin üyeliği .+ biter\. Kaydedilsin mi\?/);
    expect(await problems(page, '[role=alertdialog]')).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(question).toBeHidden();
    await page.keyboard.press('Escape');
    // The day typed is not saved: leaving asks
    await question.getByRole('button', { name: 'Değişiklikleri sil' }).click();
    await expect(drawer).toBeHidden();

    const menu = page.getByRole('button', { name: `${NAME}: eylemler` });
    await menu.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Yanlış kaydı iptal et' }).press('Enter');
    await expect(question).toContainText('Yalnız yanlış girilen kayıt için.');
    expect(await overflow(page)).toBeLessThanOrEqual(0);
    expect(await problems(page, '[role=alertdialog]')).toEqual([]);
    await question.getByRole('button', { name: 'Vazgeç' }).press('Enter');
    await expect(question).toBeHidden();
    await expect(menu).toBeFocused();
    expect(writes.filter((path) => /membership/.test(path))).toEqual([]);
  });

  for (const theme of ['dark', 'light'] as const) {
    test(`yenileme postası önizlemeden gönderilir (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
      page,
    }) => {
      await prefer(page, theme);
      await page.route(
        (url) => url.pathname.endsWith('/v1/users/me/capabilities'),
        async (route) => {
          const json = READS['/v1/users/me/capabilities'] as { can: Record<string, boolean> };
          await route.fulfill({
            json: { ...json, can: { ...json.can, 'membership.renewalMail': true } },
          });
        },
      );
      const [year, previousYear] = MEMBERSHIP_YEARS;
      const note = 'Kulüp odasında elden ya da havaleyle.\nIBAN: TR00 0000 0000 0000 0000 0000 00';
      let lastSent = { sentAt: '2026-09-03T09:00:00.123456+03:00', people: 120 };
      let recipients = 74;
      const sent: unknown[] = [];
      await page.route(
        (url) => url.pathname.endsWith('/v1/memberships/renewal-mail'),
        async (route) => {
          if (route.request().method() === 'POST') {
            sent.push(route.request().postDataJSON());
            // Somebody else was first
            lastSent = { sentAt: '2026-12-26T11:32:00.5+03:00', people: 74 };
            recipients = 0;
            return route.fulfill({
              status: 409,
              contentType: 'application/problem+json',
              json: { status: 409, code: 'membership_renewal_already_sent', lastSent },
            });
          }
          return route.fulfill({
            json: {
              year: { ...year, paymentNote: note },
              previousYear,
              recipients,
              withoutAccount: recipients ? 2 : 0,
              skipped: { renewed: 41, optedOut: 3, waiting: 74 - recipients, unreachable: 1 },
              lastSent,
            },
          });
        },
      );
      await page.goto('/memberships');
      const open = page.getByRole('button', { name: 'Yenileme postası gönder' });
      await expect(open).toBeVisible();
      await expect(page.getByRole('group', { name: 'Yenileme postası' })).toContainText('120 kişi');
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await problems(page)).toEqual([]);

      await open.focus();
      await page.keyboard.press('Enter');
      const question = page.getByRole('alertdialog');
      await expect(question).toHaveAccessibleName('74 kişiye yenileme postası gönderilsin mi?');
      await expect(question).toContainText("3 Eylül 2026'da 120 kişiye gönderildi.");
      await expect(question.getByRole('button', { name: 'Vazgeç' })).toBeFocused();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await problems(page, '[role=alertdialog]')).toEqual([]);

      const send = question.getByRole('button', { name: 'Gönder' });
      await send.focus();
      await page.keyboard.press('Enter');
      await expect(question.getByRole('alert')).toBeInViewport();
      await expect(question).toHaveAccessibleName('Yenileme postası gidecek kimse yok');
      await expect(send).toBeDisabled();
      await expect(question.getByRole('button', { name: 'Vazgeç' })).toBeFocused();
      expect(await problems(page, '[role=alertdialog]')).toEqual([]);
      expect(sent).toEqual([{ lastSentAt: '2026-09-03T09:00:00.123456+03:00' }]);
      await page.keyboard.press('Escape');
      await expect(question).toBeHidden();
      await expect(open).toBeFocused();
    });
  }

  for (const theme of ['dark', 'light'] as const) {
    test(`şerit, ekip listesi ve kişi kartı (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
      page,
    }) => {
      await prefer(page, theme);
      let own: unknown = OWN_UNPAID;
      await page.route(
        (url) => url.pathname.endsWith('/v1/users/me/membership'),
        (route) => route.fulfill({ json: own }),
      );
      const strip = page.getByText('2026–2027 üyeliğin yok. Yıllık ücret 20 TL.');
      await page.goto(`/groups/${TEAM}/members`);
      await expect(strip).toBeVisible();
      await expect(page.getByText('Üye değil', { exact: true })).toBeVisible();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await problems(page)).toEqual([]);
      // Over the page's heading, not on it
      const box = (await strip.boundingBox())!;
      const heading = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
      expect(box.y + box.height).toBeLessThanOrEqual(heading.y);
      // Two lines at most, the button beside them
      expect(box.height).toBeLessThanOrEqual(44);

      await page.getByRole('button', { name: 'Nasıl ödenir' }).focus();
      await page.keyboard.press('Enter');
      const note = page.getByRole('dialog', { name: 'Nasıl ödenir' });
      await expect(note).toContainText('IBAN');
      expect(await problems(page, '[role=dialog]')).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: 'Nasıl ödenir' })).toBeFocused();

      await page.getByRole('button', { name: /^Üye olmayanlar/ }).click();
      await expect(page.getByText('Üye değil', { exact: true })).toHaveCount(1);
      expect(await overflow(page)).toBeLessThanOrEqual(0);

      own = { ...OWN_UNPAID, status: 'member', reminder: false };
      await page.goto(`/users/${PERSON}`);
      await expect(page.getByRole('heading', { name: 'Üyelik' })).toBeVisible();
      await expect(page.getByText('Üye değil', { exact: true })).toBeVisible();
      await expect(page.getByText('İptal edildi')).toBeVisible();
      await expect(strip).toBeHidden();
      expect(await overflow(page)).toBeLessThanOrEqual(0);
      expect(await problems(page)).toEqual([]);
      await page.getByRole('button', { name: 'Üye kaydet' }).focus();
      await page.keyboard.press('Enter');
      const drawer = page.getByRole('dialog', { name: 'Üye kaydet' });
      await expect(drawer.getByText(NAME)).toBeVisible();
      expect(await problems(page, '[role=dialog]')).toEqual([]);
    });
  }

  test('şerit varken ekranı dolduran liste taşmaz (geniş ekran)', async ({ page }) => {
    await prefer(page, 'light');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.route(
      (url) => url.pathname.endsWith('/v1/users/me/membership'),
      (route) => route.fulfill({ json: OWN_UNPAID }),
    );
    await page.goto(`/groups/${TEAM}/members`);
    await expect(page.getByText(/üyeliğin yok/)).toBeVisible();
    await settle(page);
    const over = await page
      .getByRole('main')
      .evaluate((main) => main.scrollHeight - main.clientHeight);
    expect(over).toBeLessThanOrEqual(0);
  });
});
