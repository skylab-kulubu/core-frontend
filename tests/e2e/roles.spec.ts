import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import { ALL_YES, close, decisions, listen, prefer, signIn, standInCore } from './support/stand-in';

/**
 * The panel as each role meets it, in a real browser across the panel's own server: YK, DK, a
 * Team's Leader and door staff, against a stand-in core whose lists hold a club's records (two
 * Teams' events, people, groups). Each role's menu, home, and the write buttons it does and does
 * not get on the pages it opens. core decides every request; this checks that the panel offers
 * each role what core would take from it, and nothing else (sector audit T1–T3).
 *
 *   E2E_CORE_PORT=48701 PLAYWRIGHT_BASE_URL=http://localhost:3000 \
 *     pnpm exec playwright test tests/e2e/roles.spec.ts --project=chromium
 */
const PORT = Number(process.env.E2E_CORE_PORT ?? 0);
test.skip(!PORT, 'E2E_CORE_PORT gerekir');
test.use({
  launchOptions: process.env.PW_CHROMIUM_PATH
    ? { executablePath: process.env.PW_CHROMIUM_PATH }
    : {},
  video: 'off',
});

const team = (code: string, area: string, name: string) => ({
  id: `g-${code.toLowerCase()}`,
  code,
  path: `/UYELER/${area}/${code}`,
  displayName: { tr: name },
});
const AIRLAB = team('AIRLAB', 'ARGE', 'Yapay Zekâ');
const ROBOTLAB = team('ROBOTLAB', 'ARGE', 'Robotik');

const event = (id: string, name: string, ownerTeam: string) => ({
  id,
  name,
  description: '',
  location: 'YTÜ Davutpaşa',
  ownerTeam,
  status: 'published',
  active: true,
  capacity: 40,
  ranked: false,
  startDate: '2027-03-12T18:00:00+03:00',
  endDate: '2027-03-12T21:00:00+03:00',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
});
const OWN = event('e-air', 'LLM Atölyesi', 'AIRLAB');
const OTHER = event('e-robot', 'Robot Yarışması', 'ROBOTLAB');

const READS = [
  'ticket.read',
  'competitor.read',
  'certificate.read',
  'certificateTemplate.read',
  'group.read',
  'user.read',
  'user.readFull',
  'media.list',
  'url.moderate',
  'url.listMine',
  'formLink.read',
  'githubActivity.read',
  'apps.read',
];
const LEADS = [
  'event.create',
  'event.update',
  'event.delete',
  'event.assignDoorStaff',
  'ticket.read',
  'ticket.assign',
  'door.checkIn',
  'competitor.read',
  'competitor.create',
  'competitor.update',
  'competitor.delete',
  'competition.manage',
  'certificate.read',
  'certificate.issue',
  'certificate.revoke',
  'certificateTemplate.read',
  'certificateTemplate.assign',
];

type Role = {
  name: string;
  who: Parameters<typeof signIn>[2];
  capabilities: unknown;
  /** core's decision on each Event, as GET /v1/events/{id} answers this role. */
  viewer: (ownerTeam: string) => { via: string; can: Record<string, boolean> };
  door?: unknown[];
};

const ROLES: Record<'yk' | 'dk' | 'leader' | 'door', Role> = {
  yk: {
    name: 'YK',
    who: {
      id: 'aaaaaaaa-0000-4000-8000-000000000011',
      first: 'Yasemin',
      last: 'Kurul',
      groups: ['/UYELER/YK'],
    },
    capabilities: { can: ALL_YES, otherTeams: { can: ALL_YES }, noOwnerTeam: { can: ALL_YES } },
    viewer: () => ({ via: 'privileged', can: ALL_YES }),
  },
  dk: {
    name: 'DK',
    who: {
      id: 'aaaaaaaa-0000-4000-8000-000000000012',
      first: 'Derya',
      last: 'Kontrol',
      groups: ['/UYELER/DK'],
    },
    capabilities: {
      can: decisions(READS),
      otherTeams: { can: decisions(READS) },
      noOwnerTeam: { can: decisions(READS) },
    },
    viewer: () => ({ via: 'privileged', can: decisions(READS) }),
  },
  leader: {
    name: 'AIRLAB lideri',
    who: {
      id: 'aaaaaaaa-0000-4000-8000-000000000013',
      first: 'Leyla',
      last: 'Lider',
      groups: ['/UYELER/ARGE/AIRLAB', '/UYELER/ARGE/AIRLAB/LIDERLER'],
    },
    capabilities: {
      can: decisions(['certificateTemplate.read', 'certificateTemplate.create']),
      teams: [{ team: 'AIRLAB', levels: ['LEADER', 'MEMBER'], can: decisions(LEADS) }],
      otherTeams: { can: decisions([]) },
      noOwnerTeam: { can: decisions([]) },
      managedTeams: [AIRLAB],
    },
    viewer: (ownerTeam) =>
      ownerTeam === 'AIRLAB'
        ? { via: 'owner', can: decisions(LEADS) }
        : { via: 'none', can: decisions([]) },
  },
  door: {
    name: 'kapı görevlisi',
    who: {
      id: 'aaaaaaaa-0000-4000-8000-000000000014',
      first: 'Kaan',
      last: 'Kapı',
      groups: ['/UYELER/ARGE/ROBOTLAB'],
    },
    capabilities: { can: decisions([]), otherTeams: { can: decisions([]) } },
    viewer: (ownerTeam) =>
      ownerTeam === 'ROBOTLAB'
        ? { via: 'none', can: decisions(['door.checkIn']) }
        : { via: 'none', can: decisions([]) },
    door: [{ id: OTHER.id, name: OTHER.name, ownerTeam: OTHER.ownerTeam }],
  },
};

function coreFor(role: Role) {
  return standInCore({
    '/v1/users/me': {},
    '/v1/users/me/shell': { products: [] },
    '/v1/users/me/capabilities': role.capabilities,
    '/v1/users/me/managed-groups': role.name === 'AIRLAB lideri' ? [AIRLAB] : [],
    '/v1/door/events': role.door ?? [],
    '/v1/teams': [AIRLAB, ROBOTLAB],
    '/v1/events': (query: URLSearchParams) =>
      [OWN, OTHER].filter((e) => !query.get('ownerTeam') || e.ownerTeam === query.get('ownerTeam')),
    [`/v1/events/${OWN.id}`]: { ...OWN, viewer: role.viewer(OWN.ownerTeam) },
    [`/v1/events/${OTHER.id}`]: { ...OTHER, viewer: role.viewer(OTHER.ownerTeam) },
    '/v1/groups': [AIRLAB, ROBOTLAB],
    '/v1/dashboard/summary': {
      generatedAt: new Date().toISOString(),
      timeZone: 'Europe/Istanbul',
      ownerTeams: [],
      events: { total: 2, upcoming: 2, live: 0, byMonth: [] },
      applications: { total: 0, members: 0, guests: 0, checkedIn: 0, daily: [] },
      eventStats: [],
      members: null,
    },
  });
}

/** The sidebar's links, in order. */
async function menu(page: Page): Promise<string[]> {
  const nav = page.getByRole('complementary', { name: 'Gezinme' }).getByRole('navigation').first();
  await expect(nav).toBeVisible();
  return (await nav.getByRole('link').allInnerTexts()).map((text) => text.trim());
}

/** An event row's "⋯" menu: present only when the role may do something to that event. */
const rowMenu = (page: Page, name: string) =>
  page.getByRole('button', { name: `${name}: eylemler` });

/** The event's own menu (its tabs), as layout.test.tsx reads it. */
async function eventTabs(page: Page): Promise<string[]> {
  const nav = page.getByRole('navigation', { name: 'Etkinlik' });
  await expect(nav).toBeVisible();
  return (await nav.getByRole('link').allInnerTexts()).map((text) =>
    text.replace(/\s*\d+$/, '').trim(),
  );
}

test.describe('Roller', () => {
  let core: http.Server;
  let role: Role;

  async function open(page: Page, baseURL: string, which: keyof typeof ROLES, path: string) {
    role = ROLES[which];
    core = coreFor(role);
    await listen(core, PORT);
    await prefer(page, 'dark');
    await signIn(page, baseURL, role.who);
    await page.goto(path);
  }

  test.afterEach(async () => {
    if (core?.listening) await close(core);
  });

  test('YK: kulübün bütün menüsü, her etkinliği düzenler, etkinlik ekler', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, 'yk', '/events');
    expect(await menu(page)).toEqual(
      expect.arrayContaining(['Özet', 'Etkinlikler', 'Kullanıcılar', 'Gruplar', 'Sezonlar']),
    );
    await expect(page.getByRole('button', { name: OWN.name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: OTHER.name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Etkinlik ekle' }).first()).toBeVisible();
    await expect(rowMenu(page, OTHER.name)).toBeVisible();

    await page.goto(`/events/${OTHER.id}`);
    await expect(page.getByRole('heading', { level: 1, name: OTHER.name })).toBeVisible();
    expect(await eventTabs(page)).toContain('Ayarlar');
  });

  test('DK: her şeyi okur, hiçbir şey yazmaz', async ({ page, baseURL }) => {
    await open(page, baseURL!, 'dk', '/events');
    const links = await menu(page);
    expect(links).toEqual(
      expect.arrayContaining(['Özet', 'Etkinlikler', 'Kullanıcılar', 'Gruplar', 'Sezonlar']),
    );
    expect(links).not.toContain('Harita bölgeleri');
    await expect(page.getByRole('button', { name: OWN.name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: OTHER.name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Etkinlik ekle' })).toHaveCount(0);
    await expect(rowMenu(page, OWN.name)).toHaveCount(0);
    await expect(rowMenu(page, OTHER.name)).toHaveCount(0);

    await page.goto(`/events/${OWN.id}`);
    await expect(page.getByRole('heading', { level: 1, name: OWN.name })).toBeVisible();
    expect(await eventTabs(page)).not.toContain('Ayarlar');

    for (const [path, title, write] of [
      ['/users', 'Kullanıcılar', 'Kullanıcı ekle'],
      ['/groups', 'Gruplar', 'Grup ekle'],
      ['/seasons', 'Sezonlar', 'Sezon ekle'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(page.getByRole('button', { name: write })).toHaveCount(0);
    }
  });

  test('Lider: kendi ekibinin etkinliğini düzenler, öteki ekibinkini düzenlemez', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, 'leader', '/events');
    expect(await menu(page)).toEqual(['Özet', 'Etkinlikler', 'Ekibim', 'Sertifika şablonları']);
    await expect(page.getByRole('button', { name: 'Etkinlik ekle' }).first()).toBeVisible();
    // Bütün etkinlikler: the other Team's event is listed, with nothing to do to it
    await page.getByRole('button', { name: 'Bütün etkinlikler' }).click();
    await expect(page.getByRole('button', { name: OTHER.name, exact: true })).toBeVisible();
    await expect(rowMenu(page, OWN.name)).toBeVisible();
    await expect(rowMenu(page, OTHER.name)).toHaveCount(0);

    await page.goto(`/events/${OWN.id}`);
    await expect(page.getByRole('heading', { level: 1, name: OWN.name })).toBeVisible();
    expect(await eventTabs(page)).toContain('Ayarlar');

    await page.goto(`/events/${OTHER.id}`);
    await expect(page.getByRole('heading', { level: 1, name: OTHER.name })).toBeVisible();
    expect(await eventTabs(page)).not.toContain('Ayarlar');
  });

  test('Kapı görevlisi: tek yolu kapı; atandığı etkinlikte yalnız genel bakış, program ve kapı', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, 'door', '/dashboard');
    expect(await menu(page)).toEqual(['Kapı']);

    await page.goto(`/events/${OTHER.id}`);
    await expect(page.getByRole('heading', { level: 1, name: OTHER.name })).toBeVisible();
    expect(await eventTabs(page)).toEqual(['Genel bakış', 'Program', 'Kapı']);
  });
});
