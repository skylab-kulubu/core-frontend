import { expect, test, type Page } from '@playwright/test';
import type http from 'node:http';
import {
  APP_ALL,
  APP_KEYS,
  close,
  decisions,
  listen,
  prefer,
  signIn,
  standInCore,
  TEAM_ALL,
  TEAM_KEYS,
  VIEWER_ALL,
  VIEWER_KEYS,
} from './support/stand-in';

/**
 * The panel as each role meets it, in a real browser across the panel's own server: YK, DK, a
 * Team's Leader, a Co-organizer added by name and door staff, against a stand-in core whose lists hold a club's records (two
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
const OWN = { ...event('e-air', 'LLM Atölyesi', 'AIRLAB'), formAlias: 'llm-atolyesi' };
const OTHER = event('e-robot', 'Robot Yarışması', 'ROBOTLAB');

/** OWN's door staff as core names them, and whom the event's own person search finds. */
const DOOR_STAFF = {
  id: 'bbbbbbbb-0000-4000-8000-000000000001',
  name: 'Deniz Kapıcı',
  status: 'active',
};
const FOUND = {
  id: 'bbbbbbbb-0000-4000-8000-000000000002',
  firstName: 'Selin',
  lastName: 'Yeni',
  email: 'selin@example.com',
};

/** What a Privileged reader (DK) reads: app decisions… */
const DK_APP = [
  'group.read',
  'user.read',
  'user.readFull',
  'media.list',
  'media.readPrivate',
  'url.moderate',
  'url.listMine',
  'formLink.read',
  'githubActivity.read',
  'audit.read',
  'apps.read',
];
/** …and Team decisions, on every Team. */
const DK_TEAM = ['ticket.read', 'competitor.read', 'certificate.read', 'certificateTemplate.read'];
const DK_VIEWER = ['ticket.read', 'certificate.read'];

/** A Team's Leader on their own Team (core BasisLeader). */
const LEADER_TEAM = [...TEAM_KEYS];
// A published Event goes to the archive only by event:manage (ADR 0066), not a Leader
const LEADER_VIEWER = VIEWER_KEYS.filter((key) => key !== 'event.delete');

type Role = {
  name: string;
  who: Parameters<typeof signIn>[2];
  capabilities: unknown;
  /** core's decision on each Event, as GET /v1/events/{id} answers this role. */
  viewer: (ownerTeam: string) => { via: string; can: Record<string, boolean> };
  door?: unknown[];
};

const ROLES: Record<'yk' | 'dk' | 'leader' | 'coOrganizer' | 'door', Role> = {
  yk: {
    name: 'YK',
    who: {
      id: 'aaaaaaaa-0000-4000-8000-000000000011',
      first: 'Yasemin',
      last: 'Kurul',
      groups: ['/UYELER/YK'],
    },
    capabilities: { can: APP_ALL, otherTeams: { can: TEAM_ALL }, noOwnerTeam: { can: TEAM_ALL } },
    viewer: () => ({ via: 'privileged', can: VIEWER_ALL }),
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
      can: decisions(APP_KEYS, DK_APP),
      otherTeams: { can: decisions(TEAM_KEYS, DK_TEAM) },
      noOwnerTeam: { can: decisions(TEAM_KEYS, DK_TEAM) },
    },
    // `via` names an editing basis; DK edits nothing (core EventVia)
    viewer: () => ({ via: 'none', can: decisions(VIEWER_KEYS, DK_VIEWER) }),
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
      can: decisions(APP_KEYS, [
        'media.uploadEventMedia',
        'media.uploadCertificateTemplateMedia',
        'media.uploadCertificateFont',
      ]),
      teams: [
        { team: 'AIRLAB', levels: ['LEADER', 'MEMBER'], can: decisions(TEAM_KEYS, LEADER_TEAM) },
      ],
      otherTeams: { can: decisions(TEAM_KEYS, []) },
      // Any Leader reads the club-wide templates (core isAnyLeader)
      noOwnerTeam: { can: decisions(TEAM_KEYS, ['certificateTemplate.read']) },
      managedTeams: [AIRLAB],
    },
    viewer: (ownerTeam) =>
      ownerTeam === 'AIRLAB'
        ? { via: 'owner', can: decisions(VIEWER_KEYS, LEADER_VIEWER) }
        : { via: 'none', can: decisions(VIEWER_KEYS, []) },
  },
  coOrganizer: {
    name: 'ortak düzenleyen',
    who: {
      id: 'aaaaaaaa-0000-4000-8000-000000000015',
      first: 'Ozan',
      last: 'Ortak',
      groups: ['/UYELER/ARGE/ROBOTLAB'],
    },
    capabilities: {
      can: decisions(APP_KEYS, []),
      teams: [{ team: 'ROBOTLAB', levels: ['MEMBER'], can: decisions(TEAM_KEYS, []) }],
      otherTeams: { can: decisions(TEAM_KEYS, []) },
      noOwnerTeam: { can: decisions(TEAM_KEYS, []) },
    },
    // Added by name to AIRLAB's event: a Leader's seat, but not the list or the door staff
    viewer: (ownerTeam) =>
      ownerTeam === 'AIRLAB'
        ? {
            via: 'coPerson',
            can: decisions(
              VIEWER_KEYS,
              LEADER_VIEWER.filter(
                (key) => key !== 'event.manageOrganizers' && key !== 'event.assignDoorStaff',
              ),
            ),
          }
        : { via: 'none', can: decisions(VIEWER_KEYS, []) },
    door: [{ id: OWN.id, name: OWN.name, ownerTeam: OWN.ownerTeam }],
  },
  door: {
    name: 'kapı görevlisi',
    who: {
      id: 'aaaaaaaa-0000-4000-8000-000000000014',
      first: 'Kaan',
      last: 'Kapı',
      groups: ['/UYELER/ARGE/ROBOTLAB'],
    },
    capabilities: {
      can: decisions(APP_KEYS, []),
      teams: [{ team: 'ROBOTLAB', levels: ['MEMBER'], can: decisions(TEAM_KEYS, []) }],
      otherTeams: { can: decisions(TEAM_KEYS, []) },
      noOwnerTeam: { can: decisions(TEAM_KEYS, []) },
    },
    // Door staff of this one Event (core: the assignment, not the Team)
    viewer: (ownerTeam) =>
      ownerTeam === 'ROBOTLAB'
        ? { via: 'none', can: decisions(VIEWER_KEYS, ['door.checkIn']) }
        : { via: 'none', can: decisions(VIEWER_KEYS, []) },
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
    '/v1/owner-teams': [AIRLAB, ROBOTLAB],
    '/v1/events': (query: URLSearchParams) =>
      [OWN, OTHER].filter(
        (e) =>
          (!query.get('ownerTeam') || e.ownerTeam === query.get('ownerTeam')) &&
          (query.get('managed') !== 'true' || role.viewer(e.ownerTeam).can['event.update']),
      ),
    [`/v1/events/${OWN.id}`]: {
      ...OWN,
      viewer: role.viewer(OWN.ownerTeam),
      ...(role.viewer(OWN.ownerTeam).can['event.assignDoorStaff']
        ? { doorStaffIds: [DOOR_STAFF.id] }
        : {}),
    },
    [`/v1/events/${OWN.id}/door-staff`]: { items: [DOOR_STAFF] },
    [`/v1/events/${OWN.id}/door-staff/stats`]: { scope: 'all', staff: [], others: null },
    [`/v1/events/${OWN.id}/entries/summary`]: { days: [] },
    [`/v1/events/${OWN.id}/assignable-users`]: [FOUND],
    [`/v1/events/${OWN.id}/organizers`]: {
      ownerTeam: OWN.ownerTeam,
      ownerRule: 'leaders',
      teams: [],
      people: [],
      canManage: role.viewer(OWN.ownerTeam).can['event.manageOrganizers'],
    },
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

const sidebar = (page: Page) =>
  page.getByRole('complementary', { name: 'Gezinme' }).getByRole('navigation').first();

/**
 * The sidebar's links, in order, as they are now: the ones the person's groups decide are there
 * at once, the ones core's answers decide join them once those are in.
 */
async function menu(page: Page): Promise<string[]> {
  const nav = sidebar(page);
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
      expect.arrayContaining(['Özet', 'Etkinlikler', 'Kullanıcılar', 'Gruplar', 'Yıllar']),
    );
    await expect(sidebar(page).getByRole('link', { name: 'Seriler' })).toBeVisible();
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
      expect.arrayContaining(['Özet', 'Etkinlikler', 'Kullanıcılar', 'Gruplar', 'Yıllar']),
    );
    expect(links).not.toContain('Harita bölgeleri');
    await expect(page.getByRole('button', { name: OWN.name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: OTHER.name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Etkinlik ekle' })).toHaveCount(0);
    // The one item a reader gets is the registration link; nothing that changes the event
    await rowMenu(page, OWN.name).click();
    await expect(page.getByRole('menuitem', { name: 'Kayıt linkini kopyala' })).toBeVisible();
    await expect(page.getByRole('menuitem')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(rowMenu(page, OTHER.name)).toHaveCount(0);

    await page.goto(`/events/${OWN.id}`);
    await expect(page.getByRole('heading', { level: 1, name: OWN.name })).toBeVisible();
    expect(await eventTabs(page)).not.toContain('Ayarlar');

    for (const [path, title, write] of [
      ['/users', 'Kullanıcılar', 'Kullanıcı ekle'],
      ['/groups', 'Gruplar', 'Grup ekle'],
      ['/seasons', 'Yıllar', 'Yıl ekle'],
      ['/series', 'Seriler', 'Seri ekle'],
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
    // Core's answer is held back: the groups' own links do not wait for it, Ekibim comes with it
    let answer: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await page.route('**/v1/users/me/capabilities', async (route) => {
      await held;
      await route.continue();
    });
    await open(page, baseURL!, 'leader', '/events');
    const links = sidebar(page).getByRole('link');
    await expect(links).toHaveText(['Özet', 'Etkinlikler', 'Sertifika şablonları']);
    answer();
    await expect(links).toHaveText([
      'Özet',
      'Etkinlikler',
      'Seriler',
      'Ekibim',
      'Sertifika şablonları',
    ]);
    await expect(page.getByRole('button', { name: 'Etkinlik ekle' }).first()).toBeVisible();
    // Bütün etkinlikler: the other Team's event is listed, with nothing to do to it
    await page.getByRole('button', { name: 'Bütün etkinlikler' }).click();
    await expect(page.getByRole('button', { name: OTHER.name, exact: true })).toBeVisible();
    await rowMenu(page, OWN.name).click();
    await expect(page.getByRole('menuitem', { name: /^Kopyala/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(rowMenu(page, OTHER.name)).toHaveCount(0);

    await page.goto(`/events/${OWN.id}`);
    await expect(page.getByRole('heading', { level: 1, name: OWN.name })).toBeVisible();
    expect(await eventTabs(page)).toContain('Ayarlar');

    await page.goto(`/events/${OTHER.id}`);
    await expect(page.getByRole('heading', { level: 1, name: OTHER.name })).toBeVisible();
    expect(await eventTabs(page)).not.toContain('Ayarlar');
  });

  test('Lider: kapı görevlisi ve ortak kişi ekler; kulübün kişi listesi ona kapalı', async ({
    page,
    baseURL,
  }) => {
    // As core answers a Leader: the club's users are not theirs to read
    let asked = 0;
    await page.route(/\/v1\/users(\?|\/[0-9a-f-]{36}$|$)/, (route) => {
      asked += 1;
      return route.fulfill({ status: 403, json: { status: 403 } });
    });
    await open(page, baseURL!, 'leader', `/events/${OWN.id}/checkin`);
    const staff = page.getByRole('region', { name: 'Kapı görevlileri' });
    await expect(staff.getByText(DOOR_STAFF.name)).toBeVisible();
    await expect(staff.getByText(DOOR_STAFF.id)).toHaveCount(0);
    await staff.getByRole('button', { name: 'Kişi ekle' }).click();
    const door = page.getByRole('dialog', { name: 'Kapı görevlisi ekle' });
    await door.getByRole('searchbox').fill('selin');
    await door.getByRole('button', { name: 'Selin Yeni' }).click();
    await expect(staff.getByText('Selin Yeni')).toBeVisible();

    await page.goto(`/events/${OWN.id}/settings/team`);
    await page.getByRole('button', { name: 'Kişi ekle' }).click();
    const people = page.getByRole('dialog', { name: 'Ortak kişi ekle' });
    await people.getByRole('searchbox').fill('selin');
    await people.getByRole('button', { name: 'Selin Yeni' }).click();
    const organizers = page.getByRole('region', { name: 'Düzenleyenler' });
    await expect(organizers.getByText('Selin Yeni')).toBeVisible();
    expect(asked).toBe(0);
  });

  test('Ortak düzenleyen: panel Etkinlikler’e açılır, eklendiği etkinlik orada', async ({
    page,
    baseURL,
  }) => {
    await open(page, baseURL!, 'coOrganizer', '/dashboard');
    await expect(page).toHaveURL(/\/events$/);
    await expect(sidebar(page).getByRole('link')).toHaveText(['Etkinlikler', 'Kapı']);
    await expect(page.getByRole('button', { name: OWN.name, exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: OTHER.name, exact: true })).toHaveCount(0);
  });

  test('Kapı görevlisi: tek yolu kapı; atandığı etkinlikte yalnız genel bakış, program ve kapı', async ({
    page,
    baseURL,
  }) => {
    // Not from Özet: it sends whoever has one door to that door's page, which has no menu
    await open(page, baseURL!, 'door', `/events/${OTHER.id}`);
    await expect(page.getByRole('heading', { level: 1, name: OTHER.name })).toBeVisible();
    // Kapı comes with core's door list
    await expect(sidebar(page).getByRole('link')).toHaveText(['Kapı']);
    expect(await eventTabs(page)).toEqual(['Genel bakış', 'Program', 'Kapı']);
  });
});
