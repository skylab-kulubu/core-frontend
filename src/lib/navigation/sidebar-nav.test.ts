import {
  buildSidebarNavigation,
  consoleName,
  filterSidebarNavForUser,
  panelHome,
  panelHomeBeforeAnswers,
  searchPages,
  showsEvents,
} from './sidebar-nav';
import type { SidebarNavigationContext } from './sidebar-nav';
import type { UserDto } from '@/types/api';

const person = (groups: string[], roles: string[] = []): UserDto => ({
  id: groups.join(',') || 'nobody',
  username: 'deneme',
  email: 'deneme@example.com',
  firstName: 'D',
  lastName: 'E',
  roles,
  groups,
});

/** What core answers ADMIN and YK: every menu that follows core's decisions. */
const CORE_PRIVILEGED: SidebarNavigationContext = {
  appsVisible: true,
  subjectRequestsVisible: true,
  mapRegionsVisible: true,
  managementTermsVisible: true,
  newsVisible: true,
  seriesKnown: true,
  seriesVisible: true,
};

/** Each block of the sidebar as [its title, its links]; the day's work has no title. */
function shape(user: UserDto, context: SidebarNavigationContext = {}) {
  return buildSidebarNavigation(user, context).map((section) => [
    section.label ?? null,
    section.links.map((link) => link.label),
  ]);
}

describe('buildSidebarNavigation', () => {
  it('puts the day’s work on top, Kulüp yönetimi under it and Ayarlar at the foot (ADMIN)', () => {
    expect(shape(person(['/ADMIN']), CORE_PRIVILEGED)).toEqual([
      [
        null,
        [
          'Özet',
          'Etkinlikler',
          'Seriler',
          'Haberler ve duyurular',
          'Sertifika şablonları',
          'Kısa link',
        ],
      ],
      ['Kulüp yönetimi', ['Kullanıcılar', 'Gruplar', 'Dönem devri', 'Yıllar', 'KVKK başvuruları']],
      ['Ayarlar', ['Uygulamalar', "SkyApp'ten geçiş", 'Harita bölgeleri']],
    ]);
  });

  it('draws Ayarlar as the one closed group', () => {
    const sections = buildSidebarNavigation(person(['/ADMIN']), CORE_PRIVILEGED);
    expect(sections.map((section) => [section.id, section.collapsible === true])).toEqual([
      ['daily', false],
      ['club', false],
      ['settings', true],
    ]);
  });

  it('gives YK the map regions core lets it manage, but not the SkyApp handoff', () => {
    const settings = buildSidebarNavigation(person(['/UYELER/YK']), CORE_PRIVILEGED).at(-1);
    if (settings?.id !== 'settings') throw new Error('settings missing');
    expect(settings.links.map((item) => item.href)).toContain('/map-regions');
    expect(settings.links.map((item) => item.href)).not.toContain('/handoff-targets');
  });

  it('shows DK no menu that core would refuse it', () => {
    // core answers DK (a reader) apps.read, and false for the KVKK register and media writes
    const links = filterSidebarNavForUser(person(['/UYELER/DK']), { appsVisible: true });
    const hrefs = links.map((link) => link.href);
    expect(hrefs).not.toContain('/map-regions');
    expect(hrefs).not.toContain('/handoff-targets');
    expect(hrefs).not.toContain('/subject-requests');
    // Creating events is an action on the events page, never a menu link
    expect(hrefs).not.toContain('/events/new');
  });

  it('lists Seriler for who works with Competitions, and for a reader (DK) once core has them', () => {
    const lists = (groups: string[], context: SidebarNavigationContext) =>
      searchPages(person(groups), context).some((page) => page.href === '/series');
    const dk = ['/UYELER/DK'];
    const member = ['/UYELER/ARGE/WEBLAB'];
    expect(lists(dk, { seriesKnown: true })).toBe(true);
    expect(lists(member, { seriesKnown: true })).toBe(false);
    // The Team's setting gives its Competitions to all its members
    expect(lists(member, { seriesKnown: true, seriesVisible: true })).toBe(true);
    // A core before Series
    expect(lists(dk, {})).toBe(false);
    expect(lists(['/ADMIN'], {})).toBe(false);
  });

  it('keeps an event’s pages out of the sidebar: they are its tabs', () => {
    const hrefs = filterSidebarNavForUser(person(['/ADMIN']), CORE_PRIVILEGED).map(
      (link) => link.href,
    );
    expect(hrefs.filter((href) => href.startsWith('/events'))).toEqual(['/events']);
    expect(hrefs).not.toContain('/qr');
  });

  it('gives each destination one place', () => {
    const hrefs = filterSidebarNavForUser(person(['/ADMIN']), {
      ...CORE_PRIVILEGED,
      managedTeamsVisible: true,
      hasDoorAssignment: true,
    }).map((link) => link.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it('gives a Leader four links and no block: Özet, Etkinlikler, Ekibim, Sertifika şablonları', () => {
    const leader = person(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    const context = { managedTeamsVisible: true, managementTermsVisible: true };
    expect(shape(leader, context)).toEqual([
      [null, ['Özet', 'Etkinlikler', 'Ekibim', 'Sertifika şablonları']],
    ]);
    // With a short link role, Kısa link is the fifth
    expect(shape(person(leader.groups ?? [], ['url:access']), context)).toEqual([
      [null, ['Özet', 'Etkinlikler', 'Ekibim', 'Sertifika şablonları', 'Kısa link']],
    ]);
  });

  it('keeps the templates current on the fonts and the defaults, which Ctrl+K still finds', () => {
    const leader = person(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    const [daily] = buildSidebarNavigation(leader);
    expect(daily.links.find((link) => link.href === '/certificates/templates')?.also).toEqual([
      '/certificates/fonts',
      '/certificates/defaults',
    ]);
    expect(searchPages(leader).map((page) => page.href)).toEqual(
      expect.arrayContaining(['/certificates/fonts', '/certificates/defaults']),
    );
  });

  it('leads a Leader to Dönem devri from Ekibim, and the club’s keepers from Kulüp yönetimi', () => {
    const context = { managedTeamsVisible: true, managementTermsVisible: true };
    const leader = person(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);
    expect(filterSidebarNavForUser(leader, context).map((l) => l.href)).not.toContain(
      '/management-memberships',
    );
    const [daily] = buildSidebarNavigation(leader, context);
    expect(daily.links.find((link) => link.href === '/my-teams')?.also).toEqual([
      '/management-memberships',
    ]);
    expect(searchPages(leader, context).map((page) => page.href)).toContain(
      '/management-memberships',
    );
    const dk = buildSidebarNavigation(person(['/UYELER/DK']), context);
    expect(dk.find((section) => section.id === 'club')?.links.map((l) => l.href)).toContain(
      '/management-memberships',
    );
  });

  it('gives door staff the door as their one way in', () => {
    expect(shape(person(['/UYELER/ARGE/WEBLAB']), { hasDoorAssignment: true })).toEqual([
      [null, ['Kapı']],
    ]);
    expect(shape(person(['/UYELER/ARGE/WEBLAB']))).toEqual([]);
  });

  it('gives a url-only member Kısa link alone, no Özet', () => {
    expect(shape(person(['/UYELER/ARGE/WEBLAB'], ['url:access']))).toEqual([[null, ['Kısa link']]]);
  });

  it('puts a users:read holder’s Kullanıcılar in Kulüp yönetimi', () => {
    expect(shape(person(['/SERVICES/FORMS'], ['users:read']))).toEqual([
      ['Kulüp yönetimi', ['Kullanıcılar']],
    ]);
  });

  it('gives who records the memberships Üyelik alone, whatever their groups', () => {
    const recorder = person(['/UYELER/ARGE/WEBLAB']);
    expect(shape(recorder)).toEqual([]);
    expect(shape(recorder, { membershipsVisible: true })).toEqual([['Kulüp yönetimi', ['Üyelik']]]);
  });

  it('lists the menus core decides only once core says so', () => {
    const hrefs = (context: SidebarNavigationContext) =>
      filterSidebarNavForUser(person(['/UYELER/YK']), context).map((link) => link.href);
    for (const href of ['/apps', '/memberships', '/subject-requests', '/map-regions']) {
      expect(hrefs({})).not.toContain(href);
    }
    expect(hrefs({ appsVisible: true })).toContain('/apps');
    expect(hrefs({ membershipsVisible: true })).toContain('/memberships');
    expect(hrefs({ subjectRequestsVisible: true })).toContain('/subject-requests');
    expect(hrefs({ mapRegionsVisible: true })).toContain('/map-regions');
  });

  it('lists Sorun bildirimleri with the open ones where core lets the person read them', () => {
    const link = (groups: string[], context: SidebarNavigationContext) =>
      buildSidebarNavigation(person(groups), context)
        .flatMap((section) => section.links.map((item) => ({ section: section.id, ...item })))
        .find((item) => item.href === '/problem-reports');
    const reads = { problemReportsVisible: true, openProblemReports: 4 };
    expect(link(['/ADMIN'], {})).toBeUndefined();
    expect(link(['/UYELER/DK'], reads)).toMatchObject({ section: 'club', waiting: 4 });
    // A member of the app's Team has no Kulüp yönetimi: it is their day's work
    expect(link(['/UYELER/ARGE/MOBILAB'], reads)).toMatchObject({ section: 'daily' });
    expect(link(['/ADMIN'], { ...reads, openProblemReports: 0 })).not.toHaveProperty('waiting');
  });

  it('gives one teams item: Gruplar to ADMIN and YK, Ekibim to a Leader (DK too)', () => {
    const yk = filterSidebarNavForUser(person(['/UYELER/YK']), { managedTeamsVisible: true });
    expect(yk.map((link) => link.href)).toContain('/groups');
    expect(yk.map((link) => link.href)).not.toContain('/teams');
    expect(yk.map((link) => link.href)).not.toContain('/my-teams');
    const leader = (context: SidebarNavigationContext) =>
      filterSidebarNavForUser(person(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']), context).map(
        (link) => link.href,
      );
    expect(leader({})).not.toContain('/my-teams');
    // DK reads Gruplar too, but a DK member who leads a team keeps their own item
    const dkLeader = filterSidebarNavForUser(
      person(['/DK', '/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']),
      { managedTeamsVisible: true },
    ).map((link) => link.href);
    expect(dkLeader).toContain('/my-teams');
    expect(leader({ managedTeamsVisible: true })).toContain('/my-teams');
  });

  it('lists Ekip panosu in Kulüp yönetimi once core says the person reads every Team', () => {
    const dk = person(['/DK']);
    const club = (context: SidebarNavigationContext) =>
      buildSidebarNavigation(dk, context).find((section) => section.id === 'club')?.links ?? [];
    expect(club({}).map((link) => link.href)).not.toContain('/teams/overview');
    const board = (context: SidebarNavigationContext) =>
      club({ clubOverviewVisible: true, ...context }).find(
        (link) => link.href === '/teams/overview',
      );
    expect(board({})?.label).toBe('Ekip panosu');
    // A Team opened from it keeps it current, unless Ekibim is there to be
    expect(board({})?.also).toEqual(['/my-teams']);
    expect(board({ workspaceVisible: true })?.also ?? []).toEqual([]);
  });

  it('lists Dönem devri under Kulüp yönetimi once core says the person reads Groups', () => {
    const hrefs = (context: SidebarNavigationContext) =>
      filterSidebarNavForUser(person(['/UYELER/YK']), context).map((link) => link.href);
    expect(hrefs({})).not.toContain('/management-memberships');
    expect(hrefs({ managementTermsVisible: true })).toContain('/management-memberships');
  });

  it('leaves certificate issuing to the event tab: no certificate settings for an issuer', () => {
    const hrefs = filterSidebarNavForUser(
      person(['/UYELER/ORGANIZASYON/GECEKODU'], ['certificate:issue', 'certificate:revoke']),
    ).map((link) => link.href);
    expect(hrefs.some((href) => href.startsWith('/certificates'))).toBe(false);
  });

  it('gives a member who issues or revokes certificates Etkinlikler, where that happens', () => {
    for (const role of ['certificate:issue', 'certificate:revoke']) {
      expect(filterSidebarNavForUser(person(['/UYELER/ARGE/WEBLAB'], [role]))).toEqual([
        { href: '/events', label: 'Etkinlikler' },
      ]);
    }
    // Issuing runs no event: their door stays in the menu beside the events
    expect(
      filterSidebarNavForUser(person(['/UYELER/ARGE/WEBLAB'], ['certificate:issue']), {
        hasDoorAssignment: true,
      }).map((link) => link.href),
    ).toEqual(['/events', '/qr']);
  });

  it('offers a template manager the fonts and only a binder the defaults, from the templates', () => {
    const pages = (roles: string[]) =>
      searchPages(person(['/UYELER/ARGE/WEBLAB'], roles)).map((page) => page.href);
    expect(pages(['certificate:template:manage'])).toEqual([
      '/certificates/templates',
      '/certificates/fonts',
    ]);
    expect(pages(['certificate:binding:manage'])).toEqual([
      '/certificates/templates',
      '/certificates/defaults',
    ]);
    expect(
      filterSidebarNavForUser(person(['/UYELER/ARGE/WEBLAB'], ['certificate:template:manage'])),
    ).toEqual([{ href: '/certificates/templates', label: 'Sertifika şablonları' }]);
  });
});

describe('panelHome', () => {
  it('opens Özet for ADMIN, YK, DK and the Leaders', () => {
    for (const groups of [['/ADMIN'], ['/UYELER/YK'], ['/DK'], ['/UYELER/ARGE/WEBLAB/LIDERLER']]) {
      expect(panelHome(person(groups))).toBe('/dashboard');
    }
  });

  it('opens Kısa link for a member who has short links alone', () => {
    expect(panelHome(person(['/UYELER/ARGE/WEBLAB'], ['url:access']))).toBe('/urls');
  });

  it('opens the door for door staff and the events for a GECEKODU member', () => {
    expect(panelHome(person(['/UYELER/ARGE/WEBLAB']), { hasDoorAssignment: true })).toBe('/qr');
    expect(panelHome(person(['/UYELER/ORGANIZASYON/GECEKODU']))).toBe('/events');
  });

  it('opens the events for a member who is staff of a Competition, once core says so', () => {
    const member = person(['/UYELER/ARGE/WEBLAB']);
    expect(panelHome(member, { hasStaffedCompetition: true })).toBe('/events');
    expect(panelHomeBeforeAnswers(member)).toBeUndefined();
    expect(showsEvents(member)).toBe(false);
  });

  it('opens the events for a member who may edit one, once core says so', () => {
    const member = person(['/UYELER/ARGE/WEBLAB']);
    expect(panelHome(member, { hasManagedEvent: true })).toBe('/events');
    expect(shape(member, { hasManagedEvent: true })).toEqual([[null, ['Etkinlikler']]]);
  });

  it('opens nothing for a member the panel gives no page', () => {
    expect(panelHome(person(['/UYELER/ARGE/WEBLAB']), { settled: true })).toBeNull();
  });

  it('opens the events for a member who issues certificates', () => {
    expect(panelHome(person(['/UYELER/ARGE/WEBLAB'], ['certificate:issue']))).toBe('/events');
  });

  it('opens the door for door staff who also have short links, a template role or users:read', () => {
    for (const role of ['url:access', 'certificate:template:manage', 'users:read']) {
      expect(panelHome(person(['/UYELER/ARGE/WEBLAB'], [role]), { hasDoorAssignment: true })).toBe(
        '/qr',
      );
    }
  });
});

describe('panelHomeBeforeAnswers', () => {
  it('settles Özet from the groups alone', () => {
    expect(panelHomeBeforeAnswers(person(['/UYELER/YK']))).toBe('/dashboard');
    expect(panelHomeBeforeAnswers(person(['/UYELER/ARGE/WEBLAB/LIDERLER']))).toBe('/dashboard');
  });

  it('waits for core when a Team workspace could put İşlerim before the events', () => {
    expect(panelHomeBeforeAnswers(person(['/UYELER/ORGANIZASYON/GECEKODU']))).toBeUndefined();
    expect(
      panelHomeBeforeAnswers(person(['/UYELER/ARGE/WEBLAB'], ['certificate:revoke'])),
    ).toBeUndefined();
  });

  it('waits for the door list when Kapı could come before the person’s page', () => {
    expect(panelHomeBeforeAnswers(person(['/UYELER/ARGE/WEBLAB'], ['url:access']))).toBeUndefined();
    expect(panelHomeBeforeAnswers(person(['/UYELER/ARGE/WEBLAB']))).toBeUndefined();
  });
});

describe('Team workspace (TEAM_WORKSPACE)', () => {
  const member = person(['/UYELER/ARGE/AIRLAB']);
  const leader = person(['/UYELER/ARGE/AIRLAB/LIDERLER']);

  it('gives a member İşlerim and Ekibim, and lands them on İşlerim', () => {
    expect(shape(member, { workspaceVisible: true })).toEqual([[null, ['İşlerim', 'Ekibim']]]);
    expect(panelHome(member, { workspaceVisible: true, settled: true })).toBe('/my-work');
    expect(consoleName(member, { workspaceVisible: true })).toBe('Ekibim');
  });

  it('adds İşlerim after Özet for a Leader, who keeps the console’s name', () => {
    const context = { managedTeamsVisible: true, workspaceVisible: true };
    expect(shape(leader, context)).toEqual([
      [null, ['Özet', 'İşlerim', 'Etkinlikler', 'Ekibim', 'Sertifika şablonları']],
    ]);
    expect(panelHome(leader, context)).toBe('/dashboard');
    expect(consoleName(leader, context)).toBe('Yönetim');
  });

  it('gives ADMIN and YK İşlerim but no Ekibim: they reach a Team from the club', () => {
    const links = filterSidebarNavForUser(person(['/UYELER/YK']), { workspaceVisible: true });
    expect(links.map((link) => link.href)).toContain('/my-work');
    expect(links.map((link) => link.href)).not.toContain('/my-teams');
  });

  it('shows none of it while the switch is off: the member has no panel page', () => {
    expect(shape(member, { workspaceVisible: false })).toEqual([]);
    expect(panelHome(member, { workspaceVisible: false, settled: true })).toBeNull();
    expect(consoleName(member, {})).toBe('Yönetim');
  });

  it('lands a GECEKODU member on İşlerim when they have a workspace, else the events', () => {
    const gecekodu = person(['/UYELER/ORGANIZASYON/GECEKODU']);
    expect(panelHome(gecekodu, { workspaceVisible: true })).toBe('/my-work');
    expect(panelHome(gecekodu, { workspaceVisible: false })).toBe('/events');
  });
});

describe('searchPages', () => {
  it('adds the door to Ctrl+K for whoever has a door to staff', () => {
    const pages = searchPages(person(['/UYELER/YK']), { hasDoorAssignment: true });
    expect(pages.slice(0, 3).map((page) => page.href)).toEqual(['/dashboard', '/events', '/qr']);
    expect(pages.find((page) => page.href === '/seasons')?.section).toBe('Kulüp yönetimi');
    expect(pages.find((page) => page.href === '/handoff-targets')).toBeUndefined();
  });

  it('leaves the door out for whoever has none, DK included', () => {
    expect(searchPages(person(['/UYELER/DK'])).map((page) => page.href)).not.toContain('/qr');
  });

  it('keeps the door once for door staff and leaves it out for everyone else', () => {
    const staff = searchPages(person(['/UYELER/ARGE/WEBLAB']), { hasDoorAssignment: true });
    expect(staff.map((page) => page.href)).toEqual(['/qr']);
    expect(searchPages(person(['/UYELER/ARGE/WEBLAB'], ['url:access'])).map((p) => p.href)).toEqual(
      ['/urls'],
    );
  });

  it('finds Kısa link by its old name, url', () => {
    const urls = searchPages(person(['/UYELER/ARGE/WEBLAB'], ['url:access'])).find(
      (page) => page.href === '/urls',
    );
    expect(urls?.label).toBe('Kısa link');
    expect(urls?.keywords).toMatch(/\burl\b/);
  });
});

describe('Haberler ve duyurular', () => {
  const leader = person(['/UYELER/ORGANIZASYON/GECEKODU/LIDERLER']);

  it('shows the one item once core says the person has News to do, whoever they are', () => {
    for (const someone of [leader, person(['/UYELER/YK']), person(['/UYELER/ARGE/WEBLAB'])]) {
      expect(filterSidebarNavForUser(someone, { newsVisible: true }).map((l) => l.href)).toContain(
        '/news',
      );
      expect(filterSidebarNavForUser(someone).map((l) => l.href)).not.toContain('/news');
    }
  });

  it('keeps it current on Duyurular, which the sidebar does not draw but Ctrl+K finds', () => {
    const [daily] = buildSidebarNavigation(leader, { newsVisible: true });
    const item = daily.links.find((link) => link.href === '/news');
    expect(item).toEqual({
      href: '/news',
      label: 'Haberler ve duyurular',
      also: ['/announcements'],
    });
    expect(daily.links.map((link) => link.href)).not.toContain('/announcements');
    expect(searchPages(leader, { newsVisible: true })).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ href: '/news', label: 'Haberler ve duyurular' }),
        expect.objectContaining({ href: '/announcements', label: 'Duyurular' }),
      ]),
    );
  });

  it('finds the Team’s own site only for who answers for one', () => {
    const page = expect.objectContaining({
      href: '/news/site',
      label: 'Ekip sitesindeki haberler',
    });
    expect(searchPages(leader, { newsVisible: true, newsSitesVisible: true })).toContainEqual(page);
    expect(searchPages(leader, { newsVisible: true })).not.toContainEqual(page);
  });

  it('finds a year’s results only for whom core answers them', () => {
    const page = expect.objectContaining({ href: '/news/results', label: 'Haber sonuçları' });
    expect(searchPages(leader, { newsVisible: true, newsYearVisible: true })).toContainEqual(page);
    expect(searchPages(leader, { newsVisible: true })).not.toContainEqual(page);
  });

  it('puts it with the events in the day’s work, not under Kulüp yönetimi', () => {
    expect(shape(person(['/UYELER/YK']), { ...CORE_PRIVILEGED })[0]).toEqual([
      null,
      [
        'Özet',
        'Etkinlikler',
        'Seriler',
        'Haberler ve duyurular',
        'Sertifika şablonları',
        'Kısa link',
      ],
    ]);
  });
});

describe('Katılma talepleri', () => {
  const waits = (user: UserDto, context: SidebarNavigationContext) =>
    buildSidebarNavigation(user, context)[0]?.links.find(
      (link) => link.href === '/my-teams/requests',
    );

  it('shows only while core’s access requests are on, with how many wait', () => {
    const yk = person(['/UYELER/YK']);
    expect(waits(yk, CORE_PRIVILEGED)).toBeUndefined();
    expect(waits(yk, { accessRequestsVisible: true, accessRequestsWaiting: 3 })).toEqual({
      href: '/my-teams/requests',
      label: 'Katılma talepleri',
      waiting: 3,
    });
    expect(waits(yk, { accessRequestsVisible: true, accessRequestsWaiting: 0 })).toEqual({
      href: '/my-teams/requests',
      label: 'Katılma talepleri',
    });
  });

  it('comes right after Ekibim for a Leader, and Ctrl+K finds it', () => {
    const leader = person(['/UYELER/ARGE/WEBLAB/LIDERLER']);
    const context = { managedTeamsVisible: true, accessRequestsVisible: true };
    const labels = filterSidebarNavForUser(leader, context).map((link) => link.label);
    expect(labels.indexOf('Katılma talepleri')).toBe(labels.indexOf('Ekibim') + 1);
    expect(searchPages(leader, context).map((page) => page.href)).toContain('/my-teams/requests');
  });
});

describe('Erişim gözden geçirme', () => {
  const context = { accessReviewsVisible: true, accessReviewsWaiting: 4 };
  const link = { href: '/access-reviews', label: 'Erişim gözden geçirme', waiting: 4 };
  const section = (user: UserDto, id: string) =>
    buildSidebarNavigation(user, { ...context, managementTermsVisible: true }).find(
      (row) => row.id === id,
    )?.links ?? [];

  it('stands beside Dönem devri for YK, and in the day’s work of a Leader', () => {
    const yk = section(person(['/UYELER/YK']), 'club');
    expect(yk).toContainEqual(link);
    expect(yk.findIndex((row) => row.href === link.href)).toBe(
      yk.findIndex((row) => row.href === '/management-memberships') + 1,
    );
    const leader = person(['/UYELER/ARGE/WEBLAB/LIDERLER']);
    expect(section(leader, 'daily')).toContainEqual(link);
    expect(section(leader, 'club')).toEqual([]);
  });

  it('is not there while core’s reviews are off', () => {
    const hrefs = filterSidebarNavForUser(person(['/UYELER/YK']), CORE_PRIVILEGED);
    expect(hrefs.map((row) => row.href)).not.toContain('/access-reviews');
  });
});
