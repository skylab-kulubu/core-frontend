import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import { ADMIN, EVENT, READS } from './support/list-records';
import { close, listen, signIn, standInCore } from './support/stand-in';

/**
 * Where the keyboard is on an Event's Sertifikalar tab after a command: in the window that asked
 * while it is open, then on the row, or on the tab once the row is gone. A real browser takes the
 * keyboard off a button that goes off while its request runs; jsdom leaves it there.
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/certificate-focus.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: 'off',
});

type Row = { recipientName: string; revokedAt?: string };
const LIST = `/v1/events/${EVENT}/certificates`;
const ROWS = READS[LIST] as Row[];
const ADA = ROWS[0].recipientName;
const REVOKED = ROWS.map((row, i) =>
  i ? row : { ...row, revokedAt: '2026-12-01T10:00:00Z', mail: undefined },
);

const menu = (page: Page, region: string) =>
  page.getByRole('region', { name: region }).getByRole('button', { name: `${ADA}: eylemler` });

/** Answers a write late enough for its button to go off first. */
async function answer(page: Page, path: string, status: number, taken?: () => void) {
  await page.route(path, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 600));
    if (status < 400) taken?.();
    await route.fulfill({ status, json: { status } });
  });
}

/** The keyboard is in the open window, and Tab goes round inside it. */
async function staysInside(page: Page, role: 'alertdialog' | 'dialog') {
  const inside = () =>
    page.evaluate(
      (of) => Boolean(document.activeElement?.closest(`[role="${of}"]`)),
      role as string,
    );
  await expect.poll(inside).toBe(true);
  for (let press = 0; press < 6; press += 1) {
    await page.keyboard.press('Tab');
    await expect.poll(inside, { message: `Tab ${press + 1}` }).toBe(true);
  }
}

test.describe('Sertifikalar sekmesinde klavye', () => {
  test.describe.configure({ mode: 'default' });
  let core: http.Server;
  let rows: unknown[];

  test.beforeAll(async () => {
    core = standInCore({ ...READS, [LIST]: () => rows });
    await listen(core, PORT);
  });
  test.afterAll(async () => {
    await close(core);
  });
  test.beforeEach(async ({ page, baseURL }) => {
    rows = ROWS;
    await signIn(page, baseURL!, ADMIN);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(`/events/${EVENT}/certificates`);
    await expect(menu(page, 'Verilen sertifikalar')).toBeVisible({ timeout: 15_000 });
  });

  async function revoke(page: Page) {
    await menu(page, 'Verilen sertifikalar').click();
    await page.getByRole('menuitem', { name: 'İptal et' }).click();
    const question = page.getByRole('alertdialog');
    const action = question.getByRole('button', { name: 'Sertifikayı iptal et' });
    await action.focus();
    await page.keyboard.press('Enter');
    return question;
  }

  test('reddedilen iptalde pencerede kalır, sonra satırın menüsüne döner', async ({ page }) => {
    await answer(page, '**/v1/certificates/*/revoke', 409);
    const question = await revoke(page);
    await expect(question.getByRole('alert')).toBeVisible();
    await staysInside(page, 'alertdialog');
    await page.keyboard.press('Escape');
    await expect(question).toBeHidden();
    await expect(menu(page, 'Verilen sertifikalar')).toBeFocused();
  });

  test('reddedilen iptalden sonra satır gitmişse sekmeye geçer', async ({ page }) => {
    await answer(page, '**/v1/certificates/*/revoke', 409);
    const question = await revoke(page);
    await expect(question.getByRole('alert')).toBeVisible();
    rows = ROWS.slice(1);
    await page.keyboard.press('Escape');
    await expect(menu(page, 'Verilen sertifikalar')).toBeHidden();
    await expect(page.locator('[tabindex="-1"]:focus').getByRole('region')).not.toHaveCount(0);
  });

  test('başarılı iptalden sonra satırın menüsüne döner', async ({ page }) => {
    await answer(page, '**/v1/certificates/*/revoke', 200, () => {
      rows = REVOKED;
    });
    const question = await revoke(page);
    await expect(question).toBeHidden();
    const list = page.getByRole('region', { name: 'Verilen sertifikalar' });
    // The chip on the row; the view's own button carries its count too
    await expect(list.getByText('İptal', { exact: true })).toHaveCount(1);
    await expect(menu(page, 'Verilen sertifikalar')).toBeFocused();
  });

  test('iptal edilen satır görünümden çıkınca sekmeye geçer', async ({ page }) => {
    await answer(page, '**/v1/certificates/*/revoke', 200, () => {
      rows = REVOKED;
    });
    const list = page.getByRole('region', { name: 'Verilen sertifikalar' });
    await list.getByRole('button', { name: /^Geçerli/ }).click();
    const question = await revoke(page);
    await expect(question).toBeHidden();
    await expect(menu(page, 'Verilen sertifikalar')).toBeHidden();
    await expect(page.locator('[tabindex="-1"]:focus').getByRole('region')).not.toHaveCount(0);
  });

  test('reddedilen Elle ver penceresinde kalır', async ({ page }) => {
    await answer(page, `**${LIST}/issue`, 409);
    await menu(page, 'Katılımcılar').click();
    await page.getByRole('menuitem', { name: 'Elle ver' }).click();
    const window = page.getByRole('dialog', { name: 'Elle sertifika ver' });
    await window.getByRole('textbox').fill('Raporluydu');
    await window.getByRole('button', { name: 'Ver', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(window.getByRole('alert')).toBeVisible();
    await staysInside(page, 'dialog');
    await page.keyboard.press('Escape');
    await expect(window).toBeHidden();
    await expect(menu(page, 'Katılımcılar')).toBeFocused();
  });
});
