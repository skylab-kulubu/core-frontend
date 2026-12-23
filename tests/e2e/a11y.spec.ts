import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import {
  APP_ALL,
  close,
  listen,
  prefer,
  settle,
  signIn,
  standInCore as sharedStandIn,
  TEAM_ALL,
} from './support/stand-in';

/**
 * Accessibility of the panel's main pages with axe-core (WCAG 2.0, 2.1 and 2.2, A and AA), in
 * Chromium, in the dark theme (the default) and the light one, as an ADMIN against a stand-in core
 * that answers every list empty. The panel is built with `NEXT_PUBLIC_API_URL` pointing at the
 * stand-in, like the other specs here:
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/a11y.spec.ts --project=chromium
 *
 * A violation that needs a design decision is listed in KNOWN (page, rule, a piece of the
 * element's HTML, the reason); any other violation fails the test. No rule is switched off there.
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

// `page: '*'` is every signed-in page (the shell around them).
const KNOWN: { page: string; rule: string; html: string; reason: string }[] = [
  {
    page: '*',
    rule: 'label-content-name-mismatch',
    html: 'aria-label="Kulüp konsolları"',
    reason:
      "skylcn-ui's console switcher (AppShell) is named 'Kulüp konsolları' but shows the current console's name; the shell is skylcn-ui's to change",
  },
];

const PERSON = 'aaaaaaaa-0000-4000-8000-000000000002';

/**
 * core's reads for an ADMIN whose club is empty: every decision yes (so the pages draw their
 * write buttons too), every list empty, every record a stub.
 */
function standInCore() {
  return sharedStandIn({
    '/v1/users/me/capabilities': {
      can: APP_ALL,
      otherTeams: { can: TEAM_ALL },
      noOwnerTeam: { can: TEAM_ALL },
      managedTeams: [],
      news: {
        mode: 'on',
        writableTeams: [],
        reviewTeams: [],
        canApprove: true,
        canManage: true,
        canReadAll: true,
        surfaces: [{ key: 'ana-site', name: 'Ana site' }],
      },
    },
    '/v1/users/me': {},
    [`/v1/users/${PERSON}`]: {
      id: PERSON,
      email: 'ada@example.com',
      firstName: 'Ada',
      lastName: 'Örnek',
      groups: [],
    },
    '/v1/team-audit-records': {
      items: [
        {
          id: 'r1',
          occurredAt: '2026-12-20T09:00:00Z',
          action: 'user.roles',
          outcome: 'pending',
          actor: { id: 'u2', displayName: 'Bora Örnek', basis: 'privileged' },
          before: { roles: ['forms:skyforms:access', 'skynotify:skynotify:suppressions:manage'] },
        },
      ],
      next: 'x',
    },
    '/v1/users/me/shell': { products: [] },
    '/v1/dashboard/summary': {
      generatedAt: new Date().toISOString(),
      timeZone: 'Europe/Istanbul',
      ownerTeams: [],
      events: { total: 0, upcoming: 0, live: 0, byMonth: [] },
      applications: { total: 0, members: 0, guests: 0, checkedIn: 0, daily: [] },
      eventStats: [],
      members: null,
    },
  });
}

/**
 * Each page by the h1 it draws when it works: an error scene or "no access" draws an h1 too, so
 * the name is what proves axe reads the page itself. The sign-in page shows a state of its own
 * (a plain /login goes on to Keycloak); `write` is a button only a writer sees.
 */
const PAGES: { name: string; path: string; h1: string; signedIn: boolean; write?: string }[] = [
  { name: 'giriş', path: '/login?error=access_denied', h1: 'Giriş yapılamadı', signedIn: false },
  { name: 'özet', path: '/dashboard', h1: 'Özet', signedIn: true },
  { name: 'etkinlikler', path: '/events', h1: 'Etkinlikler', signedIn: true },
  {
    name: 'kullanıcılar',
    path: '/users',
    h1: 'Kullanıcılar',
    signedIn: true,
    write: 'Kullanıcı ekle',
  },
  {
    name: 'kişi kartı, yetki geçmişi',
    path: `/users/${PERSON}?tab=gruplar`,
    h1: 'Ada Örnek',
    signedIn: true,
    write: 'Daha eski kayıtlar',
  },
  { name: 'gruplar', path: '/groups', h1: 'Gruplar', signedIn: true, write: 'Grup ekle' },
  { name: 'sezonlar', path: '/seasons', h1: 'Sezonlar', signedIn: true, write: 'Sezon ekle' },
  { name: 'haberler', path: '/news', h1: 'Haberler ve duyurular', signedIn: true },
  { name: 'kısa link', path: '/urls', h1: 'Kısa link', signedIn: true, write: 'Kısa link ekle' },
];

test.describe('Erişilebilirlik (axe, WCAG 2.2 AA)', () => {
  let core: http.Server;

  test.beforeEach(async () => {
    core = standInCore();
    await listen(core, PORT);
  });

  test.afterEach(async () => {
    await close(core);
  });

  test('yetki geçmişi telefonda kesilmez', async ({ page, baseURL }) => {
    await page.setViewportSize({ width: 375, height: 900 });
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      first: 'Deneme',
      last: 'Yönetici',
      groups: ['/ADMIN'],
    });
    await page.goto(`/users/${PERSON}?tab=gruplar`);
    const row = page.getByRole('row').filter({ hasText: 'Rol alındı' });
    await expect(row).toBeVisible();
    // Text wider than the box that cuts it: none in the row, and the page does not scroll sideways
    const cut = await row.evaluate((node) =>
      [...node.querySelectorAll('*')]
        .filter((el) => el.clientWidth > 1 && getComputedStyle(el).overflowX !== 'visible')
        .filter((el) => el.scrollWidth > el.clientWidth)
        .map((el) => el.textContent),
    );
    expect(cut).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);
  });

  for (const theme of ['dark', 'light'] as const) {
    for (const { name, path, h1, signedIn, write } of PAGES) {
      test(`${name} (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
        page,
        baseURL,
      }, testInfo) => {
        await prefer(page, theme);
        if (signedIn) {
          await signIn(page, baseURL!, {
            id: 'aaaaaaaa-0000-4000-8000-000000000001',
            first: 'Deneme',
            last: 'Yönetici',
            groups: ['/ADMIN'],
          });
        }
        await page.goto(path);
        await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
        await page.waitForLoadState('networkidle');
        await expect(page.getByRole('heading', { level: 1, name: h1 })).toBeVisible();
        if (write) await expect(page.getByRole('button', { name: write }).first()).toBeVisible();
        await settle(page);

        const results = await new AxeBuilder({ page }).withTags(WCAG_22_AA).analyze();
        const known = KNOWN.filter(
          (entry) => entry.page === name || (entry.page === '*' && signedIn),
        );
        const unexpected: string[] = [];
        for (const violation of results.violations) {
          for (const node of violation.nodes) {
            if (known.some((k) => k.rule === violation.id && node.html.includes(k.html))) continue;
            unexpected.push(
              `${violation.id} [${violation.impact}] ${violation.help}\n    ${node.target.join(' ')}\n    ${node.html.slice(0, 200)}`,
            );
          }
        }
        await testInfo.attach('axe.json', {
          body: JSON.stringify(results.violations, null, 2),
          contentType: 'application/json',
        });
        expect(unexpected, `axe: ${path} (${theme})\n  ${unexpected.join('\n  ')}`).toEqual([]);
      });
    }
  }
});

for (const theme of ['dark', 'light'] as const) {
  test(`davetler: 375 genişlikte klavyeyle davet (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
    page,
    baseURL,
  }) => {
    const until = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();
    const invitation = (id: string, more: object) => ({
      id,
      email: 'a***@std.yildiz.edu.tr',
      status: 'pending',
      inviterName: 'Abdurrahman Karahasanoğlu',
      createdAt: new Date().toISOString(),
      expiresAt: until,
      mail: 'sent',
      canResend: true,
      ...more,
    });
    // The stand-in finds nobody and refuses every write (404)
    const core = sharedStandIn({
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
        managedTeams: [],
      },
      '/v1/groups/g1': { id: 'g1', name: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB' },
      '/v1/groups/g1/invitations': [
        invitation('i1', {}),
        invitation('i2', { mail: 'not_sent', canResend: false }),
        invitation('i3', { email: undefined, status: 'accepted' }),
      ],
      '/v1/team-audit-records': { items: [], next: null },
    });
    await listen(core, PORT);
    const axe = async (within: string) => {
      const { violations } = await new AxeBuilder({ page })
        .withTags(WCAG_22_AA)
        .include(within)
        .analyze();
      return violations.flatMap((v) =>
        v.nodes.map((node) => `${v.id}: ${node.html.slice(0, 200)}`),
      );
    };
    try {
      await page.setViewportSize({ width: 375, height: 812 });
      await prefer(page, theme);
      await signIn(page, baseURL!, {
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        first: 'Deneme',
        last: 'Yönetici',
        groups: ['/ADMIN'],
      });
      await page.goto('/groups/g1/members?view=invitations');
      await expect(page.getByText('Kabul edildi')).toBeVisible();
      await expect(page.getByText('Posta gönderilemedi')).toBeVisible();
      await settle(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
      expect(await axe('main')).toEqual([]);

      // Nobody has the address: the picker gives way to the invitation, the address typed there
      await page.goto('/groups/g1/members');
      await expect(page.getByText('Davetler')).toBeVisible();
      const add = page.getByRole('main').getByRole('button', { name: 'Üye ekle' }).last();
      await add.focus();
      await page.keyboard.press('Enter');
      await expect(page.getByPlaceholder('Ad veya tam e-posta')).toBeFocused();
      await page.keyboard.type('yeni@example.com');
      const invite = page.getByRole('dialog').getByRole('button', { name: 'E-postayla davet et' });
      await invite.focus();
      await page.keyboard.press('Enter');
      const field = page.getByRole('textbox', { name: 'E-posta' });
      await expect(field).toHaveValue('yeni@example.com');
      await expect(field).toBeFocused();
      await expect(page.getByPlaceholder('Ad veya tam e-posta')).toHaveCount(0);
      await expect(field).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page.getByRole('dialog').getByRole('alert')).toBeVisible();
      await settle(page);
      expect(await axe('[role=dialog]')).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(add).toBeFocused();
    } finally {
      await close(core);
    }
  });
}

test('üyeler: 375 genişlikte klavyeyle toplu çıkarma; kalanlar nedeniyle seçili', async ({
  page,
  baseURL,
}) => {
  const group = { id: 'g1', name: 'WEBLAB', path: '/UYELER/ARGE/WEBLAB' };
  const member = (id: string, firstName: string) => ({
    id: `aaaaaaaa-0000-4000-8000-0000000001${id}`,
    firstName,
    lastName: 'Karahasanoğlu',
    email: `${firstName.toLowerCase()}.karahasanoglu@std.yildiz.edu.tr`,
    sourceGroupPath: group.path,
  });
  // The stand-in refuses every write (404) and still lists them: nobody leaves
  const core = sharedStandIn({
    '/v1/users/me': {},
    '/v1/users/me/shell': { products: [] },
    '/v1/users/me/capabilities': {
      can: APP_ALL,
      otherTeams: { can: TEAM_ALL },
      noOwnerTeam: { can: TEAM_ALL },
      managedTeams: [],
    },
    '/v1/groups/g1': group,
    '/v1/groups/g1/members': [member('01', 'Abdurrahman'), member('02', 'Beyza')],
    '/v1/team-audit-records': { items: [], next: null },
  });
  await listen(core, PORT);
  try {
    await page.setViewportSize({ width: 375, height: 812 });
    await prefer(page, 'dark');
    await signIn(page, baseURL!, {
      id: 'aaaaaaaa-0000-4000-8000-000000000001',
      first: 'Deneme',
      last: 'Yönetici',
      groups: ['/ADMIN'],
    });
    await page.goto('/groups/g1/members');
    const box = page.getByRole('checkbox', { name: 'Abdurrahman Karahasanoğlu seç' });
    await box.focus();
    await page.keyboard.press('Space');
    await page.keyboard.press('Tab');
    const remove = page.getByRole('toolbar').getByRole('button', { name: 'Gruptan çıkar' });
    await remove.focus();
    await page.keyboard.press('Enter');
    const ask = page.getByRole('alertdialog');
    await expect(ask.getByRole('button', { name: 'Vazgeç' })).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(ask.getByRole('alert')).toContainText('Abdurrahman Karahasanoğlu:');
    await page.keyboard.press('Escape');
    await expect(ask).toHaveCount(0);
    await expect(remove).toBeFocused();
    await expect(box).toBeChecked();
    await expect(page.getByText(/^Kayıt bulunamadı/)).toBeVisible();
    await settle(page);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBe(0);
    // axe measures the box, not the label around it that also ticks it (skipped below): the
    // label's edge ticks, and no link opens
    const other = page.getByRole('checkbox', { name: 'Beyza Karahasanoğlu seç' });
    const { x, y, width } = (await other.boundingBox())!;
    await page.mouse.click(x + width + 4, y - 4);
    await expect(other).toBeChecked();
    await expect(page).toHaveURL(/\/groups\/g1\/members/);
    const { violations } = await new AxeBuilder({ page })
      .withTags(WCAG_22_AA)
      .include('main')
      .analyze();
    const found = violations.flatMap((v) =>
      v.nodes
        .filter((node) => v.id !== 'target-size' || !node.html.includes('type="checkbox"'))
        .map((node) => `${v.id}: ${node.html.slice(0, 200)}`),
    );
    expect(found).toEqual([]);
  } finally {
    await close(core);
  }
});

for (const theme of ['dark', 'light'] as const) {
  test(`katılma talepleri: 375 genişlikte klavyeyle toplu onay (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
    page,
    baseURL,
  }) => {
    const waiting = (id: string, name: string, more: object = {}) => ({
      id,
      groupId: 'g1',
      teamName: 'WEBLAB · Web Geliştirme',
      requester: { name, email: 'a***@std.yildiz.edu.tr', ytuLinked: true },
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 12 * 24 * 60 * 60 * 1000).toISOString(),
      canDecide: true,
      ...more,
    });
    const core = sharedStandIn({
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
        managedTeams: [],
        pendingAccessRequests: 1,
      },
      '/v1/access-requests': [
        waiting('r1', 'Abdurrahman Karahasanoğlu', {
          requester: {
            name: 'Abdurrahman Karahasanoğlu',
            email: 'a***@example.com',
            ytuLinked: false,
          },
          justification: `Arayüz yazmayı öğrenmek istiyorum. ${'uzunkelime'.repeat(12)}`,
        }),
        waiting('r2', 'Beyza Karahasanoğlu', { canDecide: false }),
      ],
    });
    await listen(core, PORT);
    try {
      await page.setViewportSize({ width: 375, height: 812 });
      await prefer(page, theme);
      await signIn(page, baseURL!, {
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        first: 'Deneme',
        last: 'Yönetici',
        groups: ['/ADMIN'],
      });
      // Refused, and still waiting: the chosen one stays with its reason
      await page.route('**/v1/access-requests/r1/approve', (route) =>
        route.fulfill({
          status: 409,
          contentType: 'application/problem+json',
          body: JSON.stringify({ status: 409, title: 'Conflict', code: 'group_limit' }),
        }),
      );
      await page.goto('/my-teams/requests');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Katılma talepleri' }),
      ).toBeVisible();
      await expect(page.getByText('Kendi talebin')).toBeVisible();
      const box = page.getByRole('checkbox', { name: /^Abdurrahman Karahasanoğlu, WEBLAB/ });
      await box.focus();
      await page.keyboard.press('Space');
      const approve = page.getByRole('toolbar').getByRole('button', { name: 'Onayla' });
      await approve.focus();
      await page.keyboard.press('Enter');
      const ask = page.getByRole('alertdialog');
      await expect(ask.getByRole('button', { name: 'Vazgeç' })).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Enter');
      await expect(ask.getByRole('alert')).toContainText('Abdurrahman Karahasanoğlu:');
      await page.keyboard.press('Escape');
      await expect(ask).toHaveCount(0);
      await expect(approve).toBeFocused();
      await expect(box).toBeChecked();
      await settle(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
      const { violations } = await new AxeBuilder({ page })
        .withTags(WCAG_22_AA)
        .include('main')
        .analyze();
      // The label around a box ticks it too, which axe does not measure
      const found = violations.flatMap((v) =>
        v.nodes
          .filter((node) => v.id !== 'target-size' || !node.html.includes('type="checkbox"'))
          .map((node) => `${v.id}: ${node.html.slice(0, 200)}`),
      );
      expect(found).toEqual([]);
    } finally {
      await close(core);
    }
  });
}

for (const theme of ['dark', 'light'] as const) {
  test(`erişim gözden geçirme: 375 genişlikte klavyeyle toplu karar (${theme === 'dark' ? 'koyu' : 'açık'} tema)`, async ({
    page,
    baseURL,
  }) => {
    const none = { keep: 0, remove: 0, undecided: 0, gone: 0, removed: 0, skipped: 0, failed: 0 };
    const day = 24 * 60 * 60 * 1000;
    const at = (days: number) => new Date(Date.now() + days * day).toISOString();
    const team = {
      scope: 'team_member',
      groupId: 'g1',
      groupPath: '/UYELER/ARGE/WEBLAB/COKUZUNADLIALTEKIP',
    };
    const reviewed = (id: string, firstName: string, more: object = {}) => ({
      ...team,
      id,
      userId: id,
      firstName,
      lastName: 'Karahasanoğlu',
      email: 'a***@std.yildiz.edu.tr',
      ytuLinked: true,
      since: at(-200),
      decision: null,
      decidedBy: null,
      decidedAt: null,
      canDecide: true,
      self: false,
      gone: false,
      outcome: null,
      ...more,
    });
    const core = sharedStandIn({
      '/v1/users/me': {},
      '/v1/users/me/shell': { products: [] },
      '/v1/users/me/capabilities': {
        can: APP_ALL,
        otherTeams: { can: TEAM_ALL },
        noOwnerTeam: { can: TEAM_ALL },
        managedTeams: [],
        features: { accessReviews: true },
        accessReview: { id: 'r1', closesAt: at(12), pendingItems: 1 },
      },
      '/v1/access-reviews': [
        {
          id: 'r1',
          kind: 'yearly',
          status: 'open',
          scopes: ['team_member'],
          dryRun: false,
          opensAt: at(-18),
          closesAt: at(12),
          openedAt: at(-18),
          closedAt: null,
          counts: { ...none, keep: 1, remove: 1, undecided: 2 },
          pending: 1,
          targets: [{ ...team, ...none, keep: 1, remove: 1, undecided: 2, pending: 1 }],
          missingApps: [{ clientId: 'deneme', appName: 'Deneme uygulaması' }],
          summary: null,
        },
      ],
      '/v1/access-reviews/r1/items': {
        items: [
          reviewed('i1', 'Abdurrahman', { email: 'a***@example.com', ytuLinked: false }),
          reviewed('i2', 'Beyza', {
            decision: 'remove',
            decidedBy: { id: 'x', name: 'Muhammed Abdurrahman Karahasanoğlu' },
            decidedAt: at(-2),
          }),
          reviewed('i3', 'Cemre', { self: true, canDecide: false }),
          reviewed('i4', 'Deniz', { gone: true, canDecide: false }),
        ],
        nextCursor: null,
      },
      '/v1/management-memberships': [],
    });
    await listen(core, PORT);
    try {
      await page.setViewportSize({ width: 375, height: 812 });
      await prefer(page, theme);
      await signIn(page, baseURL!, {
        id: 'aaaaaaaa-0000-4000-8000-000000000001',
        first: 'Deneme',
        last: 'Yönetici',
        groups: ['/ADMIN'],
      });
      await page.route('**/v1/access-reviews/r1/decisions', (route) =>
        route.fulfill({ json: { saved: 1, gone: [], decidedAt: at(0) } }),
      );
      await page.goto('/access-reviews');
      await expect(
        page.getByRole('heading', { level: 1, name: 'Erişim gözden geçirme' }),
      ).toBeVisible();
      await expect(page.getByText('Kendi üyeliğin')).toBeVisible();
      await page.getByRole('checkbox', { name: 'Abdurrahman Karahasanoğlu seç' }).focus();
      await page.keyboard.press('Space');
      await page.getByRole('toolbar').getByRole('button', { name: 'Kalsın' }).focus();
      await page.keyboard.press('Enter');
      const save = page.getByRole('button', { name: 'Kaydet (1)' });
      await expect(save).toBeFocused();
      await settle(page);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow).toBe(0);
      const { violations } = await new AxeBuilder({ page })
        .withTags(WCAG_22_AA)
        .include('main')
        .analyze();
      // The label around a box ticks it too, which axe does not measure
      const found = violations.flatMap((v) =>
        v.nodes
          .filter((node) => v.id !== 'target-size' || !node.html.includes('type="checkbox"'))
          .map((node) => `${v.id}: ${node.html.slice(0, 200)}`),
      );
      expect(found).toEqual([]);
      await page.keyboard.press('Enter');
      await expect(page.getByText('Karar kaydedildi')).toBeVisible();
      await expect(save).toHaveCount(0);
    } finally {
      await close(core);
    }
  });
}
