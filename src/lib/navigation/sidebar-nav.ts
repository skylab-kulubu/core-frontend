import {
  canManageCertificateTemplates,
  canManageHandoffTargets,
  canUseCertificates,
  canUseUrls,
  canWriteEvent,
  isAdminOrYk,
  isLeader,
  isPrivileged,
} from '@/lib/auth/groups';
import type { UserDto } from '@/types/api';
import type {
  SidebarNavItem,
  SidebarNavLink,
  SidebarNavSection,
} from '@/lib/navigation/sidebar-types';

export type {
  SidebarNavItem,
  SidebarNavLink,
  SidebarNavSection,
} from '@/lib/navigation/sidebar-types';

export type SidebarNavigationContext = Readonly<{
  hasDoorAssignment?: boolean;
  /** core's `apps.read`: the app assignments are on and the reader may read them. */
  appsVisible?: boolean;
  /** core's `membership.read`: the club memberships are on and the reader may read them. */
  membershipsVisible?: boolean;
  /** core's `managedTeams` is not empty: team delegation is on and the reader leads a Team. */
  managedTeamsVisible?: boolean;
  /**
   * core's capabilities name a Team workspace of the reader (TEAM_WORKSPACE not off): Benim
   * işlerim, and Ekibim for its members too.
   */
  workspaceVisible?: boolean;
  /** ADMIN, YK and DK read every Team side by side, with a core that serves it (readsClubOverview). */
  clubOverviewVisible?: boolean;
  /**
   * core's `news` capabilities with the switch on: the person writes some Team's News, approves,
   * manages or reads every one (Haberler ve duyurular).
   */
  newsVisible?: boolean;
  /** Onay bekleyenler: a Leader, YK and ADMIN who decide, DK reading (news-ui showsQueue). */
  newsQueueVisible?: boolean;
  /** Sitemiz: a Team's site's Leaders, YK and ADMIN (news-ui showsSites). */
  newsSitesVisible?: boolean;
  /** Yayın durumu: YK and ADMIN, DK reading (news-ui showsHealth). */
  newsHealthVisible?: boolean;
  /** Sonuçlar: whom core answers a year's results, once it did (news-ui readsYear). */
  newsYearVisible?: boolean;
  /**
   * core's access requests are on and the person reads Groups or leads a Team (Katılma
   * talepleri); `accessRequestsWaiting` is how many of them they may decide.
   */
  accessRequestsVisible?: boolean;
  accessRequestsWaiting?: number;
  /**
   * An open access review is the person's to answer, or the reviews are on and they read every
   * Group (Erişim gözden geçirme); `accessReviewsWaiting` is how many items wait for them.
   */
  accessReviewsVisible?: boolean;
  accessReviewsWaiting?: number;
  /** core's `group.read` or a led Team: the management membership terms (Dönem devri). */
  managementTermsVisible?: boolean;
  /** core's `subjectRequest.manage`: the KVKK md. 11 register (ADMIN and YK, never DK). */
  subjectRequestsVisible?: boolean;
  /**
   * core's `problemReport.read`: the reports from the app are on, and the person's Team owns it
   * or they are Privileged; `openProblemReports` is how many are open.
   */
  problemReportsVisible?: boolean;
  openProblemReports?: number;
  /**
   * core's `media.delete`, the media:manage write the map regions are decided by
   * (ADMIN and YK, never DK).
   */
  mapRegionsVisible?: boolean;
  /**
   * core has Series, and the person works with some Team's Competitions: a Leader, or a member
   * the Team's setting gives them to (series-view worksWithSeries). The Privileged read them all.
   */
  seriesVisible?: boolean;
  /** The person is staff of a Competition: Etkinlikler lists theirs, whatever else is in it. */
  hasStaffedCompetition?: boolean;
  /**
   * The person may edit an event no group of theirs names: a Co-organizer, or a member of a team
   * whose every member manages one (lib/managed-events). Etkinlikler lists theirs.
   */
  hasManagedEvent?: boolean;
  /** core has Series (it sends `series.manage`, yes or no); an older one has no page for them. */
  seriesKnown?: boolean;
  /** "Siteyi düzenle": the editor sign-in of each site the person may edit (external links). */
  editSites?: readonly SidebarNavLink[];
  /** core's capabilities and the door list have both answered, or failed: nothing more to wait for. */
  settled?: boolean;
  /** core's capabilities or the door list could not be read: the menu may lack pages. */
  failed?: boolean;
}>;

type NavigationFacts = Readonly<{
  groups: readonly string[];
  roles: readonly string[];
  privileged: boolean;
  leader: boolean;
  context: SidebarNavigationContext;
}>;

type Section = 'club' | 'settings';

type NavigationLink = SidebarNavLink & {
  /** Kulüp yönetimi or the closed Ayarlar; none for the day's work at the top. */
  section?: Section | ((facts: NavigationFacts) => Section | undefined);
  /** More words Ctrl+K finds the page by, such as its old name. */
  keywords?: string;
  visibleWhen: (facts: NavigationFacts) => boolean;
  /**
   * Whether the sidebar draws it; when not, Ctrl+K still finds it and the `under` link stays
   * current on it (a page opened from another one, such as a tab). Drawn when left out.
   */
  inSidebar?: (facts: NavigationFacts) => boolean;
  /** The sidebar link that stays current on this page when the sidebar does not draw it. */
  under?: string;
  /** How many wait there for the person; nothing is drawn for none. */
  waiting?: (facts: NavigationFacts) => number | undefined;
};

/** Runs events: Privileged, a Leader, a GECEKODU member (core's event write rule). */
const runsEvents = ({ privileged, leader, groups }: NavigationFacts) =>
  privileged || leader || canWriteEvent(groups, 'GECEKODU', 'update');

/** Works in events: whoever runs them, and whoever issues or revokes certificates in them. */
const seesEvents = (facts: NavigationFacts) =>
  runsEvents(facts) ||
  facts.roles.some((role) => role === 'certificate:issue' || role === 'certificate:revoke');

/**
 * Every destination, each in one place, as Forms splits its menu (Platform above, Yönetim
 * for its super admins alone): the day's work of whoever uses the panel on top; Kulüp
 * yönetimi, the club's directory and records that ADMIN, YK and DK keep; and the technical
 * settings in one closed Ayarlar at the foot. Each link shows to whom core lets in; hiding
 * one never closes its page. An event's own pages are its tabs, never sidebar links.
 */
const NAVIGATION_LINKS: readonly NavigationLink[] = [
  {
    href: '/dashboard',
    label: 'Özet',
    visibleWhen: ({ privileged, leader }) => privileged || leader,
  },
  // A Team workspace's member lands here: the code field, their meetings, their rate
  {
    href: '/my-work',
    label: 'İşlerim',
    keywords: 'yoklama kodu toplantı',
    visibleWhen: ({ context }) => context.workspaceVisible === true,
  },
  {
    href: '/events',
    label: 'Etkinlikler',
    visibleWhen: (facts) =>
      seesEvents(facts) ||
      facts.context.hasStaffedCompetition === true ||
      facts.context.hasManagedEvent === true,
  },
  // The standing tables of the Competitions run in the events
  {
    href: '/series',
    label: 'Seriler',
    keywords: 'yarışma sıralama puan tablosu dönem',
    visibleWhen: ({ privileged, context }) =>
      context.seriesVisible === true || (privileged && context.seriesKnown === true),
  },
  // One item for both kinds, as the certificate pages: Haberler and Duyurular are its tabs,
  // each with its own address that Ctrl+K finds. The day's work of the Leaders who write them
  // as much as YK's, so not under Kulüp yönetimi
  {
    href: '/news',
    label: 'Haberler ve duyurular',
    keywords: 'haber haberler duyuru içerik',
    visibleWhen: ({ context }) => context.newsVisible === true,
  },
  {
    href: '/announcements',
    label: 'Duyurular',
    keywords: 'duyuru',
    visibleWhen: ({ context }) => context.newsVisible === true,
    inSidebar: () => false,
    under: '/news',
  },
  {
    href: '/news/queue',
    label: 'Onay bekleyen haberler',
    keywords: 'onay kuyruğu ön onay haber duyuru',
    visibleWhen: ({ context }) => context.newsQueueVisible === true,
    inSidebar: () => false,
    under: '/news',
  },
  {
    href: '/news/site',
    label: 'Ekip sitesindeki haberler',
    keywords: 'sitemiz ekip siteleri sabitle siteden kaldır haber duyuru',
    visibleWhen: ({ context }) => context.newsSitesVisible === true,
    inSidebar: () => false,
    under: '/news',
  },
  {
    href: '/news/health',
    label: 'Haber yayın durumu',
    keywords: 'tutarlılık denetimi yayın bekliyor haber',
    visibleWhen: ({ context }) => context.newsHealthVisible === true,
    inSidebar: () => false,
    under: '/news',
  },
  {
    href: '/news/results',
    label: 'Haber sonuçları',
    keywords: 'haber duyuru sonuçlar yıl ekip tıklama e-posta kısa link',
    visibleWhen: ({ context }) => context.newsYearVisible === true,
    inSidebar: () => false,
    under: '/news',
  },
  // Whoever runs the events opens the door from the event; door staff have this one way in
  {
    href: '/qr',
    label: 'Kapı',
    visibleWhen: (facts) => facts.context.hasDoorAssignment === true && !runsEvents(facts),
  },
  // One teams item: ADMIN and YK run every team from Gruplar (its Ekipler view) and are not
  // offered the ones they lead apart; a DK member who leads a team keeps Ekibim. With the
  // Team workspace on, every member of a Team has it
  {
    href: '/my-teams',
    label: 'Ekibim',
    keywords: 'ekiplerim ekipler toplantılar',
    visibleWhen: ({ groups, context }) =>
      !isAdminOrYk(groups) &&
      (context.managedTeamsVisible === true || context.workspaceVisible === true),
  },
  // core's mails open this address too
  {
    href: '/my-teams/requests',
    label: 'Katılma talepleri',
    keywords: 'talep onay ekip üyelik',
    visibleWhen: ({ context }) => context.accessRequestsVisible === true,
    waiting: ({ context }) => context.accessRequestsWaiting,
  },
  {
    href: '/certificates/templates',
    label: 'Sertifika şablonları',
    visibleWhen: ({ groups, roles }) => canUseCertificates(groups, roles),
  },
  // The fonts and the defaults are the templates' other pages, one sidebar link for the three
  {
    href: '/certificates/fonts',
    label: 'Sertifika yazı tipleri',
    keywords: 'font yazı tipi',
    // Who makes templates sets text in the fonts; a binder alone does not
    visibleWhen: ({ groups, roles }) => canManageCertificateTemplates(groups, roles),
    inSidebar: () => false,
    under: '/certificates/templates',
  },
  {
    href: '/certificates/defaults',
    label: 'Sertifika varsayılanları',
    visibleWhen: ({ privileged, leader, roles }) =>
      privileged || leader || roles.includes('certificate:binding:manage'),
    inSidebar: () => false,
    under: '/certificates/templates',
  },
  {
    href: '/urls',
    label: 'Kısa link',
    // Its name until November 2026
    keywords: 'url kısa url',
    visibleWhen: ({ groups, roles }) => canUseUrls(groups, roles),
  },
  {
    href: '/users',
    label: 'Kullanıcılar',
    section: 'club',
    visibleWhen: ({ privileged, roles }) => privileged || roles.includes('users:read'),
  },
  {
    href: '/memberships',
    label: 'Üyelik',
    section: 'club',
    keywords: 'üye kaydet ücret aidat',
    visibleWhen: ({ context }) => context.membershipsVisible === true,
  },
  {
    href: '/groups',
    label: 'Gruplar',
    section: 'club',
    keywords: 'ekipler',
    visibleWhen: ({ privileged }) => privileged,
  },
  {
    href: '/teams/overview',
    label: 'Ekip panosu',
    section: 'club',
    keywords: 'ekip durumu devam uyarı',
    visibleWhen: ({ context }) => context.clubOverviewVisible === true,
  },
  // A Leader hands over their team's terms from the team's page (Ekibim), the club's in here
  {
    href: '/management-memberships',
    label: 'Dönem devri',
    section: 'club',
    visibleWhen: ({ context }) => context.managementTermsVisible === true,
    inSidebar: ({ privileged }) => privileged,
    under: '/my-teams',
  },
  // Beside Dönem devri; a Leader, who has no Kulüp yönetimi, answers it as the day's work
  {
    href: '/access-reviews',
    label: 'Erişim gözden geçirme',
    section: ({ privileged }) => (privileged ? 'club' : undefined),
    keywords: 'kalsın çıksın üyelik dönem',
    visibleWhen: ({ context }) => context.accessReviewsVisible === true,
    waiting: ({ context }) => context.accessReviewsWaiting,
  },
  // The app's own Team answers them as its day's work
  {
    href: '/problem-reports',
    label: 'Sorun bildirimleri',
    section: ({ privileged }) => (privileged ? 'club' : undefined),
    keywords: 'skyapp hata öneri geri bildirim',
    visibleWhen: ({ context }) => context.problemReportsVisible === true,
    waiting: ({ context }) => context.openProblemReports,
  },
  {
    href: '/seasons',
    label: 'Yıllar',
    section: 'club',
    visibleWhen: ({ privileged }) => privileged,
  },
  {
    href: '/subject-requests',
    label: 'KVKK başvuruları',
    section: 'club',
    visibleWhen: ({ context }) => context.subjectRequestsVisible === true,
  },
  {
    href: '/apps',
    label: 'Uygulamalar',
    section: 'settings',
    visibleWhen: ({ privileged, context }) => privileged && context.appsVisible === true,
  },
  {
    href: '/handoff-targets',
    label: "SkyApp'ten geçiş",
    section: 'settings',
    visibleWhen: ({ groups }) => canManageHandoffTargets(groups),
  },
  {
    href: '/map-regions',
    label: 'Harita bölgeleri',
    section: 'settings',
    visibleWhen: ({ context }) => context.mapRegionsVisible === true,
  },
];

const SECTION_LABELS: Record<Section, string> = { club: 'Kulüp yönetimi', settings: 'Ayarlar' };

type VisibleLink = Omit<NavigationLink, 'section'> & {
  section?: Section;
  drawn: boolean;
  count?: number;
};

function visibleLinks(user: UserDto, context: SidebarNavigationContext): VisibleLink[] {
  const groups = user.groups ?? [];
  const roles = user.roles ?? [];
  const facts: NavigationFacts = {
    groups,
    roles,
    privileged: isPrivileged(groups),
    leader: isLeader(groups),
    context,
  };
  return NAVIGATION_LINKS.filter((item) => item.visibleWhen(facts)).map((item) => ({
    ...item,
    section: typeof item.section === 'function' ? item.section(facts) : item.section,
    drawn: item.inSidebar?.(facts) ?? true,
    count: item.waiting?.(facts),
  }));
}

/** Every page the sidebar draws for this person, in its order. */
export function filterSidebarNavForUser(
  user: UserDto,
  context: SidebarNavigationContext = {},
): SidebarNavLink[] {
  return visibleLinks(user, context)
    .filter((link) => link.drawn)
    .map(({ href, label }) => ({ href, label }));
}

/**
 * The sidebar, in Forms' three blocks: the day's work with no title, Kulüp yönetimi, and
 * Ayarlar as one closed group. A block with nothing for the person is left out.
 */
export function buildSidebarNavigation(
  user: UserDto,
  context: SidebarNavigationContext = {},
): SidebarNavSection[] {
  const links = visibleLinks(user, context);
  const drawn = links.filter((link) => link.drawn);
  const item = ({ href, label, count }: VisibleLink): SidebarNavItem => {
    const also = links.filter((link) => !link.drawn && link.under === href).map((l) => l.href);
    // Without Ekibim of their own, a reader reaches a Team's pages from the club's board
    if (href === '/teams/overview' && !links.some((link) => link.href === '/my-teams')) {
      also.push('/my-teams');
    }
    return {
      href,
      label,
      ...(also.length ? { also } : {}),
      ...(count ? { waiting: count } : {}),
    };
  };
  const sections: SidebarNavSection[] = [
    { id: 'daily', links: drawn.filter((link) => !link.section).map(item) },
    {
      id: 'club',
      label: SECTION_LABELS.club,
      links: drawn.filter((link) => link.section === 'club').map(item),
    },
    {
      id: 'settings',
      label: SECTION_LABELS.settings,
      collapsible: true,
      links: drawn.filter((link) => link.section === 'settings').map(item),
    },
  ];
  return sections.filter((section) => section.links.length > 0);
}

/** Whether the menu has Etkinlikler by the person's groups and roles, before core answers. */
export const showsEvents = (user: UserDto) =>
  visibleLinks(user, {}).some((link) => link.href === '/events');

/**
 * Where the panel opens for this person: the first page of their menu. Özet heads the menu
 * of ADMIN, YK, DK and the Leaders; anyone else lands on their one job (a member with short
 * links alone on Kısa link, door staff on Kapı). `null` when the menu offers nothing: the
 * panel then says the person has no access, instead of an empty Özet.
 */
export function panelHome(user: UserDto, context: SidebarNavigationContext = {}): string | null {
  return filterSidebarNavForUser(user, context)[0]?.href ?? null;
}

/** Every link core's answers and the door list could add: the most the menu can hold. */
const EVERY_ANSWER: SidebarNavigationContext = {
  hasDoorAssignment: true,
  appsVisible: true,
  membershipsVisible: true,
  managedTeamsVisible: true,
  workspaceVisible: true,
  accessRequestsVisible: true,
  accessReviewsVisible: true,
  clubOverviewVisible: true,
  managementTermsVisible: true,
  subjectRequestsVisible: true,
  problemReportsVisible: true,
  mapRegionsVisible: true,
  seriesVisible: true,
  seriesKnown: true,
  hasStaffedCompetition: true,
  hasManagedEvent: true,
  newsVisible: true,
  newsQueueVisible: true,
  newsSitesVisible: true,
  newsHealthVisible: true,
  newsYearVisible: true,
};

/**
 * The home the groups and roles decide alone, before core and the door list answer (Özet
 * for ADMIN, YK, DK and the Leaders; Etkinlikler for a GECEKODU member); `undefined` when an
 * answer could still put a page first (Kapı before Kısa link for door staff). Each answer
 * only adds links, so the first page is settled when no answer could change it.
 */
export function panelHomeBeforeAnswers(user: UserDto): string | undefined {
  const home = panelHome(user);
  return home && home === panelHome(user, EVERY_ANSWER) ? home : undefined;
}

/** The pages a Team workspace's member has without any other work in the panel. */
const WORKSPACE_ONLY = new Set(['/my-work', '/my-teams']);

/**
 * The console's name in the sidebar brand: "Ekibim" for whom the panel is only their Team's
 * workspace (İşlerim and Ekibim), "Yönetim" for anyone else.
 */
export function consoleName(user: UserDto, context: SidebarNavigationContext = {}): string {
  const links = filterSidebarNavForUser(user, context);
  const memberOnly =
    context.workspaceVisible === true &&
    links.length > 0 &&
    links.every((link) => WORKSPACE_ONLY.has(link.href));
  return memberOnly ? 'Ekibim' : 'Yönetim';
}

/**
 * The pages Ctrl+K opens: the sidebar's, each with its block's name to be found by, the
 * pages opened from them (the certificate fonts and defaults; a Leader's Dönem devri), and
 * Kapı for whoever has a door to staff (core's door list), the people who also open it from
 * an event included.
 */
export function searchPages(
  user: UserDto,
  context: SidebarNavigationContext = {},
): Array<SidebarNavLink & { section?: string; keywords?: string }> {
  const pages: Array<SidebarNavLink & { section?: string; keywords?: string }> = visibleLinks(
    user,
    context,
  ).map(({ href, label, section, keywords }) => ({
    href,
    label,
    section: section ? SECTION_LABELS[section] : undefined,
    keywords,
  }));
  if (context.hasDoorAssignment === true && !pages.some((page) => page.href === '/qr')) {
    const at = pages.findIndex((page) => page.href === '/events');
    pages.splice(at + 1, 0, { href: '/qr', label: 'Kapı' });
  }
  return pages;
}
