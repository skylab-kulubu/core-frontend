import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import {
  ADMIN,
  EVENT,
  HANDOFF_TARGETS,
  MEETING,
  PERSON,
  PERSON_TICKETS,
  READS,
  REPORT,
  SEASON,
  TASK,
  TEAM,
} from './support/list-records';
import { close, listen, prefer, signIn, standInCore } from './support/stand-in';

/**
 * Every list of the panel at tablet widths, with the menu beside it: the name keeps room to be
 * read, no header or cell runs into the next one, and the page does not scroll sideways. One load
 * a page; the window is then resized.
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/list-widths.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: 'off',
});

const WIDTHS = [768, 820, 1024];
const NAME_PX = 160;

const team = `/my-teams/${TEAM}`;
/** `press` is a view of the page that has no address. */
const PAGES: { path: string; press?: string }[] = [
  { path: '/events' },
  { path: '/users' },
  { path: `/users/${PERSON}?tab=biletler` },
  { path: `/users/${PERSON}?tab=gruplar` },
  { path: '/groups' },
  { path: `/groups/${TEAM}/members` },
  { path: `/groups/${TEAM}/members`, press: 'Davetler' },
  { path: `/groups/${TEAM}/roles` },
  { path: `/groups/${TEAM}/audit` },
  { path: '/seasons' },
  { path: `/seasons/${SEASON}?bolum=etkinlikler` },
  { path: '/urls?view=all' },
  { path: '/news' },
  { path: '/news/queue' },
  { path: '/news/site' },
  { path: '/apps' },
  { path: '/apps/skynotify?bolum=atamalar' },
  { path: '/apps/skynotify?bolum=denetim' },
  { path: '/certificates/defaults' },
  { path: '/certificates/fonts' },
  { path: '/map-regions' },
  { path: '/handoff-targets' },
  { path: '/memberships' },
  { path: '/access-reviews' },
  { path: `/access-reviews?panel=${TEAM}` },
  { path: '/problem-reports' },
  { path: `/problem-reports?panel=${REPORT}` },
  { path: '/my-teams/requests' },
  { path: `${team}/members` },
  { path: `${team}/meetings` },
  { path: `${team}/meetings/${MEETING}` },
  { path: `${team}/meetings`, press: 'Tutanaklar' },
  { path: `${team}/tasks` },
  { path: `${team}/tasks/${TASK}` },
  { path: `${team}/polls` },
  { path: `/events/${EVENT}/participants` },
  { path: `/events/${EVENT}/certificates` },
  { path: `/events/${EVENT}/checkin` },
];

/** What is wrong with the lists on screen, and each one's name width. */
function measure(page: Page) {
  return page.evaluate((least) => {
    const wrong: string[] = [];
    const names: number[] = [];
    const lists = [...document.querySelectorAll<HTMLElement>('[data-slot="data-list"]')].filter(
      (list) => list.clientWidth,
    );
    for (const list of lists) {
      const rows = [
        ...list.querySelectorAll<HTMLElement>(
          '[data-slot="data-list-header"], [data-slot="data-list-row"]',
        ),
      ];
      for (const row of rows) {
        const cells = [...row.children].filter(
          (cell): cell is HTMLElement => cell instanceof HTMLElement && cell.clientWidth > 0,
        );
        cells.forEach((cell, i) => {
          // What does not fit is written past the cell; the gap to the next one is 12px
          const over = cell.scrollWidth - cell.clientWidth;
          if (over > (i === cells.length - 1 ? 1 : 12)) {
            wrong.push(`${cell.textContent?.trim().slice(0, 30)}: ${over}px taşıyor`);
          }
        });
        if (row.dataset.slot !== 'data-list-row') continue;
        for (const value of row.querySelectorAll('[data-slot="data-list-under-name"] *')) {
          if (value.clientWidth && value.scrollWidth > value.clientWidth + 1) {
            wrong.push(`${value.textContent?.trim().slice(0, 30)}: adın altında kesiliyor`);
          }
        }
        const name = row.querySelector('[data-slot="data-list-title"]')?.closest('[role="cell"]');
        const width = Math.round((name ?? cells[0]).getBoundingClientRect().width);
        names.push(width);
        if (width < least) wrong.push(`${row.textContent?.trim().slice(0, 30)}: ad ${width}px`);
      }
    }
    const sideways = document.documentElement.scrollWidth - window.innerWidth;
    if (sideways > 0) wrong.push(`sayfa ${sideways}px yana kayıyor`);
    return { name: Math.min(...names), wrong };
  }, NAME_PX);
}

/** What the lists' rows and headers let one press: boxes, buttons, links. */
function controls(page: Page) {
  return page.locator('[data-slot="data-list"]').evaluateAll((lists) => {
    const labels = lists
      .flatMap((list) => [...list.querySelectorAll<HTMLElement>('input, button, a[href]')])
      .filter((control) => control.checkVisibility() && control.getBoundingClientRect().width > 0)
      .map((control) => control.getAttribute('aria-label') ?? control.textContent?.trim() ?? '');
    return [...new Set(labels)].sort();
  });
}

test.describe('Listeler tablet genişliğinde', () => {
  test.describe.configure({ mode: 'default' });
  let core: http.Server;

  test.beforeAll(async () => {
    core = standInCore(READS);
    await listen(core, PORT);
  });
  test.afterAll(async () => {
    await close(core);
  });

  for (const { path, press } of PAGES) {
    const name = `${path.replaceAll(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '…')}${press ? ` ${press}` : ''}`;
    test(name, async ({ page, baseURL }) => {
      await prefer(page, 'dark');
      await signIn(page, baseURL!, ADMIN);
      await page.route('**/api/handoff-targets', (route) =>
        route.fulfill({ json: HANDOFF_TARGETS }),
      );
      await page.route('**/v1/tickets/search', (route) => route.fulfill({ json: PERSON_TICKETS }));
      // First as wide as a list with every column, for what one can press there
      await page.setViewportSize({ width: 1600, height: 900 });
      await page.goto(path);
      const row = page.locator('[data-slot="data-list-row"]').first();
      if (press) {
        const view = page.getByRole('button', { name: press });
        await view.click({ timeout: 15_000 });
        await expect(view).toHaveAttribute('aria-pressed', 'true');
      }
      await expect(row).toBeVisible({ timeout: 15_000 });
      const wide = await controls(page);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        if (process.env.LIST_SHOTS) {
          await page.waitForTimeout(400);
          await page.screenshot({
            path: `${process.env.LIST_SHOTS}/${name.replaceAll(/[^\w-]+/g, '_')}-${width}.png`,
          });
          const here = await controls(page);
          const gone = wide.filter((label) => !here.includes(label));
          console.log(width, name, JSON.stringify({ ...(await measure(page)), gone }));
          continue;
        }
        await expect
          .poll(async () => (await measure(page)).wrong, { message: `${width}px`, timeout: 3000 })
          .toEqual([]);
        expect(await controls(page), `${width}px`).toEqual(expect.arrayContaining(wide));
      }
    });
  }

  test('katılımcılar her genişlikte seçilebilir', async ({ page, baseURL }) => {
    await signIn(page, baseURL!, ADMIN);
    await page.setViewportSize({ width: WIDTHS[0], height: 900 });
    await page.goto(`/events/${EVENT}/participants`);
    const all = page.getByRole('checkbox', { name: 'Sayfadakilerin hepsini seç' });
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expect(all).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole('checkbox', { name: / seç$/ })).toHaveCount(5);
    }
  });

  test('adın altındaki yazı satırı açar', async ({ page, baseURL }) => {
    await signIn(page, baseURL!, ADMIN);
    await page.setViewportSize({ width: WIDTHS[0], height: 900 });
    await page.goto('/groups');
    const under = page.locator('[data-slot="data-list-under-name"]').first();
    await expect(under).toBeVisible({ timeout: 15_000 });
    const box = await under.boundingBox();
    await page.mouse.click(box!.x + 20, box!.y + box!.height / 2);
    await expect(page).toHaveURL(/[?&]panel=/);
  });

  // Not a list: the code beside the meeting left its card a few letters wide
  test('/my-teams/…/meetings/… bilgi kartı', async ({ page, baseURL }) => {
    await prefer(page, 'dark');
    await signIn(page, baseURL!, ADMIN);
    await page.setViewportSize({ width: 1024, height: 900 });
    await page.goto(`${team}/meetings/${MEETING}`);
    const code = page.getByRole('heading', { name: 'Yoklama kodu' });
    await expect(code).toBeVisible({ timeout: 15_000 });
    const card = page.getByRole('heading', { name: /^Haftalık değerlendirme toplantısı ·/ });
    for (const menu of ['acik', 'kapali']) {
      if (menu === 'kapali')
        await page.getByRole('button', { name: 'Kenar çubuğunu daralt' }).click();
      for (const width of [768, 1024, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        const measured = async () => {
          const [info, beside] = [await card.boundingBox(), await code.boundingBox()];
          const apart = info!.x + info!.width <= beside!.x || info!.y + info!.height <= beside!.y;
          return { info: Math.round(info!.width), apart };
        };
        if (process.env.LIST_SHOTS) {
          await page.waitForTimeout(400);
          await page.screenshot({
            path: `${process.env.LIST_SHOTS}/toplanti-kaydi-${menu}-${width}.png`,
          });
          console.log(width, menu, JSON.stringify(await measured()));
          continue;
        }
        await expect
          .poll(async () => (await measured()).info, { message: `${menu}, ${width}px` })
          .toBeGreaterThan(220);
        expect((await measured()).apart, `${menu}, ${width}px`).toBe(true);
      }
    }
  });
});
